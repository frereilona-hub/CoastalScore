const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadAdapter() {
  const quality = fs.readFileSync(path.join(__dirname, "../src/domain/quality.js"), "utf8");
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/nws-alerts.js"), "utf8");
  const qualityUrl = "data:text/javascript;base64," + Buffer.from(quality).toString("base64");
  const resolved = source.replace('"./quality.js"', JSON.stringify(qualityUrl));
  return import("data:text/javascript;base64," + Buffer.from(resolved).toString("base64"));
}

test("resolves NWS forecast zone and returns active alerts with provenance", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("/points/")) {
      return { ok: true, json: async () => ({ properties: {
        forecastZone: "https://api.weather.gov/zones/forecast/FLZ172"
      } }) };
    }
    return { ok: true, json: async () => ({ features: [{
      id: "https://api.weather.gov/alerts/123",
      properties: { event: "Flood Warning", severity: "Severe", certainty: "Likely",
        urgency: "Immediate", headline: "Flood Warning issued", effective: "2026-12-22T10:00:00Z",
        expires: "2026-12-22T16:00:00Z" }
    }] }) };
  };
  const record = await lookupActiveNwsAlerts({ latitude: 25.76, longitude: -80.19, fetchImpl });
  assert.equal(record.status, "verified");
  assert.equal(record.value.zoneId, "FLZ172");
  assert.equal(record.value.count, 1);
  assert.equal(record.value.alerts[0].event, "Flood Warning");
  assert.equal(calls.length, 2);
});

test("returns unavailable rather than a low-risk result when NWS fails", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  const record = await lookupActiveNwsAlerts({
    latitude: 25.76, longitude: -80.19,
    fetchImpl: async () => ({ ok: false, status: 503 })
  });
  assert.equal(record.status, "unavailable");
  assert.equal(record.value, null);
});

test("rejects invalid coordinates without making a network request", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  let called = false;
  const record = await lookupActiveNwsAlerts({
    latitude: 120, longitude: -80,
    fetchImpl: async () => { called = true; throw new Error("should not run"); }
  });
  assert.equal(record.status, "unavailable");
  assert.equal(called, false);
});
