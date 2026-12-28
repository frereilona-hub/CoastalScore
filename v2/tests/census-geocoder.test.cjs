const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadAdapter() {
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/census-geocoder.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

test("builds an official Census address lookup URL", async () => {
  const { buildCensusGeocoderUrl } = await loadAdapter();
  const url = new URL(buildCensusGeocoderUrl("1200 Brickell Ave, Miami, FL 33131"));
  assert.equal(url.hostname, "geocoding.geo.census.gov");
  assert.equal(url.searchParams.get("benchmark"), "Public_AR_Current");
  assert.equal(url.searchParams.get("format"), "json");
  assert.match(url.searchParams.get("address"), /Brickell Ave/);
  assert.throws(() => buildCensusGeocoderUrl(""), /complete U.S. street address/);
});

test("normalizes a Census match as an interpolated coordinate", async () => {
  const { normalizeCensusGeocoderResponse } = await loadAdapter();
  const result = normalizeCensusGeocoderResponse({
    result: {
      input: { benchmark: { benchmarkName: "Public_AR_Current" } },
      addressMatches: [{
        matchedAddress: "1200 BRICKELL AVE, MIAMI, FL, 33131",
        coordinates: { x: -80.1918, y: 25.7617 },
        tigerLine: { tigerLineId: "12345" }
      }]
    }
  }, "1200 Brickell Ave, Miami, FL 33131");
  assert.equal(result.status, "matched");
  assert.equal(result.coordinates.latitude, 25.7617);
  assert.equal(result.coordinates.longitude, -80.1918);
  assert.equal(result.matchType, "address_range_interpolation");
});

test("no match is distinct from unavailable and has no coordinates", async () => {
  const { normalizeCensusGeocoderResponse } = await loadAdapter();
  const result = normalizeCensusGeocoderResponse({ result: { addressMatches: [] } }, "unknown address");
  assert.equal(result.status, "no_match");
  assert.equal(result.coordinates, null);
});

test("uses a public pilot geocoder when the Census Worker is not configured", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  let called = false;
  const result = await geocodeUsAddress({
    address: "1200 Brickell Ave, Miami, FL",
    fetchImpl: async (url) => {
      called = true;
      const parsed = new URL(String(url));
      assert.equal(parsed.hostname, "nominatim.openstreetmap.org");
      return { ok: true, json: async () => [{
        lat: "25.7617", lon: "-80.1918",
        display_name: "1200 Brickell Ave, Miami, Florida, USA"
      }] };
    }
  });
  assert.equal(called, true);
  assert.equal(result.status, "matched");
  assert.equal(result.source, "OpenStreetMap Nominatim");
  assert.equal(result.coordinates.latitude, 25.7617);
  assert.equal(result.coordinates.longitude, -80.1918);
  assert.match(result.limitations.join(" "), /not suitable for high-volume commercial production/);

});

test("Census Worker remains the preferred geocoder when configured", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  let called = false;
  const result = await geocodeUsAddress({
    address: "1200 Brickell Ave, Miami, FL",
    proxyUrl: "https://example.workers.dev/census",
    fetchImpl: async (url) => {
      called = true;
      assert.match(String(url), /target=/);
      return { ok: true, json: async () => ({ result: { addressMatches: [] } }) };
    }
  });
  assert.equal(called, true);
  assert.equal(result.status, "no_match");
});
