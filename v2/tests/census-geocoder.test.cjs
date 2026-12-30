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

test("uses Photon when Nominatim has no match", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  let called = false;
  const result = await geocodeUsAddress({
    address: "1200 Brickell Ave, Miami, FL 33131",
    fetchImpl: async (url) => {
      called = true;
      const parsed = new URL(String(url));
      if (parsed.hostname === "nominatim.openstreetmap.org") return { ok: true, json: async () => [] };
      assert.equal(parsed.hostname, "photon.komoot.io");
      assert.equal(parsed.pathname, "/api/");
      return { ok: true, json: async () => ({
        features: [{
          geometry: { type: "Point", coordinates: [-80.1918, 25.7617] },
          properties: {
            countrycode: "us", housenumber: "1200", street: "Brickell Ave",
            city: "Miami", state: "Florida", postcode: "33131", country: "United States"
          }
        }]
      }) };
    }
  });
  assert.equal(called, true);
  assert.equal(result.status, "matched");
  assert.equal(result.source, "Photon / OpenStreetMap");
  assert.equal(result.coordinates.latitude, 25.7617);
  assert.equal(result.coordinates.longitude, -80.1918);
  assert.match(result.matchedAddress, /Miami/);
});

test("rejects map search results outside the United States", async () => {
  const { normalizePhotonResponse } = await loadAdapter();
  const result = normalizePhotonResponse({
    features: [{
      geometry: { coordinates: [2.35, 48.86] },
      properties: { countrycode: "fr", city: "Paris", country: "France" }
    }]
  }, "Paris");
  assert.equal(result.status, "no_match");
  assert.equal(result.coordinates, null);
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

test("prefers the property point, then an OpenStreetMap building, then the street", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  const base = {
    address: "111 NW 1st St, Miami, FL 33128",
    censusLookup: async (url) => {
      assert.equal(new URL(url).hostname, "geocoding.geo.census.gov");
      return { result: { addressMatches: [{ matchedAddress: "111 NW 1ST ST", coordinates: { x: -80.1963, y: 25.775 } }] } };
    }
  };
  const nominatim = (results) => async () => ({ ok: true, json: async () => results });
  const building = [{ lat: "25.77", lon: "-80.19", address: { house_number: "111" } }];

  const refined = await geocodeUsAddress({
    ...base, refineLocation: async (g) => ({ ...g, matchType: "county_property_point" }),
    fetchImpl: async () => { throw new Error("should not run"); }
  });
  assert.equal(refined.matchType, "county_property_point");
  const osm = await geocodeUsAddress({ ...base, refineLocation: async () => null, fetchImpl: nominatim(building) });
  assert.equal(osm.source, "OpenStreetMap");
  const street = await geocodeUsAddress({ ...base, refineLocation: async () => { throw new Error("county down"); }, fetchImpl: nominatim([]) });
  assert.equal(street.matchType, "address_range_interpolation");
});

test("reports unreachable services instead of an unknown address", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  const result = await geocodeUsAddress({
    address: "111 NW 1st St, Miami, FL 33128",
    censusLookup: async () => { throw new Error("blocked"); },
    fetchImpl: async () => { throw new Error("Failed to fetch"); }
  });
  assert.equal(result.status, "unavailable");
  assert.match(result.limitations[0], /could not be reached/);
});

test("does not place a street address on a city-level result", async () => {
  const { normalizePhotonResponse, normalizeOpenStreetMapResponse } = await loadAdapter();
  assert.equal(normalizePhotonResponse({ features: [{
    geometry: { coordinates: [-80.19, 25.76] }, properties: { countrycode: "us", city: "Miami" }
  }] }, "999 Nowhere St, Miami, FL").status, "no_match");
  assert.equal(normalizeOpenStreetMapResponse(
    [{ lat: "25.7", lon: "-80.1", address: { city: "Miami" } }], "999 Nowhere St, Miami, FL").status, "no_match");
});

test("without the Census, the county still places the address as typed", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  const asked = [];
  const result = await geocodeUsAddress({
    address: "4141 North Meridian Avenue, Miami Beach, FL 33140",
    censusLookup: async () => { throw new Error("blocked"); },
    refineLocation: async (place) => { asked.push(place.matchedAddress); return { ...place, matchType: "county_property_point" }; },
    fetchImpl: async () => ({ ok: true, json: async () => [{ lat: "25.81", lon: "-80.13", display_name: "4141, North Meridian Avenue", address: { house_number: "4141" } }] })
  });
  assert.equal(result.matchType, "county_property_point");
  assert.deepEqual(asked, ["4141 N MERIDIAN AVE, MIAMI BEACH, FL 33140"]);
});

test("tries the address as typed when the Census drops part of the street name", async () => {
  const { geocodeUsAddress } = await loadAdapter();
  const result = await geocodeUsAddress({
    address: "4141 N Meridian Ave, Miami Beach, FL 33140",
    censusLookup: async () => ({ result: { addressMatches: [{ matchedAddress: "4141 MERIDIAN AVE, MIAMI BEACH, FL, 33140", coordinates: { x: -80.133, y: 25.814 } }] } }),
    refineLocation: async (place) => place.matchedAddress.startsWith("4141 N MERIDIAN AVE") ? { ...place, matchType: "county_property_point" } : null,
    fetchImpl: async () => { throw new Error("should not run"); }
  });
  assert.equal(result.matchType, "county_property_point");
});
