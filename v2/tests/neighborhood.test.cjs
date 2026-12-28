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

test("builds an ACS 2024 five-year tract profile query", async () => {
  const { buildAcsProfileUrl } = await loadModule();
  const url = new URL(buildAcsProfileUrl({ state: "12", county: "086", tract: "009801" }));
  assert.equal(url.hostname, "api.census.gov");
  assert.equal(url.pathname, "/data/2024/acs/acs5/profile");
  assert.match(url.searchParams.get("get"), /DP05_0001E/);
  assert.equal(url.searchParams.get("for"), "tract:009801");
  assert.equal(url.searchParams.get("in"), "state:12 county:086");
});

test("normalizes ACS estimates and margins of error without treating sentinel values as zero", async () => {
  const { normalizeAcsProfile } = await loadModule();
  const headers = ["NAME","DP05_0001E","DP05_0001M","DP05_0018E","DP05_0018M","DP03_0062E","DP03_0062M","DP04_0089E","DP04_0089M","DP04_0134E","DP04_0134M","DP04_0046PE","DP04_0046PM","DP04_0047PE","DP04_0047PM"];
  const values = ["Census Tract 98.01, Miami-Dade County, Florida","4200","300","39.2","2.1","85000","12000","450000","50000","2200","250","42.5","4.1","57.5","4.1"];
  const result = normalizeAcsProfile([headers, values], { state: "12", county: "086", tract: "009801" });
  assert.equal(result.status, "estimated");
  assert.equal(result.metrics.population.value, 4200);
  assert.equal(result.metrics.medianGrossRent.value, 2200);
  assert.equal(result.metrics.ownerOccupiedPct.marginOfError, 4.1);
  const missing = normalizeAcsProfile([headers, values.map((value, i) => i === 1 ? "-666666666" : value)], {});
  assert.equal(missing.metrics.population.value, null);
});

test("loads tract and ACS data through the configured restricted Worker", async () => {
  const { loadNeighborhoodSnapshot } = await loadModule();
  const calls = [];
  const headers = ["NAME","DP05_0001E","DP05_0001M","DP05_0018E","DP05_0018M","DP03_0062E","DP03_0062M","DP04_0089E","DP04_0089M","DP04_0134E","DP04_0134M","DP04_0046PE","DP04_0046PM","DP04_0047PE","DP04_0047PM"];
  const values = ["Census Tract 98.01, Miami-Dade County, Florida","4200","300","39.2","2.1","85000","12000","450000","50000","2200","250","42.5","4.1","57.5","4.1"];
  const result = await loadNeighborhoodSnapshot({
    coordinates: { latitude: 25.7617, longitude: -80.1918 },
    censusWorkerUrl: "https://example.workers.dev/census",
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (String(url).includes("workers.dev")) return { ok: true, json: async () => ({
        result: { geographies: { "Census Tracts": [{ STATE: "12", COUNTY: "086", TRACT: "009801", NAME: "Census Tract 98.01" }] } }
      }) };
      return { ok: true, json: async () => [headers, values] };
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
