// Copies only the files of the site to dist/: the server, tests and notes stay out of it.
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";

const PAGES = ["index.html", "property-finder.html", "parcels.html", "legal.html", "account.html"];
const FILES = ["site.css", "coast.svg", "logo.svg", "logo-light.svg", "logo-180.png", "en.js", "offer.js", "footer.js", "compare.js", "listings.js", "parcels.js", "legal.js", "account.js", "session.js", "access.js", "home-tools.js", "reviews.js", "owner-payment.js", "home-reviews.js", "page-language.js"];
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/v2", { recursive: true });
for (const name of [...PAGES, ...FILES, "images", "videos", "src/core"]) cpSync(name, "dist/" + name, { recursive: true });
for (const name of ["index.html", "client.html", "client-compare.html", "client.css", "fr.js", "src"]) cpSync("v2/" + name, "dist/v2/" + name, { recursive: true });
console.log("Site ready in dist/: " + readdirSync("dist").length + " entries.");
