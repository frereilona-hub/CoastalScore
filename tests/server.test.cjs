const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { createHmac } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const server = (name) => import(pathToFileURL(path.join(__dirname, "../server", name)));
const handleApi = async (...args) => (await server("worker.js")).handleApi(...args);
const handleFile = async (...args) => (await server("worker.js")).handleFile(...args);

const SITE = "https://coastalscore.test", NOW = Date.UTC(2027, 0, 5, 12);

/** The part of Cloudflare D1 that the server uses, on a real SQLite database. */
function database() {
  const sqlite = new DatabaseSync(":memory:");
  const prepare = (sql, values = []) => ({
    bind: (...items) => prepare(sql, items),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    run: async () => sqlite.prepare(sql).run(...values),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) })
  });
  return { sqlite, prepare, batch: async (list) => { for (const item of list) await item.run(); } };
}

function setup(more = {}) {
  const sent = [], DB = database();
  const env = {
    DB, ACCOUNTS_OPEN: "yes", MAIL_FROM: "bonjour@coastalscore.test", EMAIL: { send: async (message) => { sent.push(message); } }, SALES_OPEN: "yes",
    STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_PRICE_DISCOVERY: "price_d", STRIPE_PRICE_INVESTOR: "price_i", STRIPE_PRICE_AGENT: "price_a", TRIAL_DAYS: "0", ...more
  };
  let jar = "";
  const ask = async (route, body, { now = NOW, origin = SITE, headers = {}, raw } = {}) => {
    const response = await handleApi(new Request(SITE + "/api/" + route, body === undefined && raw === undefined ? { headers: { Cookie: jar, ...headers } }
      : { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, Cookie: jar, "CF-Connecting-IP": "203.0.113.1", ...headers }, body: raw ?? JSON.stringify(body) }), env, now);
    const cookie = response.headers.get("Set-Cookie");
    if (cookie) jar = cookie.split(";")[0];
    return { status: response.status, cookie, ...await response.json() };
  };
  const code = () => sent.at(-1).subject.slice(0, 6);
  const signIn = async (email = "marie@exemple.com", choices = {}, options = {}) => { await ask("login", { email }, options); return ask("verify", { email, code: code(), accepted: true, ...choices }, options); };
  return { env, sent, ask, code, signIn, sqlite: DB.sqlite, forget: () => { jar = ""; }, jar: () => jar, use: (value) => { jar = value; } };
}

/** A small Stripe that remembers customers and subscriptions. */
function fakeStripe(t) {
  const calls = [], subscriptions = [], open = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams } = new URL(url), route = options.method + " " + pathname.slice(4), body = new URLSearchParams(options.body || "");
    calls.push({ route, body, search: searchParams, headers: options.headers });
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (route === "POST customers") return reply({ id: "cus_1" });
    if (route === "GET subscriptions") return reply({ data: subscriptions });
    if (route === "POST checkout/sessions") { open.push({ id: "cs_" + calls.length }); return reply({ url: "https://checkout.stripe.test/1" }); }
    if (route === "GET checkout/sessions") return reply({ data: [...open] });
    if (/^POST checkout\/sessions\/cs_\d+\/expire$/.test(route)) { open.splice(open.findIndex(({ id }) => route.includes(id)), 1); return reply({}); }
    if (route === "POST billing_portal/sessions") return reply({ url: "https://billing.stripe.test/1" });
    if (route.startsWith("GET prices/")) return reply({ active: true, unit_amount: route.endsWith("_d") ? 1900 : 4950, currency: "usd", recurring: { interval: "month", interval_count: 1 } });
    if (route.startsWith("DELETE subscriptions/")) { subscriptions.find(({ id }) => route.endsWith(id)).status = "canceled"; return reply({}); }
    return reply({ error: { type: "unknown" } }, 404);
  });
  const add = (status, price = "price_i", more = {}) => subscriptions.unshift({ id: "sub_" + subscriptions.length, status, items: { data: [{ price: { id: price }, current_period_end: NOW / 1000 + 86400 }] }, ...more });
  return { calls, subscriptions, open, add, count: (route) => calls.filter((call) => call.route === route).length };
}

