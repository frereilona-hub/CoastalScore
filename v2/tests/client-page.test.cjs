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
