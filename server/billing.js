// Stripe keeps the cards, invoices and payments. This file only asks it questions.
/** The only plan paid online. Découverte is the free month, and Entreprise is agreed by message. */
export const PLANS = ["pro"];
/** Price per month; the same amounts are shown by offer.js. */
export const AMOUNTS = { pro: 19 };
export const CURRENCY = "USD";
export const VERSION = "2025-06-30.basil"; // fixed, so that a change at Stripe cannot surprise the site
const SIGNATURE_LIFE = 300_000;
const PRICE_LIFE = 300_000;

/** A late payment keeps the access while Stripe tries the card again. */
export const isPaying = (status) => ["active", "trialing", "past_due"].includes(status);

function flatten(value, prefix = "", output = new URLSearchParams()) {
  for (const [key, item] of Object.entries(value || {})) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (item && typeof item === "object") flatten(item, name, output); else if (item !== undefined && item !== null) output.append(name, String(item));
  }
  return output;
}

export async function stripe(env, method, path, values, idempotencyKey) {
  const fields = flatten(values), inUrl = method !== "POST" && String(fields);
  const response = await fetch("https://api.stripe.com/v1/" + path + (inUrl ? "?" + fields : ""), {
    method, signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: "Bearer " + env.STRIPE_SECRET_KEY, "Stripe-Version": VERSION,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
    },
    ...(method === "POST" ? { body: String(fields) } : {})
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error("Stripe refused the request"), { name: "StripeError", code: `${response.status} ${data?.error?.code || data?.error?.type || ""}` });
  return data;
}

/** Prices of a plan: the first is on sale, any others are older ones that subscribers still pay. */
const pricesOf = (env, plan) => String(env["STRIPE_PRICE_" + plan.toUpperCase()] || "").split(",").map((id) => id.trim()).filter(Boolean);
export const priceOnSale = (env, plan) => pricesOf(env, plan)[0] || null;
const planOf = (env, price) => PLANS.find((plan) => pricesOf(env, plan).includes(price)) || null;

/** Copies the present subscription of a customer from Stripe. */
export async function syncCustomer(env, db, customer) {
  const { data } = await stripe(env, "GET", "subscriptions", { customer, status: "all", limit: 100 });
  // Newest first at Stripe; one that gives access counts before any other.
  const item = data.find(({ status }) => isPaying(status)) || data[0];
  const line = item?.items?.data?.[0], end = line?.current_period_end;
  const state = item
    ? { plan: planOf(env, line?.price?.id), status: item.status, periodEnd: end ? end * 1000 : null, ending: Boolean(item.cancel_at_period_end || item.cancel_at) }
    : { plan: null, status: null, periodEnd: null, ending: false };
  if (item && !state.plan) console.error("subscription with an unknown price");
  await db.saveSubscription(customer, state);
  return state;
}

/** Closes the payment pages still open for a customer. */
export async function stopCheckouts(env, customer) {
  const { data } = await stripe(env, "GET", "checkout/sessions", { customer, status: "open", limit: 100 });
  for (const { id } of data) await stripe(env, "POST", `checkout/sessions/${encodeURIComponent(id)}/expire`);
}

let prices = null;
export const forgetPrices = () => { prices = null; };
/** The amounts shown are the ones that Stripe will charge. */
export async function planPrices(env, now) {
  if (prices && prices.key === env.STRIPE_SECRET_KEY && now - prices.at < PRICE_LIFE) return prices.plans;
  const plans = {};
  await Promise.all(PLANS.map(async (plan) => {
    const id = priceOnSale(env, plan);
    if (!id) return;
    const price = await stripe(env, "GET", "prices/" + encodeURIComponent(id));
    if (price.active && Number.isInteger(price.unit_amount) && price.recurring?.interval_count === 1 && ["month", "year"].includes(price.recurring.interval)) {
      plans[plan] = { amount: price.unit_amount / 100, currency: price.currency.toUpperCase(), interval: price.recurring.interval };
    }
  }));
  prices = { key: env.STRIPE_SECRET_KEY, at: now, plans };
  return plans;
}

/** The message sent by Stripe, or null when its signature is wrong or too old. */
export async function readEvent(body, header, secret, now) {
  const parts = String(header || "").split(",").map((part) => part.trim().split("="));
  const time = parts.find(([name]) => name === "t")?.[1];
  if (!/^\d+$/.test(time || "") || Math.abs(now - Number(time) * 1000) > SIGNATURE_LIFE) return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const [name, value] of parts) {
    if (name !== "v1" || !/^[0-9a-f]{64}$/.test(value || "")) continue;
    const signature = Uint8Array.from(value.match(/../g), (byte) => parseInt(byte, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, encoder.encode(time + "." + body))) {
      try { return JSON.parse(body); } catch { return null; }
    }
  }
  return null;
}
