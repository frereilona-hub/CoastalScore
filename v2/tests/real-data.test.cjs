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
  const unit = (FOLIO, TRUE_SITE_UNIT, extra) => ({ properties: { ...county, FOLIO, TRUE_SITE_UNIT, TRUE_SITE_ADDR: "1 BAY RD", DOR_DESC: "CONDOMINIUM - RESIDENTIAL", ASSESSED_VAL_CUR: 300000, ...extra } });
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

test("lists a building's units when the county does not answer for its reference number", async () => {
  const { loadPropertyRecord, normalizePropertyRecord } = await load("property-record.js");
  const reference = { ...state, PARCEL_ID: "0232330790001", DOR_UC: "", JV: 0, SALE_PRC1: 0 };
  const result = await loadPropertyRecord(pin, async (url) => {
    const where = new URL(url).searchParams.get("where") || "";
    if (String(url).includes("Cadastral")) return json({ features: [{ properties: reference }] });
    if (where.startsWith("FOLIO=")) return json({ features: [] });
    return json({ features: [{ properties: { ...county, FOLIO: "0232330790130", TRUE_SITE_UNIT: "1001", DOR_DESC: "CONDOMINIUM - RESIDENTIAL" } }] });
  });
  assert.equal(result.status, "units");
  assert.equal(result.units[0].record.unit, "1001");
  assert.equal(normalizePropertyRecord(reference, null).type, "Other");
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

test("adds Broward bedrooms, half baths and sales, without owners", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const home = { ...state, CO_NO: 16, PARCEL_ID: "504211510016", SALE_PRC1: 0 };
  const urls = [];
  const run = (row) => loadPropertyRecord(pin, async (url) => {
    urls.push(String(url));
    if (String(url).includes("Cadastral")) return json({ features: [{ properties: home }] });
    return row ? json({ features: [{ properties: row }] }) : json({ error: { code: 500 } });
  });
  const april = Date.UTC(2022, 3, 21);
  const record = await run({ BEDS: 3, BATHS: 2.1, STAMP_AMOUNT_1: 0.7, SALE_DATE_1: Date.UTC(2024, 1, 1), STAMP_AMOUNT_2: 8470, SALE_DATE_2: april, SALE_VER2: "Q", SALE2_QUAL_CODE: "01" });
  assert.deepEqual([record.beds, record.baths, record.marketValue, record.livingArea], [3, 2.5, 500000, 1500]);
  assert.deepEqual(record.lastSale, { price: 1210000, date: "2022-04" });
  assert.match(record.source, /Broward/);
  assert.equal((await run({ BEDS: 0, BATHS: null, STAMP_AMOUNT_1: 700, SALE_DATE_1: april, SALE_VER1: "D" })).lastSale.unusual, true);
  assert.equal((await run({ BEDS: 0, BATHS: 2, STAMP_AMOUNT_1: 7000, SALE_DATE_1: april, SALE_VER1: "E", SALE1_QUAL_CODE: "05" })).lastSale.severalUnits, true);
  assert.equal((await run({ BEDS: 0, BATHS: 2 })).beds, null);
  const without = await run(null);
  assert.deepEqual([without.status, without.beds, without.source], ["found", null, "Florida Department of Revenue"]);
  for (const url of urls) assert.doesNotMatch(url, /NAME_LINE|ADDRESS_LINE|OWN|MAIL/i);
});

test("matches Broward condo units by parcel number", async () => {
  const { loadPropertyRecord, findUnit } = await load("property-record.js");
  const unit = (PARCEL_ID, PHY_ADDR2) => ({ properties: { ...state, CO_NO: 16, PARCEL_ID, DOR_UC: "004", PHY_ADDR1: "4280 GALT OCEAN DR", PHY_ADDR2 } });
  const stack = [unit("494319AM2630", "#22J"), unit("494319AM0820", "#7M")];
  const run = (rows, works = true) => loadPropertyRecord(pin, async (url) => {
    if (String(url).includes("QAlert")) return works ? json({ features: [{ properties: { FOLIO: "494319AM2630", BEDS: 2, BATHS: 2 } }] }) : json({ error: {} });
    return json({ features: new URL(url).searchParams.get("where") ? stack : rows });
  });
  for (const result of [await run(stack), await run([stack[0]])]) {
    assert.equal(findUnit(result.units, "22J").record.beds, 2);
    assert.equal(findUnit(result.units, "7M").record.beds, null);
  }
  assert.equal((await run(stack, false)).units.length, 2);
});

test("finds a Miami-Dade lot through the county map, and never searches a number in the whole county first", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const square = (x) => ({ type: "Polygon", coordinates: [[[x, 25.75], [x + 0.001, 25.75], [x + 0.001, 25.751], [x, 25.751], [x, 25.75]]] });
  const run = async (lots) => {
    const asked = [];
    const record = await loadPropertyRecord({ latitude: 25.7505, longitude: -80.2295 }, async (url) => {
      const text = String(url), { searchParams } = new URL(text), name = text.includes("PaParcelView") ? "lots" : text.includes("PaGISView") ? "county" : "state";
      asked.push(name + (searchParams.get("geometry") ? " map" : ""));
      if (name === "lots") return json(lots ? { features: [{ properties: { FOLIO: "0141150072130" } }] } : { error: {} });
      if (name === "county") return json({ features: [{ properties: { FOLIO: "0141150072130", BEDROOM_COUNT: 3, BATHROOM_COUNT: 2 } }] });
      return json({ features: [square(-80.23), square(-80.22)].map((geometry) => ({ geometry, properties: { ...state, CO_NO: 23, PARCEL_ID: "0141150072130" } })).slice(0, lots ? 2 : 1) });
    });
    return [record, asked.join()];
  };
  const [record, asked] = await run(true);
  assert.deepEqual([record.status, record.beds, record.outline.features[0].geometry.coordinates.length, asked], ["found", 3, 2, "lots map,state,county map"]);
  const [other, otherAsked] = await run(false);
  assert.deepEqual([other.status, other.beds], ["found", 3]);
  assert.match(otherAsked, /^lots map,lots map,state map/);
});

