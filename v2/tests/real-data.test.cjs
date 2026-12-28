const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "../src/domain", name), "utf8");
// Data URLs cannot resolve relative imports, so those are inlined too.
const dataUrl = (name) => "data:text/javascript;base64," + Buffer.from(
  read(name).replace(/"\.\/([\w-]+\.js)"/g, (_, imported) => JSON.stringify(dataUrl(imported)))
).toString("base64");
const load = (name) => import(dataUrl(name));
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

test("asks the second elevation server when the first is slow or fails", async () => {
  const { loadCoastalEvidence } = await load("climate-hazards.js");
  const answer = (value) => async () => ({ ok: true, json: async () => ({ value }) });
  const run = async (...replies) => {
    const hosts = [];
    const result = await loadCoastalEvidence({ latitude: 25.79, longitude: -80.13 }, { askNextAfterMs: 20, readWater: async () => false,
      fetchImpl: (url) => { hosts.push(new URL(url).hostname.split(".")[0]); return replies[hosts.length - 1](); } });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const feet = result.value?.elevationFt;
    return [typeof feet === "number" ? Number(feet.toFixed(2)) : feet, hosts.join()];
  };
  const never = () => new Promise(() => {}), fails = async () => { throw new Error("down"); };
  assert.deepEqual(await run(answer("4.8")), [4.8, "epqs"]);
  assert.deepEqual(await run(never, answer("2.6034")), [8.54, "epqs,elevation"]);
  assert.deepEqual(await run(fails, answer("0")), [0, "epqs,elevation"]);
  assert.deepEqual(await run(answer("-1000000"), answer("NoData"), answer("4.8")), [4.8, "epqs,elevation,epqs"]);
  assert.deepEqual(await run(fails, fails, fails), [undefined, "epqs,elevation,epqs"]);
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

test("reads the unit out of an address without mistaking other words", async () => {
  const { splitUnit } = await load("property-record.js");
  const cases = {
    "1000 Venetian Way Apt 1001, Miami, FL 33139": ["1000 Venetian Way, Miami, FL 33139", "1001"],
    "1200 Brickell Ave #100-A, Miami, FL": ["1200 Brickell Ave, Miami, FL", "100-A"],
    "1500 Bay Rd UNIT 1002S Miami Beach FL 33139": ["1500 Bay Rd Miami Beach FL 33139", "1002S"],
    "111 NW 1st St, Miami, FL 33128": ["111 NW 1st St, Miami, FL 33128", null],
    "10 Unity Blvd, Miami, FL": ["10 Unity Blvd, Miami, FL", null]
  };
  for (const [input, [address, unit]] of Object.entries(cases)) assert.deepEqual(splitUnit(input), { address, unit });
});

test("joins condo units, matches them and flags sales covering several units", async () => {
  const { loadPropertyRecord, findUnit } = await load("property-record.js");
  const unit = (FOLIO, TRUE_SITE_UNIT, extra) => ({ properties: { ...county, FOLIO, TRUE_SITE_UNIT, TRUE_SITE_ADDR_NO_UNIT: "1 BAY RD", DOR_DESC: "CONDOMINIUM - RESIDENTIAL", ASSESSED_VAL_CUR: 300000, ...extra } });
  const building = { FOLIO: "0232330790001", DOR_DESC: "REFERENCE FOLIO" };
  const result = await loadPropertyRecord(pin, async (url) => {
    const where = new URL(url).searchParams.get("where") || "";
    if (String(url).includes("Cadastral")) return json({ features: [{ properties: { ...state, PARCEL_ID: "0232330790001", DOR_UC: "000", JV: 0 } }] });
    if (where.startsWith("FOLIO=")) return json({ features: [{ properties: building }] });
    assert.equal(where, "FOLIO LIKE '023233079%'");
    return json({ features: [{ properties: building }, unit("0232330790130", "1001", { PRICE_1: 900000, DOS_1: "20240101" }), unit("a", "0201"), unit("b", "202"), unit("c", "7"), unit("d", "7")] });
  });
  assert.equal(result.status, "units");
  assert.deepEqual(result.units.map((u) => u.record.unit), ["7", "7", "202", "0201", "1001"].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  assert.equal(findUnit(result.units, "201").record.lastSale.severalUnits, true);
  assert.equal(findUnit(result.units, "1001").record.marketValue, null);
  assert.equal(findUnit(result.units, "1001").record.assessedValue, 300000);
  assert.equal(findUnit(result.units, "1001").record.type, "Condo");
  assert.equal(findUnit(result.units, "7"), null, "two units share this number");
  assert.equal(findUnit(result.units, "999"), null);
});

test("lists units stacked under one pin outside Miami-Dade", async () => {
  const { loadPropertyRecord, findUnit } = await load("property-record.js");
  const row = (PARCEL_ID, PHY_ADDR1, PHY_ADDR2, DOR_UC = "004") => ({ properties: { ...state, CO_NO: 16, PARCEL_ID, DOR_UC, PHY_ADDR1, PHY_ADDR2, SALE_PRC1: 0 } });
  const result = await loadPropertyRecord(pin, async () => json({ features: [
    row(" ", " ", " ", " "), row("A1", "3801 S OCEAN DR", "#7A"), row("A2", "345 BAYSHORE BLVD 301", " "), row("A3", "4001 GULF SHORE BLVD N", " "),
    row("B1", "3801 S OCEAN DR", "#9"), row("B2", "3901 S OCEAN DR", "#9")] }));
  assert.equal(findUnit(result.units, "7a").record.parcelId, "A1");
  assert.equal(findUnit(result.units, "301").record.parcelId, "A2");
  assert.equal(result.units.find((u) => u.record.parcelId === "A3").label, "№ A3");
  assert.equal(findUnit(result.units, "9"), null, "two towers share this number");
  assert.equal(findUnit(result.units, "9", "3901 S Ocean Dr").record.parcelId, "B2");
  const common = await loadPropertyRecord(pin, async () => json({ features: [{ properties: { ...state, CO_NO: 16, DOR_UC: "009", JV: 100 } }] }));
  assert.equal(common.status, "ambiguous");
});

test("retries once, then says the unit list failed instead of guessing", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const common = { features: [{ properties: { ...state, CO_NO: 39, PARCEL_ID: "1829245VW000000C00000A", DOR_UC: "009", JV: 100 } }] };
  const unit = { features: [{ properties: { ...state, CO_NO: 39, PARCEL_ID: "1829245VW000000003010A", DOR_UC: "004", PHY_ADDR1: "345 BAYSHORE BLVD 301" } }] };
  const run = (failures) => loadPropertyRecord(pin, async (url) => {
    if (!new URL(url).searchParams.get("where")) return json(common);
    return failures-- > 0 ? json({ error: { code: 504 } }) : json(unit);
  });
  assert.equal((await run(1)).units[0].label, "301");
  assert.equal((await run(9)).status, "unavailable");
});

test("uses the second map only for the same building when the first one is down", async () => {
  const { geocodeUsAddress } = await load("census-geocoder.js");
  const census = { result: { addressMatches: [{ matchedAddress: "3801 S OCEAN DR", coordinates: { x: -80.1190, y: 25.9891 } }] } };
  const locate = (housenumber, longitude) => geocodeUsAddress({
    address: "3801 S Ocean Dr, Hollywood, FL", censusLookup: async () => census,
    fetchImpl: async (url) => String(url).includes("nominatim") ? { ok: false, status: 503 } : json({ features: [{
      geometry: { coordinates: [longitude, 25.9891] },
      properties: { housenumber, street: "South Ocean Drive", city: "Hollywood", state: "Florida", countrycode: "US" } }] })
  });
  assert.equal((await locate("3801", -80.118)).coordinates.longitude, -80.118);
  assert.equal((await locate("3901", -80.118)).coordinates.longitude, -80.119);
  assert.equal((await locate("3801", -80.3)).coordinates.longitude, -80.119);
});

test("puts the pin on the parcel that carries the address", async () => {
  const { findParcelPin, pointInside } = await load("parcel-pin.js");
  // A U shape whose centre is outside: the point must fall in one of the arms.
  const shape = { type: "Polygon", coordinates: [[[0, 0], [9, 0], [9, 9], [6, 9], [6, 1], [2, 1], [2, 9], [0, 9], [0, 0]]] };
  assert.deepEqual(pointInside(shape), { latitude: 4.5, longitude: 7.5 });
  assert.equal(pointInside(null), null);
  const geocode = { status: "matched", matchedAddress: "345 BAYSHORE BLVD, TAMPA, FL, 33606", coordinates: { latitude: 27.9, longitude: -82.4 } };
  const row = (PARCEL_ID, PHY_ADDR1, DOR_UC) => ({ properties: { CO_NO: 39, PARCEL_ID, PHY_ADDR1, DOR_UC } });
  const run = (rows) => findParcelPin(geocode, async (url) => {
    const where = new URL(url).searchParams.get("where");
    if (where) assert.match(where, /PARCEL_ID='U'/);
    return json({ features: where ? [{ geometry: shape }] : rows });
  });
  const found = await run([row("X", "3450 BAYSHORE BLVD", "001"), row("C", "345 BAYSHORE BLVD", "009"), row("U", "345 BAYSHORE BLVD 301", "004")]);
  assert.equal(found.matchType, "state_parcel_point");
  assert.equal(await run([row("X", "3450 BAYSHORE BLVD", "001"), row("Y", "345 S HYDE PARK AVE", "001")]), null);
});
