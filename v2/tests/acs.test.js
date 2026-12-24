import test from "node:test";
import assert from "node:assert/strict";
import { buildAcsTractUrl, normalizeAcsTractResponse } from "../src/domain/acs.js";
import { buildCensusGeocoderUrl, normalizeCensusGeocoderResponse } from "../src/domain/census-geocoder.js";

test("Census geocoder requests tract geographies", () => {
  const url = new URL(buildCensusGeocoderUrl("100 Biscayne Blvd, Miami, FL"));
  assert.match(url.pathname, /geographies\/onelineaddress$/);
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

test("ACS URL uses the state, county and tract components of a validated GEOID", () => {
  const url = new URL(buildAcsTractUrl("12086000107"));
  assert.equal(url.origin, "https://api.census.gov");
  assert.equal(url.searchParams.get("for"), "tract:000107");
  assert.equal(url.searchParams.get("in"), "state:12 county:086");
  assert.throws(() => buildAcsTractUrl("12086001"), /11-digit/);
});

test("ACS response normalizes tract estimates and computes vacancy rate", () => {
  const headers = ["NAME","B01003_001E","B01003_001M","B19013_001E","B19013_001M","B25001_001E","B25001_001M","B25002_001E","B25002_001M","B25002_003E","B25002_003M","B25064_001E","B25064_001M","state","county","tract"];
  const row = ["Census Tract 1.07, Miami-Dade County, Florida","5000","200","75000","9000","2100","100","2000","90","100","30","1800","100","12","086","000107"];
  const result = normalizeAcsTractResponse([headers,row], "12086000107", "2026-12-24T00:00:00.000Z");
  assert.equal(result.status, "available");
  assert.equal(result.metrics.population.estimate, 5000);
  assert.equal(result.metrics.medianHouseholdIncome.estimate, 75000);
  assert.equal(result.metrics.vacancyRate.estimate, 5);
  assert.equal(result.metrics.medianGrossRent.estimate, 1800);
});

test("ACS sentinel and missing values stay unavailable rather than becoming zero", () => {
  const headers = ["NAME","B01003_001E","B01003_001M","B19013_001E","B19013_001M","B25001_001E","B25001_001M","B25002_001E","B25002_001M","B25002_003E","B25002_003M","B25064_001E","B25064_001M","state","county","tract"];
  const row = ["Census Tract","-666666666","-666666666","-","-","0","0","0","0","0","0","-","-","12","086","000107"];
  const result = normalizeAcsTractResponse([headers,row], "12086000107");
  assert.equal(result.metrics.population.estimate, null);
  assert.equal(result.metrics.medianHouseholdIncome.estimate, null);
  assert.equal(result.metrics.housingUnits.estimate, 0);
  assert.equal(result.metrics.medianGrossRent.estimate, null);
  assert.equal(result.metrics.vacancyRate.estimate, null);
});

test("ACS rejects malformed or mismatched geography responses", () => {
  assert.equal(normalizeAcsTractResponse({}, "12086000107").status, "unavailable");
  const result = normalizeAcsTractResponse([["NAME","state","county","tract"],["Some tract","12","086","000108"]], "12086000107");
  assert.equal(result.status, "unavailable");
});

test("ACS derives the share of adults with a bachelor's degree or higher", () => {
  const headers = ["NAME","B01003_001E","B01003_001M","B19013_001E","B19013_001M","B25001_001E","B25001_001M","B25002_001E","B25002_001M","B25002_003E","B25002_003M","B25064_001E","B25064_001M","B15003_001E","B15003_001M","B15003_022E","B15003_022M","B15003_023E","B15003_023M","B15003_024E","B15003_024M","B15003_025E","B15003_025M","state","county","tract"];
  const row = ["Census Tract","5000","200","75000","9000","2100","100","2000","90","100","30","1800","100","4000","120","1000","60","500","40","100","20","50","15","12","086","000107"];
  const result = normalizeAcsTractResponse([headers,row], "12086000107");
  assert.equal(result.metrics.bachelorsOrHigherRate.estimate, 41.25);
  assert.ok(result.metrics.bachelorsOrHigherRate.marginOfError > 0);
});