test("finds a Broward parcel through the county map first, else through the state map", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const place = { latitude: 26.18, longitude: -80.0968 };
  const row = (PARCEL_ID, more) => ({ properties: { ...state, CO_NO: 16, PARCEL_ID, ...more } });
  const run = async (folio, rows) => {
    const asked = [];
    const result = await loadPropertyRecord(place, async (url) => {
      const parameters = new URL(url).searchParams, county = String(url).includes("BCPA");
      asked.push((county ? "county" : "state") + (parameters.get("geometry") ? " map" : ""));
      if (county) return json(folio ? { features: [{ properties: { FOLIO: folio, BEDS: 2, BATHS: 1 } }] } : { error: {} });
      return json({ features: rows });
    });
    return [result, asked.join()];
  };
  const [home, homeAsked] = await run("504211510016", [row("504211510016")]);
  assert.deepEqual([home.beds, home.marketValue, homeAsked], [2, 500000, "county map,county,state"]);
  const villas = [row("494319AM0010", { DOR_UC: "004", PHY_ADDR1: "10 PALM DR" }), row("494319AM0020", { DOR_UC: "004", PHY_ADDR1: "12 PALM DR" })];
  const [condo, condoAsked] = await run("494319AM0000", villas);
  assert.deepEqual([condo.units.map((unit) => unit.label), condoAsked], [["10 PALM DR", "12 PALM DR"], "county map,state,county"]);
  const [fallback, fallbackAsked] = await run(null, [row("504211510016")]);
  assert.equal(fallback.status, "found");
  assert.match(fallbackAsked, /^county map,county map,state map/);
});

test("puts the pin on the Broward parcel with exactly this address", async () => {
  const { refineBrowardLocation } = await load("broward-address.js");
  const square = { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] };
  const row = (FOLIO, SITUS_STREET_DIRECTION, SITUS_STREET_NAME, SITUS_STREET_TYPE) => ({ properties: { FOLIO, SITUS_STREET_NUMBER: "2100", SITUS_STREET_DIRECTION, SITUS_STREET_NAME, SITUS_STREET_TYPE } });
  const run = (first, second = [], latitude = 26.21) => refineBrowardLocation({ status: "matched", matchedAddress: "2100 NE 68TH ST, FORT LAUDERDALE, FL, 33308", coordinates: { latitude, longitude: -80.117 } }, async (url) => {
    if (/FOLIO=/.test(decodeURIComponent(url))) { assert.match(decodeURIComponent(url), /494212131820/); return json({ features: [{ geometry: square }] }); }
    return json({ features: String(url).includes("QAlert") ? second : first });
  });
  const right = row("494212131820", "NE", "68", "ST"), wrong = row("494212139999", "NE", "68", "CT");
  assert.deepEqual((await run([wrong, right])).coordinates, { latitude: 1, longitude: 1 });
  assert.equal((await run([wrong], [right])).matchType, "county_property_point");
  assert.equal(await run([wrong], [wrong]), null);
  assert.equal(await run([right], [], 27.9), null);
});