test("signs in with the emailed code, once, and keeps no secret in clear", async () => {
  const { ask, code, sent, sqlite, jar } = setup();
  assert.equal((await ask("login", { email: " Marie@Exemple.com ", language: "en" })).status, 200);
  assert.equal(sent[0].to, "marie@exemple.com");
  assert.match(sent[0].subject, /^\d{6}: your CoastalScore code$/);
  const answer = await ask("verify", { email: "marie@exemple.com", code: code(), accepted: true });
  assert.deepEqual([answer.status, answer.user.email, answer.user.plan], [200, "marie@exemple.com", null]);
  assert.match(answer.cookie, /^__Host-coastalscore=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal((await ask("me")).user.email, "marie@exemple.com");
  const kept = JSON.stringify(["users", "signups", "codes", "sessions", "tries"].map((table) => sqlite.prepare("SELECT * FROM " + table).all()));
  assert.ok(!kept.includes(jar().split("=")[1]) && !kept.includes(code()) && !kept.includes("203.0.113.1"));
  assert.equal((await ask("verify", { email: "marie@exemple.com", code: code() })).error, "bad_code");
});

test("refuses wrong, old and too many codes", async () => {
  const { ask, code } = setup(), email = "a@b.co";
  await ask("login", { email });
  const wrong = code() === "000000" ? "111111" : "000000";
  assert.equal((await ask("verify", { email, code: code() }, { now: NOW + 11 * 60_000 })).error, "bad_code");
  assert.equal((await ask("verify", { email: "x@b.co", code: code() })).error, "bad_code");
  for (let i = 0; i < 5; i++) assert.equal((await ask("verify", { email, code: wrong })).error, "bad_code");
  assert.equal((await ask("verify", { email, code: code() })).error, "bad_code", "the right code comes too late");
  await ask("login", { email });
  await ask("login", { email });
  assert.equal((await ask("login", { email })).error, "too_many");
  assert.equal((await ask("login", { email }, { now: NOW + 16 * 60_000 })).status, 200);
  for (const bad of ["", "a", "a@b", "a@b.co, c@d.co", "<a@b.co>", null]) assert.equal((await ask("login", { email: bad })).error, "bad_email");
});

test("ends sessions on sign-out and after 30 days, and refuses other sites", async () => {
  const { ask, signIn, jar, use } = setup();
  await signIn();
  const old = jar();
  assert.equal((await ask("me", undefined, { now: NOW + 31 * 86_400_000 })).user, null);
  assert.equal((await ask("logout", {}, { origin: "https://other.test" })).error, "other_site");
  assert.equal((await ask("checkout", { plan: "agent", accepted: true }, { origin: "null" })).error, "other_site");
  await ask("logout", {});
  use(old);
  assert.equal((await ask("me")).user, null);
  assert.equal((await ask("portal", {})).error, "signed_out");
});

test("stays closed until everything is set", async () => {
  for (const missing of [{ ACCOUNTS_OPEN: "no" }, { EMAIL: undefined }, { MAIL_FROM: "" }]) {
    const { ask, sent } = setup(missing);
    assert.deepEqual([(await ask("me")).accounts, (await ask("login", { email: "a@b.co" })).error, sent.length], [false, "accounts_closed", 0]);
  }
  for (const missing of [{ SALES_OPEN: undefined }, { STRIPE_SECRET_KEY: undefined }, { STRIPE_WEBHOOK_SECRET: undefined }]) {
    const { ask, signIn } = setup(missing);
    assert.equal((await signIn()).sales, false);
    assert.equal((await ask("checkout", { plan: "agent", accepted: true })).error, "sales_closed");
  }
});

test("sends to Stripe only with a known plan and accepted terms, never twice", async (t) => {
  const { ask, signIn, sqlite } = setup(), stripe = fakeStripe(t);
  await signIn();
  assert.equal((await ask("checkout", { plan: "agent" })).error, "terms_not_accepted");
  assert.equal((await ask("checkout", { plan: "price_a", accepted: true })).error, "unknown_plan");
  assert.equal((await ask("checkout", { plan: "agent", accepted: true })).url, "https://checkout.stripe.test/1");
  const { body, headers } = stripe.calls.at(-1);
  assert.deepEqual([body.get("mode"), body.get("line_items[0][price]"), body.get("customer"), headers.Authorization], ["subscription", "price_a", "cus_1", "Bearer sk_test_x"]);
  assert.match(body.get("success_url"), /^https:\/\/coastalscore\.test\//);
  assert.equal(sqlite.prepare("SELECT terms_at FROM users").get().terms_at, NOW);
  await ask("checkout", { plan: "investor", accepted: true });
  assert.equal(stripe.open.length, 1, "the first payment page is closed");
  stripe.add("active");
  assert.equal((await ask("checkout", { plan: "agent", accepted: true })).error, "already_subscribed");
  assert.deepEqual([stripe.count("POST customers"), stripe.count("POST checkout/sessions")], [1, 2]);
  assert.equal((await ask("portal", {})).url, "https://billing.stripe.test/1");
});

test("believes only signed messages, and reads the present state from Stripe", async (t) => {
  const { ask, signIn, sqlite } = setup(), stripe = fakeStripe(t);
  await signIn();
  await ask("checkout", { plan: "investor", accepted: true });
  stripe.add("active");
  const raw = JSON.stringify({ type: "customer.subscription.deleted", data: { object: { customer: "cus_1", status: "canceled" } } });
  const sign = (secret, time = NOW / 1000) => ({ "Stripe-Signature": `t=${time},v1=${"0".repeat(64)},v1=${createHmac("sha256", secret).update(time + "." + raw).digest("hex")}` });
  assert.equal((await ask("stripe-webhook", undefined, { raw, headers: sign("wrong") })).error, "bad_signature");
  assert.equal((await ask("stripe-webhook", undefined, { raw, headers: sign("whsec_x", NOW / 1000 - 600) })).error, "bad_signature");
  assert.equal((await ask("stripe-webhook", undefined, { raw })).error, "bad_signature");
  const plan = () => ({ ...sqlite.prepare("SELECT plan, status, ending FROM users").get() });
  assert.deepEqual(plan().plan, null);
  assert.equal((await ask("stripe-webhook", undefined, { raw, origin: "https://stripe.com", headers: sign("whsec_x") })).received, true);
  assert.deepEqual(plan(), { plan: "investor", status: "active", ending: 0 }, "an old message does not undo a newer state");
  stripe.subscriptions[0].cancel_at_period_end = true;
  const { user } = await ask("refresh", {});
  assert.deepEqual([user.plan, user.ending, user.periodEnd], ["investor", true, NOW + 86_400_000]);
  stripe.subscriptions[0].status = "canceled";
  assert.equal((await ask("refresh", {})).user.plan, null);
});

test("deletes an account only after the payments are stopped", async (t) => {
  const { ask, signIn, sqlite } = setup(), stripe = fakeStripe(t);
  await signIn();
  await ask("checkout", { plan: "agent", accepted: true });
  stripe.add("past_due");
  assert.equal((await ask("review", { stars: 4, text: "Clair et rapide.", name: "Marie", role: "buyer", agree: true })).review.status, "waiting");
  assert.equal((await ask("delete-account", {})).error, "not_confirmed");
  t.mock.method(console, "error", () => {});
  const works = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { type: "api_error" } }), { status: 500 });
  assert.equal((await ask("delete-account", { confirm: true })).status, 500);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM users").get().n, 1);
  globalThis.fetch = works;
  assert.equal((await ask("delete-account", { confirm: true })).removed, true);
  assert.deepEqual([stripe.subscriptions[0].status, stripe.open.length], ["canceled", 0]);
  assert.deepEqual(["users", "signups", "sessions", "codes", "reviews"].map((table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n), [0, 0, 0, 0, 0]);
});

