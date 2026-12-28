const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "../src/domain", name), "utf8");
const dataUrl = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const load = (name) => import(dataUrl(read(name).replace('"./quality.js"', JSON.stringify(dataUrl(read("quality.js"))))));
const pin = { latitude: 25.75, longitude: -80.26 };
const json = (body) => ({ ok: true, json: async () => body });
const state = { CO_NO: 23, PARCEL_ID: "0341170130020", DOR_UC: "001", JV: 500000, ASMNT_YR: 2026, ACT_YR_BLT: 1950, TOT_LVG_AR: 1500, LND_SQFOOT: 7000, SALE_PRC1: 100, SALE_YR1: 2020, SALE_MO1: 5 };
const county = { BEDROOM_COUNT: 3, BATHROOM_COUNT: 2, HALF_BATHROOM_COUNT: 1, BUILDING_HEATED_AREA: 1450, YEAR_BUILT: 1951, DOS_1: "20220223", PRICE_1: 450000 };

test("combines state and county property records without requesting owners", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const urls = [];
  const record = await loadPropertyRecord(pin, async (url) => {
    urls.push(String(url));
    return json({ features: [{ properties: String(url).includes("Cadastral") ? state : county }] });
  });
  assert.equal(record.marketValue, 500000);
  assert.equal(record.beds, 3);
  assert.equal(record.baths, 2.5);
  assert.deepEqual(record.lastSale, { price: 450000, date: "2022-02" });
  assert.ok(record.outline);
  for (const url of urls) assert.doesNotMatch(url, /OWN|MAIL/i);
});

test("keeps unknown values unknown and ignores token sales", async () => {
  const { normalizePropertyRecord } = await load("property-record.js");
  const record = normalizePropertyRecord({ ...state, JV: 0 }, null);
  assert.equal(record.marketValue, null);
  assert.equal(record.beds, null);
  assert.equal(record.baths, null);
  assert.equal(record.lastSale, null);
});

test("does not pick one unit when several share the pin", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const record = await loadPropertyRecord(pin, async () => json({ features: [{ properties: state }, { properties: state }] }));
  assert.equal(record.status, "ambiguous");
  assert.equal(record.marketValue, undefined);
  assert.equal((await loadPropertyRecord(pin, async () => json({ features: [] }))).status, "not_found");
  assert.equal((await loadPropertyRecord(pin, async () => { throw new Error("down"); })).status, "unavailable");
});

test("reads FEMA frequencies and never turns a missing figure into zero", async () => {
  const { loadHazardIndex } = await load("climate-hazards.js");
  const { buildClimateDashboard } = await load("climate-dashboard.js");
  const lookup = (attributes) => loadHazardIndex(pin, async () => json({ features: [{ attributes }] }));
  const record = await lookup({ NRI_VER: "December 2025", HRCN_AFREQ: 0.28, HRCN_ALRB: 0.00078, HWAV_AFREQ: null, HWAV_ALRB: null, CFLD_AFREQ: 0.1, CFLD_ALRB: 0.0001 });
  const dashboard = buildClimateDashboard([record]);
  assert.match(dashboard.wind.detail.join(""), /0\.28.*\$78/);
  assert.equal(dashboard.heat.status, "unavailable");
  assert.equal(Math.round(dashboard.annualLossPer100k), 88);
  const partial = buildClimateDashboard([await lookup({ CFLD_AFREQ: 0.1, CFLD_ALRB: 0.0001 })]);
  assert.equal(partial.annualLossPer100k, null);
  assert.equal((await loadHazardIndex(pin, async () => json({ features: [] }))).status, "unavailable");
});

test("treats a blank NOAA map as dry only when the elevation agrees", async () => {
  const { interpretSeaLevel, loadCoastalEvidence } = await load("climate-hazards.js");
  const at = (...water) => [2, 4, 6].map((feet, i) => ({ feet, water: water[i] }));
  assert.deepEqual(interpretSeaLevel(3, at(false, true, true)), { result: "water", feet: 4 });
  assert.equal(interpretSeaLevel(15, at(false, false, false)).result, "dry");
  assert.equal(interpretSeaLevel(0.2, at(false, false, false)).result, "inconclusive");
  assert.equal(interpretSeaLevel(15, at(false, null, false)).result, "inconclusive");
  assert.equal(interpretSeaLevel(null, at(false, false, false)).result, "inconclusive");
  const down = await loadCoastalEvidence(pin, { fetchImpl: async () => { throw new Error("down"); }, readWater: async () => null });
  assert.equal(down.status, "unavailable");
});

test("reads NOAA map tiles: blue is water, green and errors are no answer", async () => {
  const { readDepthColor, tilePosition } = await load("climate-hazards.js");
  assert.equal(readDepthColor([48, 149, 226, 255]), true);
  assert.equal(readDepthColor([0, 0, 0, 0]), false);
  assert.equal(readDepthColor([60, 160, 80, 255]), null);
  const tile = tilePosition({ latitude: 25.7921, longitude: -80.1342 });
  assert.equal(tile.column, 18180);
  assert.ok(tile.px >= 0 && tile.px < 256 && tile.py >= 0 && tile.py < 256);
});