const buildingPage = (rows) => "<td>Owner Name :</td><td>SECRET PERSON</td>" + rows.map(([label, value]) => `<tr> <td width="50%" class="label">${label}</td> <td class="value">${value}</td> </tr>`).join("\n");

test("reads only the room counts of a Palm Beach building page", async () => {
  const { readRooms, palmBeachSale } = await load("palm-beach.js");
  assert.deepEqual(readRooms(buildingPage([["Bldg Type", "SFR"], ["Bed Rooms", "4"], ["Full Baths", "3"], ["Half Baths", "1"]])), { beds: 4, baths: 3.5 });
  assert.deepEqual(readRooms(buildingPage([["No of Bedroom(s)", "3"], ["No of Bath(s)", "2"], ["No of Half Bath(s)", ""]])), { beds: 3, baths: 2 });
  assert.deepEqual(readRooms(buildingPage([["Bldg Type", "SFR"], ["Bed Rooms", "0"], ["Full Baths", ""], ["Half Baths", "1"]])), { beds: null, baths: null });
  assert.equal(readRooms(buildingPage([])), null);
  assert.deepEqual(palmBeachSale({ PRICE: 450000, INSTRUMENT: "WD", SALE_DATE: Date.UTC(2022, 3, 21) }), { price: 450000, date: "2022-04" });
  assert.equal(palmBeachSale({ PRICE: 450000, INSTRUMENT: "QC" }), null);
  assert.equal(palmBeachSale({ PRICE: 10, INSTRUMENT: "WD" }), null);
});

test("fills a Palm Beach home, guest house included, and keeps no owner name", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const place = { latitude: 26.43, longitude: -80.19 }, PARCEL_NUMBER = "00424620130000180";
  const home = { ...state, CO_NO: 60, PARCEL_ID: PARCEL_NUMBER, SALE_PRC1: 0 };
  const run = (pages) => loadPropertyRecord(place, async (url) => {
    const address = new URL(url);
    assert.doesNotMatch(address.search, /OWNER|PADDR/i);
    if (address.hostname === "pbcpao.gov") {
      const page = pages[Number(address.searchParams.get("buildingNumber")) - 1];
      return { ok: Boolean(pages.length), text: async () => buildingPage(page || []) };
    }
    if (address.pathname.includes("Cadastral")) return json({ features: [{ properties: home }] });
    return json({ features: [{ properties: { PARCEL_NUMBER, CONDO: "NO", PRICE: 765958, INSTRUMENT: "WD", SALE_DATE: Date.UTC(2000, 9, 31) } }] });
  });
  const main = [["Bldg Type", "SFR"], ["Bed Rooms", "4"], ["Full Baths", "3"], ["Half Baths", "1"]];
  const guest = [["Bldg Type", "GUEST"], ["Bed Rooms", "1"], ["Full Baths", "1"]];
  const one = await run([main]);
  assert.deepEqual([one.beds, one.baths, one.marketValue, one.lastSale.price], [4, 3.5, 500000, 765958]);
  assert.doesNotMatch(JSON.stringify(one), /SECRET/);
  const two = await run([main, guest]);
  assert.deepEqual([two.beds, two.baths], [5, 4.5]);
  const down = await run([]);
  assert.deepEqual([down.status, down.beds], ["found", null]);
});

test("lists Palm Beach units once each and reads rooms for the chosen one", async () => {
  const { loadPropertyRecord, findUnit } = await load("property-record.js");
  const { addPalmBeachRooms } = await load("palm-beach.js");
  const id = (unit) => "5643422237000" + unit;
  const unit = (number) => ({ properties: { ...state, CO_NO: 60, PARCEL_ID: id(number), DOR_UC: "004", PHY_ADDR1: "3800 N OCEAN DR UNIT " + number, SALE_PRC1: 0 } });
  const sold = (number, PRICE) => ({ properties: { PARCEL_NUMBER: id(number), CONDO: "YES", PRICE, INSTRUMENT: "WD", SALE_DATE: Date.UTC(2020, 11, 10) } });
  const pages = [];
  const fetchImpl = async (url) => {
    if (String(url).includes("pbcpao")) { pages.push(url); return { ok: true, text: async () => buildingPage([["No of Bedroom(s)", "3"], ["No of Bath(s)", "3"], ["No of Half Bath(s)", "1"]]) }; }
    return json({ features: String(url).includes("Cadastral") ? [unit("0453"), unit("0453"), unit("0550"), unit("0551")] : [sold("0453", 1975000), sold("0550", 2000000), sold("0551", 2000000)] });
  };
  const result = await loadPropertyRecord({ latitude: 26.79, longitude: -80.033 }, fetchImpl);
  assert.equal(result.units.length, 3);
  const { record } = findUnit(result.units, "453");
  assert.deepEqual(record.lastSale, { price: 1975000, date: "2020-12", severalUnits: false });
  assert.equal(findUnit(result.units, "550").record.lastSale.severalUnits, true);
  assert.equal(pages.length, 0, "no page is read before a unit is chosen");
  assert.equal(await addPalmBeachRooms(record, fetchImpl), true);
  assert.deepEqual([record.beds, record.baths, pages.length], [3, 3.5, 1]);
});