test("shows the prices that Stripe charges", async (t) => {
  const { ask } = setup({ STRIPE_SECRET_KEY: "sk_test_prices", STRIPE_PRICE_AGENT: undefined });
  fakeStripe(t);
  assert.deepEqual((await ask("offer")).plans, { discovery: { amount: 19, currency: "USD", interval: "month" }, investor: { amount: 49.5, currency: "USD", interval: "month" } });
});

/** Opens files as the visitor of `setup` and gives their status, or the page they are sent to. */
function visitor({ env, jar }) {
  env.ASSETS = { fetch: async () => new Response("file", { headers: { "Cache-Control": "public" } }) };
  return async (name, now = NOW) => {
    const response = await handleFile(new Request(SITE + name, { headers: { Cookie: jar() } }), env, now);
    return response.headers.get("Location")?.slice(SITE.length) || response.status;
  };
}
const SAMPLES = ["/", "/account.html", "/v2/", "/parcels.html", "/compare.js", "/v2/src/domain/property-tax.js", "/v2/client.html", "/v2/src/domain/client-page.js"];
const opened = async (open) => { const results = []; for (const name of SAMPLES) results.push(await open(name) === 200 ? 1 : 0); return results.join(""); };

test("gives each plan its own tools, and those of the plans before", async () => {
  const site = setup(), open = visitor(site);
  assert.equal(await opened(open), "11000000");
  assert.deepEqual([await open("/v2/?address=1%20Main%20St"), await open("/compare.js")], ["/account.html?next=%2Fv2%2F%3Faddress%3D1%2520Main%2520St#sign", 403]);
  assert.equal((await site.ask("access")).guest, true);
  await site.signIn();
  assert.equal(await opened(open), "11000000", "an account is not a plan");
  assert.deepEqual([await open("/v2/"), await open("/v2/client.html")], ["/account.html?need=discovery#subscription", "/account.html?need=agent#subscription"]);
  const set = (plan, status = "active") => site.sqlite.prepare("UPDATE users SET plan = ?, status = ?").run(plan, status);
  for (const [plan, status, expected, level] of [["discovery", "active", "11110000", 1], ["investor", "active", "11111100", 2], ["agent", "active", "11111111", 3], ["agent", "past_due", "11111111", 3], ["agent", "canceled", "11000000", 0], ["agent", "unpaid", "11000000", 0], [null, "active", "11111111", 3]]) {
    set(plan, status);
    assert.equal(await opened(open), expected, `${plan} ${status}`);
    assert.equal((await site.ask("access")).level, level);
  }
});

