import test from "node:test";
import assert from "node:assert/strict";
import { validateTarget } from "../../census-worker.js";

const censusVars = ["NAME","B01003_001E","B01003_001M","B19013_001E","B19013_001M","B25001_001E","B25001_001M","B25002_001E","B25002_001M","B25002_003E","B25002_003M","B25064_001E","B25064_001M"];

test("Worker allows only the configured Census geographies address request", () => {
  const url = new URL("https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress");
  url.searchParams.set("address", "100 Biscayne Blvd, Miami, FL");
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("layers", "Census Tracts");
  url.searchParams.set("format", "json");
  const checked = validateTarget(url.toString());
  assert.equal(checked.type, "geocoder");
});

test("Worker allows only the fixed 2024 ACS variables for one tract", () => {
  const url = new URL("https://api.census.gov/data/2024/acs/acs5");
  url.searchParams.set("get", censusVars.join(","));
  url.searchParams.set("for", "tract:000107");
  url.searchParams.set("in", "state:12 county:086");
  const checked = validateTarget(url.toString());
  assert.equal(checked.type, "ACS");
});

test("Worker rejects arbitrary hosts, wrong datasets and extra variables", () => {
  assert.throws(() => validateTarget("https://example.com/data?x=1"), /approved HTTPS Census endpoints/);
  const wrongYear = new URL("https://api.census.gov/data/2023/acs/acs5");
  wrongYear.searchParams.set("get", censusVars.join(","));
  wrongYear.searchParams.set("for", "tract:000107");
  wrongYear.searchParams.set("in", "state:12 county:086");
  assert.throws(() => validateTarget(wrongYear.toString()), /approved Census/);
  const extra = new URL("https://api.census.gov/data/2024/acs/acs5");
  extra.searchParams.set("get", [...censusVars, "B01001_001E"].join(","));
  extra.searchParams.set("for", "tract:000107");
  extra.searchParams.set("in", "state:12 county:086");
  assert.throws(() => validateTarget(extra.toString()), /Unsupported ACS variables/);
});

test("Worker rejects invalid tract geography and unexpected parameters", () => {
  const invalid = new URL("https://api.census.gov/data/2024/acs/acs5");
  invalid.searchParams.set("get", censusVars.join(","));
  invalid.searchParams.set("for", "tract:107");
  invalid.searchParams.set("in", "state:12 county:086");
  assert.throws(() => validateTarget(invalid.toString()), /Only one Census tract/);
});