test("links to the county page of a parcel only where one is known", async () => {
  const { officialRecordUrl } = await load("property-record.js");
  assert.match(officialRecordUrl({ countyNumber: 60, parcelId: "00424620130000180" }), /pbcpao\.gov.*=00424620130000180$/);
  assert.match(officialRecordUrl({ countyNumber: 16, parcelId: "504211510016" }), /bcpa\.net.*=504211510016$/);
  assert.match(officialRecordUrl({ countyNumber: 23, parcelId: "0141150072130" }), /miamidadepa\.gov.*=0141150072130$/);
  assert.equal(officialRecordUrl({ countyNumber: 39, parcelId: "1829245VW000000003010A" }), null);
  assert.equal(officialRecordUrl({ countyNumber: 60, parcelId: "'><x" }), null);
});

test("gives the official address of the lot under a point", async () => {
  const { contains, loadParcels, describeParcels } = await load("parcel-map.js");
  const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
  const ringed = { type: "Polygon", coordinates: [square(0, 0, 10), square(4, 4, 2)] };
  assert.equal(contains(ringed, { latitude: 1, longitude: 1 }), true);
  assert.equal(contains(ringed, { latitude: 5, longitude: 5 }), false, "inside the hole");
  assert.equal(contains(null, { latitude: 1, longitude: 1 }), false);
  const row = (PHY_ADDR1, more) => ({ CO_NO: 23, PARCEL_ID: "0141150062910", DOR_UC: "001", PHY_ADDR1, PHY_ADDR2: " ", PHY_CITY: "Miami", PHY_ZIPCD: 33145, ...more });
  const describe = async (...rows) => (await describeParcels(rows.map((item) => ({ id: item.PARCEL_ID, county: null, row: item })))).addresses;
  assert.deepEqual(await describe(row("2531 SW 24 ST")), ["2531 SW 24 ST, Miami, FL 33145"]);
  assert.deepEqual(await describe(row(" ")), []);
  assert.deepEqual(await describe(row("0 SW 24 ST")), []);
  assert.deepEqual(await describe(row("345 BAYSHORE BLVD 301", { DOR_UC: "004" }), row("345 BAYSHORE BLVD 302", { DOR_UC: "004" })), ["345 BAYSHORE BLVD, Miami, FL 33145"]);
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(decodeURIComponent(url).replace(/\+/g, " "));
    return json({ features: String(url).includes("Cadastral") ? [{ properties: row("4280 GALT OCEAN DR", { DOR_UC: "004", PHY_ADDR2: "#22J", PHY_CITY: "FORT LAUDERDALE", PHY_ZIPCD: 33308 }) }] : [{ geometry: ringed, properties: { FOLIO: "494319AM0000" } }] });
  };
  const parcels = await loadParcels({ south: 26.18, north: 26.182, west: -80.098, east: -80.096 }, fetchImpl);
  const tower = await describeParcels(parcels, fetchImpl);
  assert.deepEqual([tower.addresses, tower.condo, tower.countyNumber], [["4280 GALT OCEAN DR, FORT LAUDERDALE, FL 33308"], true, 16]);
  assert.match(urls.at(-1), /CO_NO=16 AND PARCEL_ID LIKE '494319AM%'/);
  const miami = async (address) => {
    const asked = [];
    const answer = async (url) => {
      asked.push(String(url));
      return json({ features: String(url).includes("Cadastral") ? [{ properties: row("1340 LINCOLN RD") }] : [{ geometry: ringed, properties: { FOLIO: "0141150071580", TRUE_SITE_ADDR: address, TRUE_SITE_CITY: "Miami", TRUE_SITE_ZIP_CODE: "33145-1234" } }] });
    };
    const found = await describeParcels(await loadParcels({ south: 25.745, north: 25.747, west: -80.237, east: -80.235 }, answer), answer);
    urls.push(...asked);
    return [found.addresses[0], asked.length];
  };
  assert.deepEqual(await miami("2510 SW 24 TER"), ["2510 SW 24 TER, Miami, FL 33145", 1]);
  assert.deepEqual(await miami(""), ["1340 LINCOLN RD, Miami, FL 33145", 2]);
  for (const url of urls) assert.doesNotMatch(url, /OWN|NAME_LINE|PADDR|MAILING/i);
});

