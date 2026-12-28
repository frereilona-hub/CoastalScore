const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadModule() {
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/neighborhood.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

test("builds a Census reverse geography lookup from confirmed coordinates", async () => {
  const { buildCensusGeographyUrl } = await loadModule();
  const url = new URL(buildCensusGeographyUrl({ latitude: 25.7617, longitude: -80.1918 }));
  assert.equal(url.hostname, "geocoding.geo.census.gov");
  assert.equal(url.pathname, "/geocoder/geographies/coordinates");
  assert.equal(url.searchParams.get("x"), "-80.1918");
  assert.equal(url.searchParams.get("y"), "25.7617");
  assert.equal(url.searchParams.get("vintage"), "Current_Current");
  assert.throws(() => buildCensusGeographyUrl({ latitude: 100, longitude: 0 }), /Valid confirmed/);
});

test("normalizes a valid census tract and refuses incomplete geography codes", async () => {
  const { normalizeCensusTract } = await loadModule();
  const valid = normalizeCensusTract({ result: { geographies: { "Census Tracts": [{
    STATE: "12", COUNTY: "086", TRACT: "009801", NAME: "Census Tract 98.01"
  }] } } });
  assert.equal(valid.status, "matched");
  assert.equal(valid.tract.geoid, "12086009801");
  const invalid = normalizeCensusTract({ result: { geographies: { "Census Tracts": [{ STATE: "12", COUNTY: "86", TRACT: "981" }] } } });
  assert.equal(invalid.status, "unavailable");
});

const tract = { state: "12", county: "086", tract: "009801", geoid: "12086009801" };
const line = (table, value, error) => ({ estimate: { [table + "001"]: value }, error: { [table + "001"]: error } });
const acsPayload = () => ({
  geography: { "14000US12086009801": { name: "Census Tract 98.01, Miami-Dade, FL" } },
  data: { "14000US12086009801": {
    B01003: line("B01003", 4200, 300), B01002: line("B01002", 39.2, 2.1), B19013: line("B19013", 85000, 12000),
    B25077: line("B25077", 450000, 50000), B25064: line("B25064", 2200, 250),
    B25003: { estimate: { B25003001: 1000, B25003002: 425, B25003003: 575 }, error: {} }
  } }
});
const geographyPayload = { result: { geographies: { "Census Tracts": [{ STATE: "12", COUNTY: "086", TRACT: "009801", NAME: "Census Tract 98.01" }] } } };

test("builds a keyless ACS 2024 five-year tract query", async () => {
  const { buildAcsUrl } = await loadModule();
  const url = new URL(buildAcsUrl(tract));
  assert.equal(url.hostname, "api.censusreporter.org");
  assert.match(url.pathname, /acs2024_5yr$/);
  assert.equal(url.searchParams.get("geo_ids"), "14000US12086009801");
  assert.throws(() => buildAcsUrl({}), /valid Census tract/);
});

test("normalizes ACS estimates without treating missing values as zero", async () => {
  const { normalizeAcsData } = await loadModule();
  const result = normalizeAcsData(acsPayload(), tract);
  assert.equal(result.status, "estimated");
  assert.equal(result.metrics.population.value, 4200);
  assert.equal(result.metrics.medianGrossRent.marginOfError, 250);
  assert.equal(result.metrics.ownerOccupiedPct.value, 42.5);
  const gaps = acsPayload();
  gaps.data["14000US12086009801"].B01003.estimate.B01003001 = null;
  delete gaps.data["14000US12086009801"].B25003;
  const missing = normalizeAcsData(gaps, tract);
  assert.equal(missing.metrics.population.value, null);
  assert.equal(missing.metrics.ownerOccupiedPct.value, null);
  assert.equal(normalizeAcsData({}, tract).status, "unavailable");
});

test("loads neighborhood data without a Worker through the Census lookup", async () => {
  const { loadNeighborhoodSnapshot } = await loadModule();
  const result = await loadNeighborhoodSnapshot({
    coordinates: { latitude: 25.7617, longitude: -80.1918 },
    censusLookup: async () => geographyPayload,
    fetchImpl: async () => ({ ok: true, json: async () => acsPayload() })
  });
  assert.equal(result.status, "estimated");
  assert.equal(result.metrics.medianHouseholdIncome.value, 85000);
});

test("loads tract and ACS data through the configured restricted Worker", async () => {
  const { loadNeighborhoodSnapshot } = await loadModule();
  const calls = [];
  const result = await loadNeighborhoodSnapshot({
    coordinates: { latitude: 25.7617, longitude: -80.1918 },
    censusWorkerUrl: "https://example.workers.dev/census",
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (String(url).includes("workers.dev")) return { ok: true, json: async () => geographyPayload };
      return { ok: true, json: async () => acsPayload() };
    }
  });
  assert.equal(result.status, "estimated");
  assert.equal(result.metrics.medianHouseholdIncome.value, 85000);
  assert.equal(calls.length, 2);
});

test("does not substitute fake neighborhood data when the Worker is missing", async () => {
  const { loadNeighborhoodSnapshot } = await loadModule();
  const result = await loadNeighborhoodSnapshot({ coordinates: { latitude: 25.7, longitude: -80.2 } });
  assert.equal(result.status, "unavailable");
  assert.equal(result.metrics, null);
  assert.match(result.reason, /Census Worker URL/);
});