test("closes nothing before accounts open; before sales, an account opens everything; Discovery is free without a price", async () => {
  assert.equal(await opened(visitor(setup({ ACCOUNTS_OPEN: "no" }))), "11111111");
  const early = setup({ SALES_OPEN: "no" });
  assert.equal(await opened(visitor(early)), "11000000");
  await early.signIn();
  assert.equal(await opened(visitor(early)), "11111111");
  const free = setup({ STRIPE_PRICE_DISCOVERY: undefined });
  assert.equal(await opened(visitor(free)), "11000000");
  await free.signIn();
  assert.equal(await opened(visitor(free)), "11110000");
  assert.equal((await free.ask("access")).level, 1);
});

test("cannot be gone around with another spelling of the path", async () => {
  const open = visitor(setup());
  for (const name of ["/v2", "/v2/index", "/v2/index.html", "/V2/", "/v2/client", "/v2/client/", "/v2/Client.HTML", "/v2/./client.html", "/v2/src/../client.html", "/v2/%63lient.html", "//v2/client.html", "/v2//client.html", "/v2/client%2Ehtml", "/v2/src/domain/client-page%2Ejs", "/v2/client.html?x=1", "/v2%2Fclient.html"]) {
    assert.notEqual(await open(name), 200, name);
  }
});

