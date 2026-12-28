const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../src/domain", file)).href);

const inputs = { price: "400000", monthlyRent: "2854", insurance: "4000", tax: "7467", maintenance: "0", vacancyPct: "5", hoaMonthly: "600", managementFeePct: "0", downPaymentPct: "25", interestRatePct: "7", loanTermYears: "30", closingCostsPct: "3" };
const flood = (value) => [{ metric: "fema_nfhl_point_lookup", status: "verified", value }];
async function content(changes = {}, lang = "fr") {
  const { buildClientSnapshot, clientContent } = await load("client-page.js");
  const { calculateOperatingScenario } = await load("financial.js");
  const used = { ...inputs, ...changes.inputs };
  const snapshot = buildClientSnapshot({ address: "1500 Bay Rd, Miami Beach, FL 33139", record: { type: "Condo", unit: "1004S", parcelId: "1" }, profile: { type: "Condo", beds: "1" },
    coordinates: { latitude: 25.7, longitude: -80.1 }, evidence: [], ...changes, inputs: used, scenario: calculateOperatingScenario(used) });
  return { snapshot, page: clientContent(JSON.parse(JSON.stringify(snapshot)), lang) };
}

test("a complete file adds up and names the unit", async () => {
  const { snapshot, page } = await content({ estimated: ["tax"] });
  assert.match(snapshot.address, /#1004S/);
  const amount = (text) => Number(text.replace(/[^\d]/g, ""));
  const sum = page.money.costs.reduce((total, row) => total + amount(row.value), 0);
  assert.ok(Math.abs(sum - amount(page.money.total.value)) <= 3);
  assert.equal(page.money.costs.find((row) => row.label === "Taxe foncière").note, "estimation");
  assert.match(page.money.rental[1].value, /%$/);
});

test("a missing cost hides the total and the return", async () => {
  const { page } = await content({ inputs: { insurance: "0" } });
  assert.equal(page.money.total.value, "À compléter");
  assert.ok(page.money.rental.slice(1).every((row) => row.value === "À compléter"));
});

test("an example price or rent is never shown", async () => {
  const price = (await content({ examples: ["price"] })).page;
  assert.equal(price.money.price.value, "À compléter");
  assert.equal(price.money.costs[0].value, "À compléter");
  const rent = (await content({ examples: ["rent"] })).page;
  assert.equal(rent.money.rental[0].value, "À compléter");
  assert.notEqual(rent.money.total.value, "À compléter");
});

test("missing sources are never shown as low risk", async () => {
  const { page } = await content();
  assert.ok(page.risks.every((risk) => risk.value === "Non obtenu" && !risk.high));
});

test("flood zones are explained, part of a parcel included", async () => {
  const part = (await content({ evidence: flood({ floodZone: "X", sfha: "F", higherOnParcel: true, parcelZones: ["AE", "X"] }) })).page.risks[0];
  assert.deepEqual([part.value, part.high], ["AE", true]);
  assert.match(part.text, /Une partie de la parcelle/);
  const low = (await content({ evidence: flood({ floodZone: "X", sfha: "F", zoneSubtype: "AREA OF MINIMAL FLOOD HAZARD" }) }, "en")).page.risks[0];
  assert.match(low.text, /not zero/);
  assert.equal(low.high, false);
});

test("the comparison shows only what is known for each property", async () => {
  const { comparisonContent } = await load("client-page.js");
  const { buildSavedAnalysis } = await load("saved-property.js");
  const { calculateOperatingScenario } = await load("financial.js");
  const save = (address, changes = {}, more = {}) => {
    const used = { ...inputs, ...changes };
    return JSON.parse(JSON.stringify(buildSavedAnalysis({ address, record: { type: "Condo" }, inputs: used, scenario: calculateOperatingScenario(used), evidence: [], ...more })));
  };
  const old = save("1 A St, Miami, FL 33139", { insurance: "0" });
  delete old.facts;
  const full = save("2 B St, Miami, FL 33139", {}, { estimated: ["tax"], facts: { type: "Condo", beds: "2", area: "900", priceSource: "sale" },
    evidence: flood({ floodZone: "X", sfha: "F", zoneSubtype: "0.2 PCT ANNUAL CHANCE FLOOD HAZARD" }) });
  const page = comparisonContent([old, full], "fr", { costs: true, rental: true });
  const row = (label) => page.groups.flatMap((group) => group.rows).find((item) => item.label === label);
  const cells = (label) => row(label).cells;
  assert.deepEqual(cells("Type").map((cell) => cell.value), ["Non obtenu", "Copropriété"]);
  assert.equal(row("Zone inondable (FEMA)").note, "Risque modéré");
  assert.equal(cells("Total par mois")[0].value, "À compléter");
  assert.equal(cells("Rendement net")[0].value, "À compléter");
  assert.match(cells("Total par mois")[1].value, /^\$3,5\d\d$/);
  assert.deepEqual(cells("Taxe foncière").map((cell) => cell.note), ["", "estimation"]);
  assert.match(row("Mensualité du prêt").note, /7 %/);
  assert.equal(comparisonContent([old, full], "en", { costs: false }).groups.length, 2);
});
