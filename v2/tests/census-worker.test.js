import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workerSource = await readFile(new URL("../../census-worker.js", import.meta.url), "utf8");

test("Census Worker is a restricted relay, not an open proxy", () => {
  assert.match(workerSource, /target\.protocol !== "https:"/);
  assert.match(workerSource, /target\.hostname === GEOCODER_HOST/);
  assert.match(workerSource, /target\.hostname === ACS_HOST/);
  assert.match(workerSource, /Only the approved Census geocoder and 2024 ACS tract endpoints are allowed/);
  assert.match(workerSource, /Only one Census tract query is allowed/);
});

test("Census Worker allowlists exact geocoder parameters and vintage", () => {
  assert.match(workerSource, /"address","benchmark","vintage","layers","format"/);
  assert.match(workerSource, /Public_AR_Current/);
  assert.match(workerSource, /Current_Current/);
  assert.match(workerSource, /Census Tracts/);
});

test("Census Worker restricts ACS dataset and variables", () => {
  assert.match(workerSource, /\/data\/2024\/acs\/acs5/);
  assert.match(workerSource, /const ACS_VARIABLES = new Set/);
  assert.match(workerSource, /Unsupported ACS variables/);
  assert.match(workerSource, /CENSUS_API_KEY/);
});

test("Census Worker rejects unsupported methods and foreign browser origins", () => {
  assert.match(workerSource, /request\.method !== "GET"/);
  assert.match(workerSource, /origin !== allowedOrigin/);
});
