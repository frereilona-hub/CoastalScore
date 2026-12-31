/**
 * CoastalScore on Cloudflare: serves the site, and handles sign-in and subscriptions under /api/.
 * Sign-in uses a code sent by email, so no password is kept. Cards are only ever typed on Stripe's pages.
 * Nothing opens until ACCOUNTS_OPEN and SALES_OPEN are set to "yes": see server/README.md.
 */
import fema from "../fema-worker.js";
import { createDatabase } from "./database.js";
import { codeMessage } from "./messages.js";
import { levelNeeded, levelOf, trialDays, trialEnd } from "./access.js";
import { readDecision, readReview } from "./reviews.js";
import { paymentMode, preparePayments, withPayments } from "./payments.js";
import { PLANS, isPaying, planPrices, priceOnSale, readEvent, stripe, stopCheckouts, syncCustomer } from "./billing.js";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
const CODE_LIFE = 10 * MINUTE, CODE_TRIES = 5, SESSION_LIFE = 30 * DAY;
const COOKIE = "__Host-coastalscore";
const MAX_BODY = 10_000;
const TERMS_VERSION = "2026-12"; // to change when the terms of use change

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { ...HEADERS, ...headers } });
class Refusal extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const hash = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const isOpen = (value) => value === "yes";
const accountsOpen = (env) => isOpen(env.ACCOUNTS_OPEN) && Boolean(env.EMAIL && env.MAIL_FROM && env.DB);
/** Without a price for the plan, sales stay closed: nobody may be locked out with nothing to buy. */
const paymentReady = (env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && PLANS.every((plan) => priceOnSale(env, plan)));
const salesOpen = (env) => accountsOpen(env) && isOpen(env.SALES_OPEN) && paymentReady(env);

function newCode() {
  // Numbers above the last full million are drawn again, so that every code is as likely.
  const limit = 4_294_000_000, draw = new Uint32Array(1);
  do crypto.getRandomValues(draw); while (draw[0] >= limit);
  return String(draw[0] % 1_000_000).padStart(6, "0");
}

async function readBody(request) {
  if (!/^application\/json\b/.test(request.headers.get("Content-Type") || "")) throw new Refusal(415, "json_expected");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refusal(413, "too_long");
  try { const data = JSON.parse(text || "{}"); return data && typeof data === "object" ? data : {}; }
  catch { throw new Refusal(400, "bad_json"); }
}

function readEmail(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(email)) throw new Refusal(400, "bad_email");
  return email;
}

/** Counts one try, and refuses it when there were too many. */
async function limit(db, key, most, period, now) {
  if (await db.countTry(key, now, period) > most) throw new Refusal(429, "too_many");
}

async function login(request, env, db, now) {
  const body = await readBody(request), email = readEmail(body.email);
  const caller = await hash("ip:" + (request.headers.get("CF-Connecting-IP") || "unknown"));
  await limit(db, "login-ip:" + caller, 15, 60 * MINUTE, now);
  await limit(db, "login-email:" + await hash(email), 3, 15 * MINUTE, now);
  const code = newCode();
  await db.saveCode(email, await hash(email + ":" + code), now + CODE_LIFE);
  const message = codeMessage(code, body.language === "en" ? "en" : "fr");
  try { await env.EMAIL.send({ to: email, from: { email: env.MAIL_FROM, name: "CoastalScore" }, ...message }); }
  catch (error) { console.error("email not sent", error?.code || error?.name); throw new Refusal(502, "email_failed"); }
  return json({ sent: true });
}