test("locks only files that exist and are published", async () => {
  const fs = require("node:fs"), { levelNeeded } = await server("access.js"), root = path.join(__dirname, "..");
  const names = ["v2/index.html", "parcels.html", "parcels.js", "property-finder.html", "listings.js", "compare.js", "v2/client.html", "v2/client-compare.html", "v2/src/app.js", "v2/src/client.js", "v2/src/client-compare.js", "v2/src/domain/financial.js", "v2/src/domain/property-tax.js", "v2/src/domain/client-page.js"];
  for (const name of names) assert.ok(levelNeeded("/" + name) && fs.existsSync(path.join(root, name)), name);
  assert.equal((fs.readFileSync(path.join(root, "server/access.js"), "utf8").match(/^ {2}"v2".*|^ {2}"compare.*|^ {2}"v2\/client".*/gm) || []).join().match(/: [A-Z]+/g).length, names.length);
});

test("checks at Stripe when the paid period is over, and keeps subscribers on an older price", async (t) => {
  const site = setup({ STRIPE_PRICE_AGENT: "price_new, price_old" }), open = visitor(site), stripe = fakeStripe(t);
  await site.signIn();
  await site.ask("checkout", { plan: "agent", accepted: true });
  assert.equal(stripe.calls.at(-1).body.get("line_items[0][price]"), "price_new");
  stripe.add("active", "price_old");
  assert.equal((await site.ask("refresh", {})).user.plan, "agent");
  const count = () => stripe.count("GET subscriptions"), before = count(), later = NOW + 2 * 86_400_000;
  assert.equal(await open("/v2/client.html"), 200);
  assert.equal(count(), before, "Stripe is not asked at each page");
  stripe.subscriptions[0].status = "canceled";
  assert.equal(await open("/v2/client.html", later), "/account.html?need=agent#subscription");
  assert.equal(count(), before + 1);
});

test("creates an account only when the terms are accepted, and keeps the proof", async () => {
  const { ask, code, sqlite, signIn } = setup(), email = "paul@exemple.com";
  await ask("login", { email });
  assert.equal((await ask("verify", { email, code: code() })).error, "terms_needed");
  assert.equal((await ask("verify", { email, code: code(), accepted: "yes" })).error, "terms_needed");
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM users").get().n, 0);
  assert.equal((await ask("verify", { email, code: code(), accepted: true })).user.newsletter, false, "the newsletter is never assumed");
  const { accepted_at: at, terms_version: version, newsletter_at: since } = sqlite.prepare("SELECT * FROM signups").get();
  assert.deepEqual([at, /^\d{4}-\d{2}$/.test(version), since], [NOW, true, null]);
  await ask("login", { email });
  assert.equal((await ask("verify", { email, code: code() })).user.email, email, "the terms are not asked again");
  assert.equal((await signIn("lea@exemple.com", { newsletter: true })).user.newsletter, true);
});

test("lets people stop the newsletter, and gives the owner only the emails that asked for it", async () => {
  const site = setup({ OWNER_EMAIL: " Patron@Exemple.com " }), later = NOW + 1000;
  await site.signIn("oui@exemple.com", { newsletter: true });
  assert.equal((await site.ask("subscribers")).error, "owner_only");
  await site.signIn("stop@exemple.com", { newsletter: true });
  assert.equal((await site.ask("newsletter", { on: false }, { now: later })).newsletter, false);
  assert.equal((await site.ask("newsletter", { on: "false" })).error, "bad_choice");
  assert.equal(site.sqlite.prepare("SELECT newsletter_at FROM signups WHERE newsletter = 0").get().newsletter_at, later);
  await site.signIn("non@exemple.com");
  assert.equal((await site.signIn("patron@exemple.com")).user.owner, true);
  const { total, newsletter } = await site.ask("subscribers");
  assert.deepEqual([total, newsletter], [4, [{ email: "oui@exemple.com", since: NOW }]]);
  site.forget();
  assert.equal((await site.ask("subscribers")).error, "signed_out");
});

test("gives each account one free trial, which starts once sales are open", async () => {
  const DAY = 86_400_000, site = setup({ TRIAL_DAYS: undefined, SALES_OPEN: "no" }), open = visitor(site);
  assert.equal((await site.signIn()).user.trialEnd, null);
  site.env.SALES_OPEN = "yes";
  const start = NOW + 20 * DAY, at = async (time) => (await site.ask("access", undefined, { now: time })).level;
  assert.equal(await at(start), 3);
  assert.equal((await site.ask("me", undefined, { now: start })).user.trialEnd, start + 30 * DAY);
  site.env.TRIAL_DAYS = "7"; // shorter than a sign-in, so that the end of the trial can be observed
  assert.equal(await at(start + 7 * DAY - 1), 3);
  assert.equal(await at(start + 7 * DAY), 0);
  assert.equal(await open("/v2/", start + 8 * DAY), "/account.html?need=discovery#subscription");
  site.env.STRIPE_PRICE_DISCOVERY = undefined;
  assert.equal(await at(start + 8 * DAY), 1);
});

test("publishes a review only after the owner has read that very text, bad scores included", async () => {
  const site = setup({ OWNER_EMAIL: "patron@exemple.com" }), good = { stars: 1, text: "  La carte est\nlente. ", name: "Paul", role: "agent", agree: true };
  assert.equal((await site.ask("review", good)).error, "signed_out");
  await site.signIn("paul@exemple.com");
  const paul = site.jar();
  for (const bad of [{ stars: 0 }, { stars: 4.5 }, { stars: "5" }, { text: "court" }, { text: "x".repeat(601) }, { name: " " }, { role: "owner" }, { agree: false }]) assert.equal((await site.ask("review", { ...good, ...bad })).error, "bad_review", JSON.stringify(bad));
  assert.deepEqual((await site.ask("review", good)).review, { stars: 1, text: "La carte est lente.", name: "Paul", role: "agent", status: "waiting" });
  assert.equal((await site.ask("reviews")).count, 0);
  assert.equal((await site.ask("reviews-waiting")).error, "owner_only");
  await site.signIn("patron@exemple.com");
  const owner = site.jar();
  assert.equal((await site.ask("review", good)).error, "own_site");
  const { reviews: [first] } = await site.ask("reviews-waiting");
  assert.ok(!JSON.stringify(first).includes("paul@"), "the owner does not see whose account it is");
  assert.equal((await site.ask("review-decision", { id: first.id, show: false })).error, "bad_choice");
  assert.equal((await site.ask("review-decision", { id: first.id, show: false, reason: "low score" })).error, "bad_choice");
  site.use(paul);
  assert.equal((await site.ask("review-decision", { id: first.id, show: true })).error, "owner_only");
  await site.ask("review", { ...good, text: "La carte est lente mais utile." });
  site.use(owner);
  assert.equal((await site.ask("review-decision", { id: first.id, show: true })).error, "review_changed");
  const { reviews: [second] } = await site.ask("reviews-waiting");
  assert.equal((await site.ask("review-decision", { id: second.id, show: true })).decided, true);
  site.forget();
  const { count, average, reviews } = await site.ask("reviews");
  assert.deepEqual([count, average, reviews], [1, 1, [{ stars: 1, text: "La carte est lente mais utile.", name: "Paul", role: "agent", date: NOW }]]);
  site.use(paul);
  assert.equal((await site.ask("my-review")).review.status, "shown");
  await site.ask("remove-review", {});
  assert.equal((await site.ask("reviews")).count, 0);
});

test("sends a video in parts, as Safari asks", async () => {
  const ASSETS = { fetch: async (request) => { assert.equal(request.headers.get("Range"), null); return new Response("0123456789", { headers: { "Content-Type": "video/mp4" } }); } };
  const ask = async (range) => { const answer = await handleFile(new Request("https://coastalscore.test/videos/film.mp4", { headers: range ? { Range: range } : {} }), { ASSETS }); return [answer.status, answer.headers.get("Content-Range"), await answer.text()]; };
  assert.deepEqual(await ask(), [200, null, "0123456789"]);
  assert.deepEqual(await ask("bytes=0-1"), [206, "bytes 0-1/10", "01"]);
  assert.deepEqual(await ask("bytes=7-"), [206, "bytes 7-9/10", "789"]);
  assert.deepEqual(await ask("bytes=-3"), [206, "bytes 7-9/10", "789"]);
  assert.deepEqual(await ask("bytes=10-"), [416, "bytes */10", ""]);
});

/** The parts of Stripe used to prepare payments. */
function shop(t) {
  const calls = [], prices = [], hooks = [], customers = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams } = new URL(url), route = options.method + " " + pathname.slice(4), body = new URLSearchParams(options.body || "");
    calls.push({ route, body });
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (route === "GET prices") return reply({ data: prices.filter((price) => price.lookup_key === searchParams.get("lookup_keys[0]")) });
    if (route === "POST products") return reply({ id: "prod_" + body.get("metadata[plan]") });
    if (route === "POST prices") {
      for (const price of prices) if (price.lookup_key === body.get("lookup_key")) price.lookup_key = null;
      prices.push({ id: "price_" + (prices.length + 1), product: body.get("product"), active: true, unit_amount: Number(body.get("unit_amount")), currency: body.get("currency"), recurring: { interval: body.get("recurring[interval]"), interval_count: 1 }, lookup_key: body.get("lookup_key") });
      return reply(prices.at(-1));
    }
    if (route.startsWith("GET prices/")) return reply(prices.find(({ id }) => route.endsWith("/" + id)));
    if (route.startsWith("POST billing_portal/configurations")) return reply({ id: "bpc_1" });
    if (route === "POST webhook_endpoints") { hooks.push({ id: "we_" + (hooks.length + 1), url: body.get("url"), status: "enabled" }); return reply({ ...hooks.at(-1), secret: "whsec_made" }); }
    if (route.startsWith("GET webhook_endpoints/")) { const hook = hooks.find(({ id }) => route.endsWith(id)); return hook ? reply(hook) : reply({ error: { type: "invalid_request_error" } }, 404); }
    if (route === "POST customers") { customers.push(1); return reply({ id: "cus_1" }); }
    if (route === "GET subscriptions" || route === "GET checkout/sessions") return reply({ data: [] });
    if (route === "POST checkout/sessions") return reply({ url: "https://checkout.stripe.test/1" });
    if (route === "POST billing_portal/sessions") return reply({ url: "https://billing.stripe.test/1" });
    return reply({ error: { type: "unknown " + route } }, 400);
  });
  return { calls, prices, hooks, count: (route) => calls.filter((call) => call.route === route).length };
}
const BARE = { OWNER_EMAIL: "patron@exemple.com", STRIPE_SECRET_KEY: "sk_test_owner", STRIPE_WEBHOOK_SECRET: undefined, STRIPE_PRICE_DISCOVERY: undefined, STRIPE_PRICE_INVESTOR: undefined, STRIPE_PRICE_AGENT: undefined };
const bare = (more) => { const site = setup({ ...BARE, ...more }); for (const key of Object.keys(site.env)) if (site.env[key] === undefined) delete site.env[key]; return site; };

