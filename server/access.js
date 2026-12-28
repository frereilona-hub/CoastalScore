// Which plan opens which file. Each plan includes the ones before it. The table of plans on the home page says the same.
import { PLANS, isPaying } from "./billing.js";

const DISCOVERY = 1, INVESTOR = 2, AGENT = 3;
const FILES = {
  "v2": DISCOVERY, "v2/src/app.js": DISCOVERY, "parcels": DISCOVERY, "parcels.js": DISCOVERY, "property-finder": DISCOVERY, "listings.js": DISCOVERY,
  "compare.js": INVESTOR, "v2/src/domain/financial.js": INVESTOR, "v2/src/domain/property-tax.js": INVESTOR,
  "v2/client": AGENT, "v2/client-compare": AGENT, "v2/src/client.js": AGENT, "v2/src/client-compare.js": AGENT, "v2/src/domain/client-page.js": AGENT
};

/** The level a path needs. Cloudflare serves a page with or without ".html", "index" and a last slash. */
export function levelNeeded(pathname) {
  const name = pathname.toLowerCase().replace(/^\/|\/+$/g, "").replace(/\.html$/, "").replace(/(^|\/)index$/, "");
  return Object.hasOwn(FILES, name) ? FILES[name] : 0;
}

/** Discovery is free for everyone as long as it has no price. A paid subscription with an unknown price opens everything: the mistake is ours. */
export function levelOf(user, discoveryIsPaid) {
  if (user && isPaying(user.status)) return user.plan ? PLANS.indexOf(user.plan) + 1 : AGENT;
  return discoveryIsPaid ? 0 : DISCOVERY;
}

export const planFor = (level) => PLANS[level - 1];