async function verify(request, env, db, now) {
  const body = await readBody(request), email = readEmail(body.email), code = String(body.code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new Refusal(400, "bad_code");
  const caller = await hash("ip:" + (request.headers.get("CF-Connecting-IP") || "unknown"));
  await limit(db, "verify-ip:" + caller, 40, 60 * MINUTE, now);
  const kept = await hash(email + ":" + code);
  if (!await db.checkCode(email, kept, CODE_TRIES, now)) throw new Refusal(400, "bad_code");
  const known = await db.userByEmail(email);
  // Only someone who has the code learns that the account does not exist. The code still works after the box is ticked.
  if (!known && body.accepted !== true) throw new Refusal(400, "terms_needed");
  if (!await db.useCode(email, kept)) throw new Refusal(400, "bad_code");
  const id = known?.id || await db.createUser(email, TERMS_VERSION, now);
  if (body.newsletter === true) await db.saveNewsletter(id, true, now);
  const user = await withTrial(await db.user(id), env, db, now);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.saveSession(await hash(token), user.id, now + SESSION_LIFE);
  await db.clean(now);
  return json(view(user, env), 200, { "Set-Cookie": cookie(token, SESSION_LIFE / 1000) });
}

const readToken = (request) => (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`))?.[1] || null;

async function currentUser(request, db, now) {
  const token = readToken(request);
  return token ? db.userOfSession(await hash(token), now) : null;
}

/** The signed-in user, checked again at Stripe when the paid period is over: its message may have been lost. */
async function freshUser(request, env, db, now) {
  const user = await withTrial(await currentUser(request, db, now), env, db, now);
  if (!user?.customer || !isPaying(user.status) || !user.period_end || user.period_end + 60 * MINUTE > now) return user;
  if (await db.countTry("renewal:" + user.id, now, 60 * MINUTE) > 1) return user;
  try { await syncCustomer(env, db, user.customer); return await db.user(user.id); }
  catch (error) { console.error("renewal not checked", error?.code || error?.name); return user; }
}

/** What the visitor may open, 0 (nothing) or 1 (everything). Trying needs an account; until sales open, an account opens everything. */
async function accessOf(request, settings, now) {
  if (!accountsOpen(settings)) return { level: 1, guest: false };
  const db = await createDatabase(settings.DB), env = await withPayments(settings, db), user = await freshUser(request, env, db, now);
  if (!user) return { level: 0, guest: true };
  return { level: salesOpen(env) ? levelOf(user, { trialUntil: trialEnd(user, env), now }) : 1, guest: false };
}

async function signedIn(request, db, now) {
  const user = await currentUser(request, db, now);
  if (!user) throw new Refusal(401, "signed_out");
  return user;
}

/** Starts the free trial at the first visit once sales are open, so that people who came before have one too. */
async function withTrial(user, env, db, now) {
  if (!user || user.trial_at || !salesOpen(env) || !trialDays(env) || isPaying(user.status)) return user;
  await db.startTrial(user.id, now);
  return db.user(user.id);
}

const isOwner = (user, env) => Boolean(env.OWNER_EMAIL) && user.email === String(env.OWNER_EMAIL).trim().toLowerCase();

/** What the page may know about the account. */
const view = (user, env) => ({
  accounts: accountsOpen(env), sales: salesOpen(env),
  user: user ? {
    email: user.email, plan: isPaying(user.status) ? user.plan : null, status: user.status || null,
    periodEnd: user.period_end || null, ending: Boolean(user.ending), customer: Boolean(user.customer),
    newsletter: Boolean(user.newsletter), trialEnd: salesOpen(env) ? trialEnd(user, env) : null, owner: isOwner(user, env)
  } : null
});

async function checkout(request, env, db, now, origin) {
  const user = await signedIn(request, db, now), body = await readBody(request);
  if (!salesOpen(env)) throw new Refusal(403, "sales_closed");
  if (body.accepted !== true) throw new Refusal(400, "terms_not_accepted");
  const price = PLANS.includes(body.plan) ? priceOnSale(env, body.plan) : null;
  if (!price) throw new Refusal(400, "unknown_plan");
  await limit(db, "checkout:" + user.id, 10, 60 * MINUTE, now);
  let customer = user.customer;
  if (!customer) {
    // The same key gives the same customer, even after a double click.
    customer = (await stripe(env, "POST", "customers", { email: user.email, metadata: { user: user.id } }, "customer-" + user.id)).id;
    await db.saveCustomer(user.id, customer);
  }
  // Asked to Stripe itself: its message about a recent payment may still be on its way.
  if (isPaying((await syncCustomer(env, db, customer))?.status)) throw new Refusal(409, "already_subscribed");
  await stopCheckouts(env, customer); // two open payment pages could otherwise be paid twice
  await db.saveAcceptance(user.id, now);
  const session = await stripe(env, "POST", "checkout/sessions", {
    mode: "subscription", customer, client_reference_id: user.id, line_items: [{ price, quantity: 1 }],
    success_url: origin + "/account.html?payment=done#subscription", cancel_url: origin + "/account.html?payment=stopped#subscription",
    locale: body.language === "en" ? "en" : "fr", subscription_data: { metadata: { user: user.id } }
  });
  return json({ url: session.url });
}

async function portal(request, env, db, now, origin) {
  const user = await signedIn(request, db, now);
  if (!user.customer || !env.STRIPE_SECRET_KEY) throw new Refusal(400, "no_subscription");
  const session = await stripe(env, "POST", "billing_portal/sessions", { customer: user.customer, configuration: env.STRIPE_PORTAL, return_url: origin + "/account.html#subscription" });
  return json({ url: session.url });
}

async function refresh(request, env, db, now) {
  const user = await signedIn(request, db, now);
  if (!user.customer || !env.STRIPE_SECRET_KEY) return json(view(user, env));
  await limit(db, "refresh:" + user.id, 30, 60 * MINUTE, now);
  await syncCustomer(env, db, user.customer);
  return json(view(await db.user(user.id), env));
}

/** Stops the payments first: an account must never disappear while its card is still charged. */
async function removeAccount(request, env, db, now) {
  const user = await signedIn(request, db, now), body = await readBody(request);
  if (body.confirm !== true) throw new Refusal(400, "not_confirmed");
  if (user.customer) {
    await stopCheckouts(env, user.customer);
    const { data } = await stripe(env, "GET", "subscriptions", { customer: user.customer, status: "all", limit: 100 });
    for (const item of data) if (!["canceled", "incomplete_expired"].includes(item.status)) await stripe(env, "DELETE", "subscriptions/" + encodeURIComponent(item.id));
  }
  await db.removeUser(user.id, user.email);
  return json({ removed: true }, 200, { "Set-Cookie": cookie("", 0) });
}

async function newsletter(request, db, now) {
  const user = await signedIn(request, db, now), body = await readBody(request);
  if (typeof body.on !== "boolean") throw new Refusal(400, "bad_choice");
  await db.saveNewsletter(user.id, body.on, now);
  return json({ newsletter: body.on });
}

/** For the owner of the site: how many accounts, and the emails of those who asked for the newsletter. No other email is given. */
async function subscribers(request, env, db, now) {
  await ownerOnly(request, env, db, now);
  return json({ total: await db.countUsers(), newsletter: await db.newsletter() });
}

const paymentState = (env, manual) => ({ key: Boolean(env.STRIPE_SECRET_KEY), mode: paymentMode(env), ready: paymentReady(env), open: salesOpen(env), manual });

/** `settings` are the ones written in Cloudflare, without those that this function saves. */
async function prepare(request, settings, db, now, origin) {
  await ownerOnly(request, settings, db, now);
  if (!settings.STRIPE_SECRET_KEY || settings.STRIPE_WEBHOOK_SECRET) throw new Refusal(409, settings.STRIPE_SECRET_KEY ? "set_by_hand" : "no_key");
  await limit(db, "prepare-payments", 10, 60 * MINUTE, now);
  await preparePayments(settings, db, origin);
  return json(paymentState(await withPayments(settings, db), false));
}

async function saveReview(request, env, db, now) {
  const user = await signedIn(request, db, now), review = readReview(await readBody(request));
  if (isOwner(user, env)) throw new Refusal(403, "own_site"); // nobody reviews their own site
  if (!review) throw new Refusal(400, "bad_review");
  await limit(db, "review:" + user.id, 10, DAY, now);
  return json({ review: await db.reviews.save(user.id, review, now) });
}

async function removeReview(request, db, now) {
  await db.reviews.remove((await signedIn(request, db, now)).id);
  return json({ removed: true });
}

async function ownerOnly(request, env, db, now) {
  if (!isOwner(await signedIn(request, db, now), env)) throw new Refusal(403, "owner_only");
}

async function decideReview(request, env, db, now) {
  await ownerOnly(request, env, db, now);
  const decision = readDecision(await readBody(request));
  if (!decision) throw new Refusal(400, "bad_choice");
  if (!await db.reviews.decide(decision)) throw new Refusal(409, "review_changed");
  return json({ decided: true });
}

async function logout(request, db) {
  const token = readToken(request);
  if (token) await db.removeSession(await hash(token));
  return json({ signedOut: true }, 200, { "Set-Cookie": cookie("", 0) });
}

async function webhook(request, env, db, now) {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.STRIPE_SECRET_KEY) throw new Refusal(503, "not_ready");
  const event = await readEvent(await request.text(), request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET, now);
  if (!event) throw new Refusal(400, "bad_signature");
  const customer = event.data?.object?.customer;
  // Messages can arrive twice or in the wrong order, so the present state is read again from Stripe.
  if (/^(customer\.subscription\.|checkout\.session\.completed$)/.test(event.type) && typeof customer === "string") await syncCustomer(env, db, customer);
  return json({ received: true });
}

export async function handleApi(request, settings, now = Date.now()) {
  const { pathname, origin } = new URL(request.url), route = request.method + " " + pathname.slice(5);
  try {
    if (route === "GET access") return json(await accessOf(request, settings, now));
    if (route === "GET fema") return await fema.fetch(request);
    const db = settings.DB ? await createDatabase(settings.DB) : null, env = db ? await withPayments(settings, db) : settings;
    if (route === "GET offer") return json({ accounts: accountsOpen(env), sales: salesOpen(env), trialDays: salesOpen(env) ? trialDays(env) : null, plans: salesOpen(env) ? await planPrices(env, now) : {} });
    if (!db) throw new Refusal(503, "not_ready");
    if (route === "POST stripe-webhook") return await webhook(request, env, db, now);
    if (route === "GET me") return json(view(accountsOpen(env) ? await freshUser(request, env, db, now) : null, env));
    // Another site must not be able to act in the name of a signed-in visitor.
    if (request.method !== "GET" && request.headers.get("Origin") !== origin) throw new Refusal(403, "other_site");
    if (route === "POST logout") return await logout(request, db);
    if (!accountsOpen(env)) throw new Refusal(403, "accounts_closed");
    switch (route) {
      case "POST login": return await login(request, env, db, now);
      case "POST verify": return await verify(request, env, db, now);
      case "POST newsletter": return await newsletter(request, db, now);
      case "GET reviews": return json(await db.reviews.shown());
      case "GET my-review": return json({ review: await db.reviews.mine((await signedIn(request, db, now)).id) });
      case "POST review": return await saveReview(request, env, db, now);
      case "POST remove-review": return await removeReview(request, db, now);
      case "GET reviews-waiting": await ownerOnly(request, env, db, now); return json({ reviews: await db.reviews.waiting() });
      case "POST review-decision": return await decideReview(request, env, db, now);
      case "GET subscribers": return await subscribers(request, env, db, now);
      case "POST refresh": return await refresh(request, env, db, now);
      case "GET payments": await ownerOnly(request, env, db, now); return json(paymentState(env, Boolean(settings.STRIPE_WEBHOOK_SECRET)));
      case "POST prepare-payments": return await prepare(request, settings, db, now, origin);
      case "POST checkout": return await checkout(request, env, db, now, origin);
      case "POST portal": return await portal(request, env, db, now, origin);
      case "POST delete-account": return await removeAccount(request, env, db, now);
      default: throw new Refusal(404, "not_found");
    }
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.code }, error.status);
    console.error(route, error?.name, error?.code || "", error?.name === "StripeError" ? "" : error?.message);
    return json({ error: "server" }, 500);
  }
}

/** The files of the site. Those of a tool are given only to visitors whose plan includes it. */
/** Safari only plays a video that can be sent in parts, which the file service does not do. */
async function sendVideo(request, env) {
  const asked = request.headers.get("Range"), whole = new Headers(request.headers);
  whole.delete("Range");
  const file = await env.ASSETS.fetch(new Request(request, { headers: whole })), headers = new Headers(file.headers);
  if (file.status !== 200) return file;
  headers.set("Accept-Ranges", "bytes");
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(asked || "") || [];
  if (request.method !== "GET" || (!first && !last)) return new Response(file.body, { status: 200, headers });
  const bytes = await file.arrayBuffer(), size = bytes.byteLength;
  const start = first ? Number(first) : Math.max(0, size - Number(last)), end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  headers.delete("Content-Length");
  if (start > end) { headers.set("Content-Range", `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

export async function handleFile(request, env, now = Date.now()) {
  if (/^\/videos\/[\w-]+\.mp4$/.test(new URL(request.url).pathname)) return sendVideo(request, env);
  if (!accountsOpen(env)) return env.ASSETS.fetch(request);
  const { pathname, search, origin } = new URL(request.url), refuse = (status) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  // No file of the site has such a path: it could only serve to go around the check below.
  if (/%|\\|\/\//.test(pathname)) return refuse(404);
  const needed = levelNeeded(pathname);
  if (!needed) return env.ASSETS.fetch(request);
  let access;
  try { access = await accessOf(request, env, now); }
  catch (error) { console.error("access not checked", error?.name); return refuse(503); }
  if (access.level < needed) return /\.js$/i.test(pathname) ? refuse(403)
    : new Response(null, { status: 302, headers: { Location: `${origin}/account.html?${access.guest ? "next=" + encodeURIComponent(pathname + search) + "#sign" : "need=pro#subscription"}`, "Cache-Control": "no-store" } });
  const file = await env.ASSETS.fetch(request), headers = new Headers(file.headers);
  headers.set("Cache-Control", "private, no-cache");
  return new Response(file.body, { status: file.status, headers });
}

export default {
  fetch: (request, env) => new URL(request.url).pathname.startsWith("/api/") ? handleApi(request, env) : handleFile(request, env)
};
