const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadModule() {
  const root = path.join(__dirname, "../src/domain");
  const catalog = fs.readFileSync(path.join(root, "climate-catalog.js"), "utf8");
  const source = fs.readFileSync(path.join(root, "climate-assessment.js"), "utf8");
  const catalogUrl = "data:text/javascript;base64," + Buffer.from(catalog).toString("base64");
  const resolved = source.replace('"./climate-catalog.js"', JSON.stringify(catalogUrl));
  return import("data:text/javascript;base64," + Buffer.from(resolved).toString("base64"));
}

test("empty climate evidence remains not assessed with no score", async () => {
  const { assessClimateEvidence } = await loadModule();
  const result = assessClimateEvidence([], ["fema_nfhl_point_lookup", "nws_active_hazard_alerts"]);
  assert.equal(result.status, "not_assessed");
  assert.equal(result.coverageRatio, 0);
  assert.equal(result.score, null);
  assert.equal(result.scoreStatus, "not_calculated");
});

test("one usable source and one missing source produce partial coverage", async () => {
  const { assessClimateEvidence } = await loadModule();
  const result = assessClimateEvidence([
    { metric: "fema_nfhl_point_lookup", status: "verified", source: "FEMA", observedAt: "2026-12-22" }
  ], ["fema_nfhl_point_lookup", "noaa_sea_level_rise_screening"]);
  assert.equal(result.status, "partial");
  assert.equal(result.usable, 1);
  assert.equal(result.blocked, 1);
  assert.equal(result.indicators[1].status, "not_assessed");
  assert.equal(result.score, null);
});

test("complete evidence coverage is assessed but still has no composite score", async () => {
  const { assessClimateEvidence } = await loadModule();
  const result = assessClimateEvidence([
    { metric: "fema_nfhl_point_lookup", status: "verified", source: "FEMA", observedAt: "2026-12-22" },
    { metric: "nws_active_hazard_alerts", status: "estimated", source: "NWS", observedAt: "2026-12-22" }
  ], ["fema_nfhl_point_lookup", "nws_active_hazard_alerts"]);
  assert.equal(result.status, "assessed");
  assert.equal(result.coverageRatio, 1);
  assert.equal(result.score, null);
});

test("duplicate evidence metrics are rejected", async () => {
  const { assessClimateEvidence } = await loadModule();
  assert.throws(() => assessClimateEvidence([
    { metric: "fema_nfhl_point_lookup", status: "verified" },
    { metric: "fema_nfhl_point_lookup", status: "estimated" }
  ]), /Duplicate climate evidence metric/);
});

test("catalog distinguishes connected adapters from research-stage datasets", async () => {
  const { assessClimateEvidence } = await loadModule();
  const result = assessClimateEvidence([], ["noaa_sea_level_rise_screening"]);
  assert.equal(result.indicators[0].hazard, "coastal");
  assert.equal(result.indicators[0].status, "not_assessed");
});
