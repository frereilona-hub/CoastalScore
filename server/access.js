// Which files need the free month or a paid plan. The plan opens every tool.
import { isPaying } from "./billing.js";

const PRO = 1;
const FILES = {
  "v2": PRO, "v2/src/app.js": PRO, "parcels": PRO, "parcels.js": PRO, "property-finder": PRO, "listings.js": PRO,
  "compare.js": PRO, "v2/src/domain/financial.js": PRO, "v2/src/domain/property-tax.js": PRO,
  "v2/client": PRO, "v2/client-compare": PRO, "v2/src/client.js": PRO, "v2/src/client-compare.js": PRO, "v2/src/domain/client-page.js": PRO
};

/** The level a path needs. Cloudflare serves a page with or without ".html", "index" and a last slash. */
export function levelNeeded(pathname) {
  const name = pathname.toLowerCase().replace(/^\/|\/+$/g, "").replace(/\.html$/, "").replace(/(^|\/)index$/, "");
  return Object.hasOwn(FILES, name) ? FILES[name] : 0;
}

const DAY = 86_400_000, USUAL_TRIAL = 30;

/** Days of free trial, once sales are open. "0" means no trial. */
export function trialDays(env) {
  return /^\d{1,2}$/.test(String(env.TRIAL_DAYS ?? "").trim()) ? Number(env.TRIAL_DAYS) : USUAL_TRIAL;
}
export const trialEnd = (user, env) => user?.trial_at && trialDays(env) ? user.trial_at + trialDays(env) * DAY : null;

/** 1 during the free month and with any paid subscription, else 0. */
export function levelOf(user, { trialUntil, now }) {
  return isPaying(user.status) || trialUntil > now ? PRO : 0;
}