test("one button prepares Stripe, then a client can pay the price shown on the home page", async (t) => {
  const site = bare(), stripe = shop(t);
  assert.equal((await site.ask("offer")).sales, false);
  await site.signIn("client@exemple.com");
  assert.equal((await site.ask("payments")).error, "owner_only");
  assert.equal((await site.ask("prepare-payments", {})).error, "owner_only");
  const client = site.jar();
  await site.signIn("patron@exemple.com");
  assert.deepEqual({ ...await site.ask("payments"), status: 0, cookie: 0 }, { status: 0, cookie: 0, key: true, mode: "test", ready: false, open: false, manual: false });
  const done = await site.ask("prepare-payments", {});
  assert.deepEqual([done.ready, done.open, JSON.stringify(done).includes("whsec")], [true, true, false]);
  const window = {};
  new Function("window", "document", "location", "Intl", "MutationObserver", require("node:fs").readFileSync(path.join(__dirname, "../offer.js"), "utf8").split("(() =>")[0])(window);
  const { plans } = await site.ask("offer");
  assert.deepEqual(Object.fromEntries(Object.entries(plans).map(([plan, { amount, currency, interval }]) => [plan, [amount, currency, interval]])),
    Object.fromEntries(Object.entries(window.COASTAL_OFFER.plans).map(([plan, amount]) => [plan, [amount, window.COASTAL_OFFER.currency, "month"]])));
  assert.equal(stripe.hooks[0].url, SITE + "/api/stripe-webhook");
  await site.ask("prepare-payments", {});
  assert.deepEqual([stripe.prices.length, stripe.hooks.length], [3, 1], "a second click makes no doubles");
  site.use(client);
  assert.equal((await site.ask("checkout", { plan: "agent", accepted: true })).url, "https://checkout.stripe.test/1");
  assert.equal(stripe.calls.at(-1).body.get("line_items[0][price]"), stripe.prices.find(({ product }) => product === "prod_agent").id);
  await site.ask("portal", {});
  assert.equal(stripe.calls.at(-1).body.get("configuration"), "bpc_1");
  const raw = JSON.stringify({ type: "customer.subscription.updated", data: { object: { customer: "cus_1" } } }), time = NOW / 1000;
  const headers = { "Stripe-Signature": `t=${time},v1=${createHmac("sha256", "whsec_made").update(time + "." + raw).digest("hex")}` };
  assert.equal((await site.ask("stripe-webhook", undefined, { raw, headers })).received, true);
});

test("a new price keeps the people who pay the old one, and test settings never serve real payments", async (t) => {
  const site = bare(), stripe = shop(t);
  stripe.prices.push({ id: "price_old", product: "prod_agent", active: true, unit_amount: 5000, currency: "usd", recurring: { interval: "month", interval_count: 1 }, lookup_key: "coastalscore_agent" });
  await site.signIn("patron@exemple.com");
  await site.ask("prepare-payments", {});
  const { value } = site.sqlite.prepare("SELECT value FROM settings").get();
  assert.match(JSON.parse(value).env.STRIPE_PRICE_AGENT, /^price_\d,price_old$/);
  assert.equal(stripe.count("POST products"), 2);
  site.env.STRIPE_SECRET_KEY = "sk_live_owner";
  const real = await site.ask("payments");
  assert.deepEqual([real.mode, real.ready, real.open], ["live", false, false]);
  site.env.STRIPE_WEBHOOK_SECRET = "whsec_hand";
  assert.equal((await site.ask("prepare-payments", {})).error, "set_by_hand");
});
