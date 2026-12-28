const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../src/domain", file)).href);

const inputs = { price: "400000", monthlyRent: "3000", insurance: "4000", tax: "5000", maintenance: "1000", vacancyPct: "5", hoaMonthly: "500", managementFeePct: "0", downPaymentPct: "25", interestRatePct: "7", loanTermYears: "30", closingCostsPct: "3" };
const evidence = [
  { metric: "fema_nfhl_point_lookup", status: "verified", value: { floodZone: "AE", sfha: "T" } },
  { metric: "fema_national_risk_index", status: "estimated", value: { hurricane: { eventsPerYear: 0.28, lossPer100k: 78 }, coastal: { eventsPerYear: 3.1, lossPer100k: 44 } } },
  { metric: "coastal_elevation_sea_level", status: "unavailable", value: null }
];
const memory = () => { const data = {}; return { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } }; };
async function build(changes = {}) {
  const { buildSavedAnalysis } = await load("saved-property.js");
  const { calculateOperatingScenario } = await load("financial.js");
  const all = { address: "1500 Bay Rd, Miami Beach, FL 33139", record: { type: "Condo", unit: "1004S" }, evidence, inputs, ...changes };
  return buildSavedAnalysis({ ...all, scenario: calculateOperatingScenario(all.inputs) });
}

test("a saved analysis keeps official figures and names the chosen unit", async () => {
  const item = await build();
  assert.equal(item.address, "1500 Bay Rd #1004S, Miami Beach, FL 33139");
  assert.deepEqual(item.flood, { zone: "AE", high: true, partOfParcel: false, moderate: false });
  assert.equal(item.stormLossPer100k, 122);
  assert.deepEqual(item.sources, { usable: 2, total: 3 });
  assert.ok(Number.isFinite(item.cashFlow));
});

test("a source that failed stays unknown", async () => {
  const item = await build({ evidence: [] });
  assert.equal(item.flood, null);
  assert.equal(item.elevationFt, null);
  assert.equal(item.stormLossPer100k, null);
});

test("returns are withheld while costs are missing or a value is only an example", async () => {
  const noCosts = await build({ inputs: { ...inputs, insurance: "0", hoaMonthly: "0" } });
  assert.deepEqual(noCosts.missing, ["insurance", "hoa"]);
  assert.equal(noCosts.cashFlow, null);
  const example = await build({ examples: ["price"] });
  assert.equal(example.price, null);
  assert.equal(example.noiYieldPct, null);
});

test("the same home is updated, another unit is added", async () => {
  const { saveAnalysis, readSavedAnalyses, removeAnalysis, propertyKey } = await load("saved-property.js");
  assert.equal(propertyKey("1500 Bay Rd #1004S, Miami Beach, FL"), propertyKey("1500 Bay Rd Unit 1004S, Miami Beach, FL"));
  const storage = memory();
  saveAnalysis(storage, await build());
  saveAnalysis(storage, await build({ address: "1500 Bay Rd Unit 1004S, Miami Beach, FL 33139" }));
  saveAnalysis(storage, await build({ record: { type: "Condo", unit: "1005S" } }));
  const items = readSavedAnalyses(storage);
  assert.equal(items.length, 2);
  removeAnalysis(storage, items[0].id);
  assert.equal(readSavedAnalyses(storage).length, 1);
});

test("damaged storage reads as empty", async () => {
  const { readSavedAnalyses } = await load("saved-property.js");
  assert.deepEqual(readSavedAnalyses({ getItem: () => "{oops" }), []);
});

test("every text of the Compare page has an English version", () => {
  const window = {};
  new Function("window", fs.readFileSync(path.join(__dirname, "../../en.js"), "utf8"))(window);
  const home = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
  const source = fs.readFileSync(path.join(__dirname, "../../compare.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const french = [...source.matchAll(/"([^"\n]+)"/g)].map((match) => match[1]).filter((text) => /^[A-ZÀ]?[a-zà-ÿ]+(?:[ ’:]|$)|[«À]/.test(text) && /[A-ZÀ-ÿ]| /.test(text) && !/^(btn|table|cell|empty|compare|savedAnalyses)/.test(text));
  assert.ok(french.length > 15);
  assert.deepEqual(french.filter((text) => !(text in window.COASTAL_EN) && !home.includes(`"${text}":`)), []);
});
