const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");

test("every home page text has an English version", () => {
  const window = {};
  new Function("window", read("en.js"))(window);
  const source = html.slice(html.indexOf(" const translations="), html.indexOf(' let lang="fr"'));
  const translations = new Function("window", source + ";return translations")(window);
  const body = html.slice(html.indexOf("<body"), html.indexOf("<script", html.indexOf("<body")));
  const names = /^(CoastalScore|✧ CoastalScore guide|EN|FR|AE|[\d.]+ ft|1500 Bay Rd.*|\d+ \/ \w+|(FEMA Flood|NOAA|FDLE|Florida DOE).*)$/;
  const missing = [...body.matchAll(/>([^<>]+)</g)]
    .map((match) => match[1].trim())
    .filter((text) => /[a-zà-ÿ]{2}/i.test(text) && !names.test(text) && !(text in translations));
  assert.deepEqual([...new Set(missing)], []);
});

test("every menu entry opens a page that exists", () => {
  const targets = [...html.matchAll(/data-page="(\w+)"/g)].map((match) => match[1])
    .concat([...read("property-finder.html").matchAll(/href="\.\/#(\w+)"/g)].map((match) => match[1]));
  assert.ok(targets.length > 10);
  for (const id of targets) assert.match(html, new RegExp(`<section class="page[^"]*" id="${id}"`));
});
