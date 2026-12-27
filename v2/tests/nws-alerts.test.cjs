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

test("uses the restricted relay and returns active alerts with provenance", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  let requestedUrl = "";
  const record = await lookupActiveNwsAlerts({
    workerUrl: "https://coastalscore-nws.example.workers.dev/",
    latitude: 25.76,
    longitude: -80.19,
    fetchImpl: async (url) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => ({
        source: "NOAA National Weather Service API",
        queriedAt: "2026-12-27T12:00:00.000Z",
        coordinates: { lat: 25.76, lon: -80.19 },
        forecastZone: "FLZ172",
        alerts: [{ event: "Flood Warning", severity: "Severe" }]
      }) };
    }
  });
  assert.equal(record.status, "verified");
  assert.equal(record.value.zoneId, "FLZ172");
  assert.equal(record.value.count, 1);
  assert.match(requestedUrl, /lat=25.76/);
  assert.match(requestedUrl, /lon=-80.19/);
});

test("returns unavailable when the Worker is not configured", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  const record = await lookupActiveNwsAlerts({ latitude: 25.76, longitude: -80.19 });
  assert.equal(record.status, "unavailable");
  assert.equal(record.value, null);
});

test("rejects invalid coordinates and non-HTTPS relay URLs", async () => {
  const { lookupActiveNwsAlerts } = await loadAdapter();
  let called = false;
  const invalidCoordinates = await lookupActiveNwsAlerts({
    workerUrl: "https://example.workers.dev", latitude: 120, longitude: -80,
    fetchImpl: async () => { called = true; throw new Error("should not run"); }
  });
  const invalidUrl = await lookupActiveNwsAlerts({
    workerUrl: "http://example.workers.dev", latitude: 25.76, longitude: -80.19,
    fetchImpl: async () => { called = true; throw new Error("should not run"); }
  });
  assert.equal(invalidCoordinates.status, "unavailable");
  assert.equal(invalidUrl.status, "unavailable");
  assert.equal(called, false);
});
