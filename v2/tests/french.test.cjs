const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const context = { window: {}, document: { title: "" } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../fr.js"), "utf8"), context);
const start = html.indexOf("const translations=");
const { toFrench, translations } = vm.runInNewContext(
  html.slice(start, html.indexOf(" function translateNode(")) + ";({ toFrench, translations })", context);

test("every fixed text of the V2 page has a French version", () => {
  const body = html.slice(html.indexOf("<body"), html.indexOf('<script src="./fr.js"')).replace(/<script[\s\S]*?<\/script>/g, "");
  const names = /^(Coastal|Score|CoastalScore|MIAMI · FLORIDA|FR|EN|Condo)$/;
  const missing = [...body.matchAll(/>([^<>]+)</g), ...body.matchAll(/(?:placeholder|title|aria-label)="([^"]+)"/g)]
    .map((match) => match[1].replace(/&amp;/g, "&").trim())
    .filter((text) => /[A-Za-z]{3}/.test(text) && !/^https?:/.test(text) && !names.test(text))
    .filter((text) => !Object.hasOwn(translations, text));
  assert.deepEqual(missing, []);
});

test("translates texts that contain numbers", () => {
  assert.equal(toFrench("39.7 years · Margin of error: ±3.2"), "39.7 ans · Marge d’erreur : ±3.2");
  assert.equal(toFrench("NOI $32,536 · annual cash flow $8,585 · NOI yield 8.13%"), "Revenu net (NOI) 32\u00a0536\u00a0$ · trésorerie annuelle 8\u00a0585\u00a0$ · rendement net 8.13%");
  assert.equal(toFrench("NOI yield is below 3% · Pending"), "Rendement net inférieur à 3 % · Pending");
  assert.equal(toFrench("Mapped flood zone: AE · SFHA flag: T"), "Zone inondable : AE · zone à risque particulier (SFHA) : oui");
  assert.equal(toFrench("Landing Rd"), "Landing Rd");
  assert.equal(toFrench("1 Main St, Miami, FL"), "1 Main St, Miami, FL");
});

test("every tab opens a section that exists", () => {
  const tabs = [...html.matchAll(/id="(tab-\w+)" aria-controls="(panel-\w+)"/g)];
  assert.equal(tabs.length, 6);
  for (const [, tab, panel] of tabs) assert.ok(html.includes(`id="${panel}" aria-labelledby="${tab}"`));
});
