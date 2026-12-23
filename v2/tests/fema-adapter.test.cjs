const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadAdapter() {
  const qualitySource = fs.readFileSync(path.join(__dirname, "../src/domain/quality.js"), "utf8");
  const femaSource = fs.readFileSync(path.join(__dirname, "../src/domain/fema.js"), "utf8");
  const qualityUrl = "data:text/javascript;base64," + Buffer.from(qualitySource).toString("base64");
  const femaWithResolvedImport = femaSource.replace(
    '"./quality.js"', JSON.stringify(qualityUrl)
  );
  const femaUrl = "data:text/javascript;base64," + Buffer.from(femaWithResolvedImport).toString("base64");
  return import(femaUrl);
}

test("builds a validated FEMA worker lookup URL", async () => {
  const { buildFemaLookupUrl } = await loadAdapter();
  const url = new URL(buildFemaLookupUrl("https://example.workers.dev/", 25.76, -80.19));
  assert.equal(url.searchParams.get("lat"), "25.76");
  assert.equal(url.searchParams.get("lon"), "-80.19");
  assert.throws(() => buildFemaLookupUrl("", 25, -80), /not configured/);
  assert.throws(() => buildFemaLookupUrl("https://example.workers.dev", 91, -80), /Valid decimal/);
});

test("marks a direct FEMA mapped zone as verified", async () => {
  const { normalizeFemaResponse } = await loadAdapter();
  const record = normalizeFemaResponse({
    source: "FEMA National Flood Hazard Layer",
    layer: 28,
    queriedAt: "2026-12-22T12:00:00.000Z",
    coordinates: { lat: 25.76, lon: -80.19 },
    features: [{ attributes: { FLD_ZONE: "AE", SFHA_TF: "T", DFIRM_ID: "12086C" } }]
  });
  assert.equal(record.status, "verified");
  assert.equal(record.value.floodZone, "AE");
  assert.equal(record.value.sfha, "T");
});

test("does not turn an empty FEMA result into zero flood risk", async () => {
  const { normalizeFemaResponse } = await loadAdapter();
  const record = normalizeFemaResponse({
    source: "FEMA National Flood Hazard Layer",
    layer: 28,
    queriedAt: "2026-12-22T12:00:00.000Z",
    coordinates: { lat: 25.76, lon: -80.19 },
    features: []
  });
  assert.equal(record.status, "verified");
  assert.equal(record.value.result, "NO_INTERSECTING_FEATURE");
  assert.match(record.limitations.join(" "), /does not mean the property has no flood risk/);
});

test("labels county fallback as estimated and relay failures unavailable", async () => {
  const { normalizeFemaResponse } = await loadAdapter();
  const fallback = normalizeFemaResponse({
    source: "Miami-Dade County GIS — FEMA-derived flood-zone layer",
    layer: 63,
    queriedAt: "2026-12-22T12:00:00.000Z",
    coordinates: { lat: 25.76, lon: -80.19 },
    fallback: true,
    features: [{ attributes: { FLD_ZONE: "X", SFHA_TF: "F" } }]
  });
  assert.equal(fallback.status, "estimated");
  const unavailable = normalizeFemaResponse({ error: "upstream timeout" });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.value, null);
});
