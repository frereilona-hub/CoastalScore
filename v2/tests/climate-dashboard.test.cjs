const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
async function load() {
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/climate-dashboard.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}
test("summarizes FEMA flood zones without converting an empty intersection to zero risk", async () => {
  const { buildClimateDashboard } = await load();
  const dashboard = buildClimateDashboard([{ metric: "fema_nfhl_point_lookup", status: "verified", value: { result: "NO_INTERSECTING_FEATURE" }, source: "FEMA" }]);
  assert.match(dashboard.flood.detail, /does not establish/);
  assert.equal(dashboard.score, null);
});
test("distinguishes no active alerts from absence of climate risk", async () => {
  const { buildClimateDashboard } = await load();
  const dashboard = buildClimateDashboard([{ metric: "nws_active_hazard_alerts", status: "verified", value: { zoneId: "FLZ172", count: 0, alerts: [] } }]);
  assert.match(dashboard.alerts.detail, /No active NWS alerts/);
  assert.match(dashboard.alerts.detail, /does not mean no climate risk/);
});
test("keeps historical wind, heat and coastal analysis unavailable until connected", async () => {
  const { buildClimateDashboard } = await load();
  const dashboard = buildClimateDashboard([]);
  for (const key of ["wind", "heat", "coastal"]) assert.equal(dashboard[key].status, "not_assessed");
  assert.equal(dashboard.scoreStatus, "not_calculated");
});
test("exposes active alert details and severity for the interface", async () => {
  const { buildClimateDashboard } = await load();
  const alert = { event: "Flood Warning", severity: "Severe", headline: "Flood warning in effect" };
  const dashboard = buildClimateDashboard([{ metric: "nws_active_hazard_alerts", status: "verified", value: { zoneId: "FLZ172", count: 1, alerts: [alert] } }]);
  assert.equal(dashboard.alerts.items[0].severity, "Severe");
  assert.equal(dashboard.alerts.count, 1);
});
