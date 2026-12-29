// Prepares Stripe for the owner of the site: products, prices, customer page and messages. It can be run again without making doubles.
import { AMOUNTS, CURRENCY, PLANS, VERSION, forgetPrices, stripe } from "./billing.js";

const NAMES = { discovery: "Découverte / Discovery", investor: "Investisseur / Investor", agent: "Agent" };
const EVENTS = ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"];

/** Test and real payments are two separate worlds at Stripe, so their settings are kept apart. */
export const paymentMode = (env) => /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || "") ? "live" : "test";
const settingName = (env) => "stripe-" + paymentMode(env);
const readSaved = async (env, db) => JSON.parse(await db.setting(settingName(env)) || "{}");

/** Adds the saved settings. Anything written by hand in Cloudflare comes first. */
export async function withPayments(env, db) {
  return env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET ? { ...(await readSaved(env, db)).env, ...env } : env;
}

async function preparePrice(env, plan, known) {
  const lookup = "coastalscore_" + plan, { data: [current] } = await stripe(env, "GET", "prices", { lookup_keys: [lookup], active: true, limit: 1 });
  if (current?.unit_amount === AMOUNTS[plan] * 100 && current.currency === CURRENCY.toLowerCase() && current.recurring?.interval === "month") return { product: current.product, ids: [current.id, ...known] };
  const product = current?.product || (await stripe(env, "POST", "products", { name: "CoastalScore – " + NAMES[plan], metadata: { plan } })).id;
  const price = await stripe(env, "POST", "prices", { product, unit_amount: AMOUNTS[plan] * 100, currency: CURRENCY.toLowerCase(), recurring: { interval: "month" }, lookup_key: lookup, transfer_lookup_key: true });
  return { product, ids: [price.id, ...(current ? [current.id] : []), ...known] };
}

async function preparePortal(env, origin, products, known) {
  return (await stripe(env, "POST", "billing_portal/configurations" + (known ? "/" + encodeURIComponent(known) : ""), {
    business_profile: { privacy_policy_url: origin + "/legal.html#privacy", terms_of_service_url: origin + "/legal.html#sales" },
    features: {
      invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: "at_period_end" },
      subscription_update: { enabled: true, default_allowed_updates: ["price"], proration_behavior: "create_prorations", products }
    }
  })).id;
}

async function prepareWebhook(env, url, known) {
  if (known) {
    const now = await stripe(env, "GET", "webhook_endpoints/" + encodeURIComponent(known.id)).catch((error) => { if (String(error.code).startsWith("404")) return null; throw error; });
    if (now?.url === url && now.status === "enabled") return known;
    if (now) await stripe(env, "DELETE", "webhook_endpoints/" + encodeURIComponent(known.id));
  }
  const { id, secret } = await stripe(env, "POST", "webhook_endpoints", { url, enabled_events: EVENTS, api_version: VERSION });
  return { id, secret };
}

export async function preparePayments(env, db, origin) {
  const saved = await readSaved(env, db), settings = {}, products = [];
  for (const plan of PLANS) {
    const name = "STRIPE_PRICE_" + plan.toUpperCase();
    const { product, ids } = await preparePrice(env, plan, (saved.env?.[name] || "").split(",").filter(Boolean));
    // The first price is on sale; people who pay an older one keep their plan.
    settings[name] = [...new Set(ids)].join(",");
    products.push({ product, prices: [ids[0]] });
  }
  settings.STRIPE_PORTAL = await preparePortal(env, origin, products, saved.env?.STRIPE_PORTAL);
  const webhook = await prepareWebhook(env, origin + "/api/stripe-webhook", saved.webhook);
  settings.STRIPE_WEBHOOK_SECRET = webhook.secret;
  await db.saveSetting(settingName(env), JSON.stringify({ env: settings, webhook }));
  forgetPrices();
}