test("asks Palm Beach photos by the corners of each map square", async () => {
  const { palmBeachPhotoUrl, hasSharpPhotos } = await load("satellite.js");
  const box = (coords) => new URL(palmBeachPhotoUrl(coords)).searchParams.get("bbox").split(",").map(Math.round);
  assert.deepEqual(box({ x: 0, y: 0, z: 0 }), [-20037508, -20037508, 20037508, 20037508]);
  assert.deepEqual(box({ x: 1, y: 0, z: 1 }), [0, 0, 20037508, 20037508]);
  assert.equal(hasSharpPhotos({ latitude: 25.75, longitude: -80.24 }), true);
  assert.equal(hasSharpPhotos({ latitude: 27.93, longitude: -82.48 }), false);
});

test("finds a condo's units by the state's street when the county gives no building record", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const building = { CO_NO: 23, PARCEL_ID: "0141380740001", DOR_UC: "", JV: 0, PHY_ADDR1: "500 Brickell Ave" };
  const unit = (folio, number) => ({ properties: { FOLIO: folio, TRUE_SITE_UNIT: number, TRUE_SITE_ADDR: `500 BRICKELL AVE UNIT ${number}`, ASSESSED_VAL_CUR: 500000 } });
  const record = await loadPropertyRecord(pin, async (url) => {
    const text = decodeURIComponent(String(url)).replace(/\+/g, " ");
    assert.doesNotMatch(text, /FOLIO LIKE/);
    if (text.includes("Cadastral")) return json({ features: [{ properties: building }] });
    if (text.includes("TRUE_SITE_ADDR LIKE '500 BRICKELL AVE%'")) return json({ features: [unit("0141380741000", "1810"), unit("0199999990001", "9")] });
    return json({ features: [] });
  });
  assert.equal(record.status, "units");
  assert.deepEqual(record.units.map((item) => item.label), ["1810"]);
});

test("only one file knows the county's other name for the street field", () => {
  for (const file of ["property-record.js", "miami-dade-address.js", "parcel-map.js"]) {
    const code = fs.readFileSync(path.join(__dirname, "../src/domain", file), "utf8");
    assert.doesNotMatch(code, /TRUE_SITE_ADDR_NO_UNIT/);
  }
});

test("takes a Miami-Dade condo building's address from its units", async () => {
  const { describeParcels } = await load("parcel-map.js");
  const county = { number: 23, condo: null };
  const row = { CO_NO: 23, PARCEL_ID: "0141381440001", PHY_ADDR1: "0" };
  const hit = { id: row.PARCEL_ID, county, row };
  const unit = (number) => ({ properties: { FOLIO: "014138144" + number, TRUE_SITE_ADDR: `55 SE 6 ST UNIT ${number}`, TRUE_SITE_UNIT: number, TRUE_SITE_CITY: "Miami", TRUE_SITE_ZIP_CODE: "33131-1234" } });
  const found = await describeParcels([hit], async (url) => {
    const where = new URL(url).searchParams.get("where");
    return json({ features: where.includes("FOLIO LIKE '014138144%'") ? [unit("2930"), unit("2940")] : [{ properties: row }] });
  });
  assert.deepEqual(found.addresses, ["55 SE 6 ST, Miami, FL 33131"]);
  assert.equal(found.condo, true);
});

test("says that land has no building only when the tax file says so", async () => {
  const { normalizePropertyRecord } = await load("property-record.js");
  // 100 N Andrews Ave, Fort Lauderdale, as the state file gives it.
  const land = normalizePropertyRecord({ CO_NO: 16, PARCEL_ID: "504210140030", DOR_UC: "010", JV: 19846800, ASMNT_YR: 2026, ACT_YR_BLT: 0, TOT_LVG_AR: 0, LND_SQFOOT: 88208, SALE_PRC1: 0, PUBLIC_LND: "M", PHY_ADDR1: "100 N ANDREWS AVE", PHY_CITY: "FORT LAUDERDALE" }, null);
  assert.deepEqual([land.type, land.useName, land.noBuilding, land.publicLand, land.siteAddress, land.lastSale], ["Land", "Vacant commercial land", true, true, "100 N ANDREWS AVE, FORT LAUDERDALE", null]);
  const home = normalizePropertyRecord({ ...state, ACT_YR_BLT: 0, TOT_LVG_AR: 0, PUBLIC_LND: " " }, null);
  assert.deepEqual([home.useName, home.noBuilding, home.publicLand], ["Single-family home", false, false]);
});
