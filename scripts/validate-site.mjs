import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

function validateHtml(path) {
  const html = readFileSync(path, "utf8");
  const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1])
    .filter((source) => source.trim());

  if (inlineScripts.length === 0) throw new Error("No inline JavaScript found in " + path);
  for (const [index, source] of inlineScripts.entries()) {
    try { new Function(source); }
    catch (error) { throw new Error(path + " inline script " + (index + 1) + " has a syntax error: " + error.message); }
  }

  for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    if (!/^(https?:)?\/\//.test(src) && !existsSync(join(dirname(path), src))) {
      throw new Error(path + " loads a missing local script: " + src);
    }
  }

  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length) throw new Error(path + " has duplicate HTML id(s): " + [...new Set(duplicates)].join(", "));

  const references = inlineScripts.flatMap((source) =>
    [...source.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((match) => match[1])
  );
  const missing = [...new Set(references.filter((id) => !ids.includes(id)))];
  if (missing.length) throw new Error(path + " references missing DOM id(s): " + missing.join(", "));
  return { html, ids };
}

validateHtml("index.html");
const v2 = validateHtml("v2/index.html");
const app = readFileSync("v2/src/app.js", "utf8");
const appIds = [...app.matchAll(/byId\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]);
const missingAppIds = [...new Set(appIds.filter((id) => !v2.ids.includes(id)))];
if (missingAppIds.length) throw new Error("V2 app references missing DOM id(s): " + missingAppIds.join(", "));

for (const feature of ["createPropertyDraft", "confirmPropertyLocation", "refreshFinancials", "saveFinancialScenario"]) {
  if (!app.includes(feature)) throw new Error("V2 app feature is missing: " + feature);
}
for (const file of [
  "v2/src/domain/financial.js",
  "v2/src/domain/quality.js",
  "v2/src/domain/property-analysis.js",
  "v2/src/domain/fema.js",
  "v2/src/domain/nws-alerts.js",
  "v2/nws-alerts-worker.js",
  "v2/client.html",
  "v2/client.css",
  "v2/src/client.js",
  "v2/src/client-shared.js",
  "v2/client-compare.html",
  "v2/src/client-compare.js",
  "v2/src/domain/backup.js",
  "v2/src/domain/broward-address.js",
  "v2/src/domain/palm-beach.js",
  "v2/src/domain/parcel-address.js",
  "v2/src/domain/parcel-map.js",
  "v2/src/domain/satellite.js",
  "legal.html",
  "legal.js",
  "account.html",
  "account.js",
  "session.js",
  "access.js",
  "logo.svg",
  "logo-light.svg",
  "logo-180.png",
  "home-tools.js",
  "reviews.js",
  "owner-payment.js",
  "server/payments.js",
  "home-reviews.js",
  "server/reviews.js",
  "server/access.js",
  "server/worker.js",
  "server/database.js",
  "server/billing.js",
  "server/messages.js",
  "wrangler.jsonc",
  "page-language.js",
  "footer.js",
  "offer.js",
  "parcels.html",
  "parcels.js"
]) {
  if (!existsSync(file)) throw new Error("Required V2 module is missing: " + file);
}

console.log("CoastalScore validation passed: root and V2 HTML, inline scripts, unique IDs, " +
  appIds.length + " V2 DOM references and required product modules.");
