const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = (name) => import(pathToFileURL(path.join(__dirname, "../src/domain", name)));

test("scores only with flood and storm data, and never treats unknown sea level as safe", async () => {
  const { calculateOverallScore } = await load("overall-score.js");
  assert.equal(calculateOverallScore({ floodRisk: null, annualLossPer100k: 20 }).score, null);
  assert.equal(calculateOverallScore({ floodRisk: 20, annualLossPer100k: null }).score, null);
  const inland = calculateOverallScore({ floodRisk: 20, annualLossPer100k: 29, seaLevel: { result: "dry" } });
  assert.equal(inland.score, 86);
  const unknown = calculateOverallScore({ floodRisk: 80, annualLossPer100k: 400, seaLevel: { result: "inconclusive" } });
  assert.equal(unknown.points.sea, null);
  assert.equal(unknown.score, 24);
  assert.equal(calculateOverallScore({ floodRisk: 20, annualLossPer100k: 29, seaLevel: { result: "dry" }, financialRisk: 80 }).score, 60);
});

test("lists nearby schools closest first and reports a failure", async () => {
  const { loadNearbySchools } = await load("schools.js");
  const pin = { latitude: 28.5, longitude: -81.4 };
  const row = (NAME, LAT) => ({ attributes: { NAME, LAT, LON: -81.4, STREET: "1 A St", CITY: "Orlando" } });
  const result = await loadNearbySchools(pin, async () => ({ ok: true, json: async () => ({ features: [row("Far", 28.52), row("Near", 28.501)] }) }));
  assert.deepEqual(result.schools.map((school) => school.name), ["Near", "Far"]);
  assert.equal((await loadNearbySchools(pin, async () => ({ ok: true, json: async () => ({ error: {} }) }))).status, "unavailable");
});
