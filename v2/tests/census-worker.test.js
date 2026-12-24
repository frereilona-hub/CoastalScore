import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workerSource = await readFile(new URL("../../census-worker.js", import.meta.url), "utf8");

test("Census Worker is a restricted relay, not an open proxy", () => {
  assert.match(workerSource, /target\\.protocol !== "https:"/);
  assert.match(workerSource, /target\\.hostname === GEOCODER_HOST/);
  assert.match(workerSource, /target\\.hostname === REPORTER_HOST/);
  assert.match(workerSource, /Only the approved Census geocoder and 2024 ACS neighborhood endpoints are allowed/);
  assert.match(workerSource, /Only one Census tract geography is allowed/);
});

test("Census Worker allowlists exact geocoder parameters and vintage", () => {
  assert.match(workerSource, /"address","benchmark","vintage","layers","format"/);
  assert.match(workerSource, /Public_AR_Current/);
  assert.match(workerSource, /Current_Current/);
  assert.match(workerSource, /Census Tracts/);
});

test("Census Worker restricts Census Reporter release, tables and geography", () => {
  assert.match(workerSource, /api\\.censusreporter\\.org/);
  assert.match(workerSource, /acs2024_5yr/);
  assert.match(workerSource, /allowedTables = \\["B01003","B19013","B25001","B25002","B25064","B15003"\\]/);
  assert.match(workerSource, /14000US\\\\d\\{11\\}/);
  assert.doesNotMatch(workerSource, /CENSUS_API_KEY/);
});

test("Census Worker rejects unsupported methods and foreign browser origins", () => {
  assert.match(workerSource, /request\\.method !== "GET"/);
  assert.match(workerSource, /origin !== allowedOrigin/);
});
