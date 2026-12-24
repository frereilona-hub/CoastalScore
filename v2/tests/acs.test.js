import test from "node:test";
import assert from "node:assert/strict";
import { buildAcsTractUrl, normalizeAcsTractResponse } from "../src/domain/acs.js";
import { buildCensusGeocoderUrl, normalizeCensusGeocoderResponse } from "../src/domain/census-geocoder.js";

test("Census geocoder requests tract geographies", () => {
  const url = new URL(buildCensusGeocoderUrl("100 Biscayne Blvd, Miami, FL"));
  assert.match(url.pathname, /geographies\\/onelineaddress$/);
  assert.equal(url.searchParams.get("layers"), "Census Tracts");
  assert.equal(url.searchParams.get("vintage"), "Current_Current");
});

test("Census geocoder extracts a valid 11-digit tract GEOID", () => {
  const result = normalizeCensusGeocoderResponse({ result: { addressMatches: [{
    matchedAddress: "100 BISCAYNE BLVD, MIAMI, FL",
    coordinates: { x: -80.19, y: 25.76 },
    geographies: { "Census Tracts": [{ GEOID: "12086000107", NAME: "Census Tract 1.07" }] }
  }] } }, "100 Biscayne Blvd, Miami, FL");
  assert.equal(result.status, "matched");
  assert.equal(result.censusTractGeoid, "12086000107");
  assert.equal(result.censusTractName, "Census Tract 1.07");
});

test("missing or malformed tract geography does not invent a GEOID", () => {
  const result = normalizeCensusGeocoderResponse({ result: { addressMatches: [{
    coordinates: { x: -80.19, y: 25.76 }, geographies: { "Census Tracts": [{ GEOID: "bad" }] }
  }] } }, "100 Biscayne Blvd, Miami, FL");
  assert.equal(result.status, "matched");
  assert.equal(result.censusTractGeoid, null);
});

test("neighborhood request uses the Census Reporter 2024 ACS 5-year release", () => {
  const url = new URL(buildAcsTractUrl("12086000107"));
  assert.equal(url.origin, "https://api.censusreporter.org");
  assert.equal(url.pathname, "/1.0/data/show/acs2024_5yr");
  assert.equal(url.searchParams.get("table_ids"), "B01003,B19013,B25001,B25002,B25064,B15003");
  assert.equal(url.searchParams.get("geo_ids"), "14000US12086000107");
  assert.throws(() => buildAcsTractUrl("12086001"), /11-digit/);
});

function samplePayload() {
  const geo = "14000US12086000107";
  const values = {
    B01003: ["B01003001", 5000, 200],
    B19013: ["B19013001", 75000, 9000],
    B25001: ["B25001001", 2100, 100],
    B25002: null,
    B25064: ["B25064001", 1800, 100],
    B15003: null
  };
  const makeTable = (entries) => ({
    estimate: Object.fromEntries(entries.map(([id, value]) => [id, value])),
    error: Object.fromEntries(entries.map(([id, , moe]) => [id, moe]))
  });
  const tables = {
    B01003: makeTable([["B01003001",5000,200]]),
    B19013: makeTable([["B19013001",75000,9000]]),
    B25001: makeTable([["B25001001",2100,100]]),
    B25002: makeTable([["B25002001",2000,90],["B25002003",100,30]]),
    B25064: makeTable([["B25064001",1800,100]]),
    B15003: makeTable([
      ["B15003001",4000,120],["B15003022",1000,60],["B15003023",500,40],
      ["B15003024",100,20],["B15003025",50,15]
    ])
  };
  return {
    release: { id: "acs2024_5yr", name: "ACS 2024 5-year", years: "2020-2024" },
    data: { [geo]: tables },
    geography: { [geo]: { name: "Census Tract 1.07, Miami-Dade County, Florida" } }
  };
}

test("Census Reporter response normalizes tract estimates, margins of error and derived rates", () => {
  const result = normalizeAcsTractResponse(samplePayload(), "12086000107", "2026-12-24T00:00:00.000Z");
  assert.equal(result.status, "available");
  assert.equal(result.year, 2024);
  assert.equal(result.metrics.population.estimate, 5000);
  assert.equal(result.metrics.population.marginOfError, 200);
  assert.equal(result.metrics.medianHouseholdIncome.estimate, 75000);
  assert.equal(result.metrics.vacancyRate.estimate, 5);
  assert.equal(result.metrics.medianGrossRent.estimate, 1800);
  assert.equal(result.metrics.bachelorsOrHigherRate.estimate, 41.25);
  assert.match(result.source, /Census Reporter/);
});

test("missing and suppressed estimates remain unavailable, not zero", () => {
  const payload = samplePayload();
  payload.data["14000US12086000107"].B01003.estimate.B01003001 = null;
  payload.data["14000US12086000107"].B25002.estimate.B25002001 = 0;
  payload.data["14000US12086000107"].B25002.estimate.B25002003 = 0;
  const result = normalizeAcsTractResponse(payload, "12086000107");
  assert.equal(result.metrics.population.estimate, null);
  assert.equal(result.metrics.vacancyRate.estimate, null);
});

test("Census Reporter response rejects missing or mismatched geography", () => {
  assert.equal(normalizeAcsTractResponse({}, "12086000107").status, "unavailable");
  assert.equal(normalizeAcsTractResponse(samplePayload(), "12086000108").status, "unavailable");
});
