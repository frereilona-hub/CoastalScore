/**
 * Public property records for a confirmed pin. Owner names and mailing
 * addresses exist in these datasets and are deliberately never requested.
 *  - Florida Department of Revenue statewide cadastre: value, sale, year, area.
 *  - Miami-Dade Property Appraiser: also bedrooms and bathrooms.
 */
const STATE_LAYER = "https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query";
const COUNTY_LAYER = "https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/PaGISView_gdb/FeatureServer/0/query";
const STATE_FIELDS = "CO_NO,PARCEL_ID,DOR_UC,JV,ASMNT_YR,ACT_YR_BLT,TOT_LVG_AR,LND_SQFOOT,SALE_PRC1,SALE_YR1,SALE_MO1,PHY_ADDR1,PHY_ADDR2,TAX_AUTH_C";
const COUNTY_FIELDS = "FOLIO,TRUE_SITE_ADDR_NO_UNIT,TRUE_SITE_UNIT,TRUE_SITE_CITY,ASSESSED_VAL_CUR,ASSESSMENT_YEAR_CUR,DOR_DESC,BEDROOM_COUNT,BATHROOM_COUNT,HALF_BATHROOM_COUNT,BUILDING_HEATED_AREA,LOT_SIZE,YEAR_BUILT,DOS_1,PRICE_1";
const MIAMI_DADE = 23;
// Leading characters of a parcel number shared by every unit of one condo.
const CONDO_PREFIX = { 23: 9, 39: 10, 58: 10 }; // Miami-Dade, Hillsborough, Orange
const CONDO_USE = "004";
const PAGE = 2000; // both services stop at 2,000 rows per answer
const MINIMUM_MARKET_SALE = 1000; // $0 to $100 deeds are transfers, not market sales

const USE_TYPES = {
  "001": "Single-family home", "004": "Condo", "002": "Other", "005": "Other",
  "003": "Multi-family", "008": "Multi-family", "000": "Land"
};

const positive = (value) => {
  const number = Number(value);
  return value !== null && value !== "" && Number.isFinite(number) && number > 0 ? number : null;
};

async function queryOnce(layer, params, fetchImpl) {
  const url = new URL(layer);
  url.search = new URLSearchParams({ outSR: "4326", f: "geojson", ...params });
  const response = await fetchImpl(url.toString());
  if (!response.ok) throw new Error("Property records returned HTTP " + response.status + ".");
  const payload = await response.json();
  if (!Array.isArray(payload?.features)) throw new Error("Property records returned an unexpected response.");
  return payload.features;
}

export function normalizePropertyRecord(state, county) {
  const useCode = String(state?.DOR_UC || "").padStart(3, "0");
  const baths = county ? (Number(county.BATHROOM_COUNT) || 0) + (Number(county.HALF_BATHROOM_COUNT) || 0) / 2 : null;
  const countySale = positive(county?.PRICE_1) >= MINIMUM_MARKET_SALE;
  const stateSale = positive(state?.SALE_PRC1) >= MINIMUM_MARKET_SALE;
  const saleDate = String(county?.DOS_1 || "");
  return {
    status: "found",
    parcelId: state?.PARCEL_ID || county?.FOLIO || null,
    countyNumber: Number(state?.CO_NO) || (county ? MIAMI_DADE : null),
    taxCode: String(state?.TAX_AUTH_C || "").trim() || null,
    type: USE_TYPES[useCode] || "Other",
    use: county?.DOR_DESC || null,
    marketValue: positive(state?.JV),
    marketValueYear: positive(state?.ASMNT_YR),
    assessedValue: positive(county?.ASSESSED_VAL_CUR),
    assessedValueYear: positive(county?.ASSESSMENT_YEAR_CUR),
    beds: positive(county?.BEDROOM_COUNT),
    baths: positive(baths),
    livingArea: positive(county?.BUILDING_HEATED_AREA) || positive(state?.TOT_LVG_AR),
    lotSize: Math.round(positive(county?.LOT_SIZE) || positive(state?.LND_SQFOOT)) || null,
    yearBuilt: positive(county?.YEAR_BUILT) || positive(state?.ACT_YR_BLT),
    lastSale: countySale
      ? { price: Number(county.PRICE_1), date: /^\d{8}$/.test(saleDate) ? saleDate.slice(0, 4) + "-" + saleDate.slice(4, 6) : null }
      : stateSale
        ? { price: Number(state.SALE_PRC1), date: [state.SALE_YR1, String(state.SALE_MO1 || "").padStart(2, "0")].filter((part) => Number(part)).join("-") || null }
        : null,
    source: county ? "Miami-Dade Property Appraiser · Florida Department of Revenue" : "Florida Department of Revenue"
  };
}

const UNIT_PATTERN = /[\s,]*(?:#|\b(?:apt|apartment|unit|suite|ste|ph)\b\.?\s*#?)\s*([a-z0-9]+(?:-[a-z0-9]+)?)(?=[\s,]|$)/i;

/** Splits "1000 Venetian Way Apt 1001, Miami, FL" into the building address and "1001". */
export function splitUnit(address) {
  const text = String(address || "");
  // Requires a digit or a single letter, so "Unit Miami" is not read as a unit.
  const match = text.match(UNIT_PATTERN);
  if (!match || !/\d|^[a-z]$/i.test(match[1])) return { address: text, unit: null };
  const penthouse = /\bph\b/i.test(match[0]) ? "PH" : "";
  return { address: (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim(), unit: penthouse + match[1].toUpperCase() };
}

const unitKey = (unit) => String(unit || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");

/** Null when nothing matches, or when several units still carry that number. */
export function findUnit(units, wanted, address = "") {
  let matches = units.filter((unit) => unitKey(unit.record.unit) && unitKey(unit.record.unit) === unitKey(wanted));
  if (matches.length > 1) {
    // Twin towers reuse the same unit numbers: the house number tells them apart.
    const house = (text) => String(text || "").trim().match(/^\d+/)?.[0];
    matches = matches.filter((unit) => house(address) && house(unit.record.address) === house(address));
  }
  return matches.length === 1 ? matches[0] : null;
}

/** The state writes the unit in the second address line or at the end of the first. */
function stateUnit(row) {
  const second = String(row?.PHY_ADDR2 || "").replace(/^(?:#|UNIT|APT)\s*/i, "").trim();
  if (second) return second;
  const words = String(row?.PHY_ADDR1 || "").trim().split(/\s+/);
  return words.length > 3 && /\d/.test(words.at(-1)) ? words.at(-1).replace(/^#/, "") : null;
}

/** One record per unit, from the county rows when there are any, else the state rows. */
export function normalizeUnits(stateRows, countyRows = []) {
  const pairs = countyRows.length
    ? countyRows.filter((row) => row.TRUE_SITE_UNIT).map((row) => [null, row])
    : stateRows.filter((row) => row.DOR_UC === CONDO_USE).map((row) => [row, null]);
  const records = pairs.map(([state, county]) => {
    const record = normalizePropertyRecord(state, county);
    record.type = !county || /RESIDENTIAL/i.test(county.DOR_DESC || "") ? "Condo" : "Other";
    record.unit = county ? String(county.TRUE_SITE_UNIT).trim() : stateUnit(state);
    record.address = String(county?.TRUE_SITE_ADDR_NO_UNIT || state?.PHY_ADDR1 || "").trim();
    record.lotSize = null; // the land belongs to the whole building
    if (county && !state) record.source = "Miami-Dade Property Appraiser";
    return record;
  });
  const count = (key) => records.reduce((map, record) => map.set(key(record), (map.get(key(record)) || 0) + 1), new Map());
  const saleKey = (record) => record.lastSale && record.lastSale.price + "|" + record.lastSale.date;
  const sales = count(saleKey);
  const names = count((record) => record.unit);
  const places = count((record) => record.unit + "|" + record.address);
  return records.map((record) => {
    // One deed for several units repeats its total price on each of them.
    if (record.lastSale) record.lastSale.severalUnits = sales.get(saleKey(record)) > 1;
    const label = !record.unit ? "№ " + record.parcelId
      : names.get(record.unit) > 1 ? `${record.unit} · ${record.address}` + (places.get(record.unit + "|" + record.address) > 1 ? " · " + record.parcelId : "") : record.unit;
    return { label, record };
  }).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}

async function queryAll(layer, params, fetchImpl) {
  const rows = [];
  for (let page = 0; page < 4; page++) {
    const features = await query(layer, { ...params, returnGeometry: "false", ...(page ? { resultOffset: String(page * PAGE) } : {}) }, fetchImpl);
    rows.push(...features.map((feature) => feature.properties || {}));
    if (features.length < PAGE) return rows;
  }
  return rows;
}

async function loadCountyUnits(building, prefix, fetchImpl) {
  const text = (value) => String(value || "").trim().replace(/'/g, "''");
  const address = text(building?.TRUE_SITE_ADDR_NO_UNIT);
  if (address) {
    const rows = await queryAll(COUNTY_LAYER, {
      where: `TRUE_SITE_ADDR_NO_UNIT='${address}' AND TRUE_SITE_CITY='${text(building.TRUE_SITE_CITY)}'`, outFields: COUNTY_FIELDS
    }, fetchImpl);
    if (rows.some((row) => row.TRUE_SITE_UNIT)) return rows;
  }
  // Some building records have no address. This search is slower.
  return queryAll(COUNTY_LAYER, { where: `FOLIO LIKE '${prefix}%'`, outFields: COUNTY_FIELDS }, fetchImpl);
}

async function loadUnits(state, building, stacked, fetchImpl) {
  const county = Number(state.CO_NO);
  const length = CONDO_PREFIX[county];
  const prefix = String(state.PARCEL_ID || "").slice(0, length);
  if (!length || !/^[A-Z0-9]+$/i.test(prefix) || prefix.length < length) return normalizeUnits(stacked);
  // The state file only holds the building itself for Miami-Dade condos.
  if (county === MIAMI_DADE) {
    const units = normalizeUnits([], await loadCountyUnits(building, prefix, fetchImpl));
    // County rows do not name the taxing area; it is the same for the whole building.
    for (const { record } of units) record.taxCode = String(state.TAX_AUTH_C || "").trim() || null;
    return units;
  }
  return normalizeUnits(await queryAll(STATE_LAYER, { where: `CO_NO=${county} AND PARCEL_ID LIKE '${prefix}%'`, outFields: STATE_FIELDS }, fetchImpl));
}

/** These services sometimes answer 200 with an error inside, so the whole query is retried once. */
async function query(layer, params, fetchImpl) {
  try {
    return await queryOnce(layer, params, fetchImpl);
  } catch {
    return queryOnce(layer, params, fetchImpl);
  }
}

const corners = (feature) => (feature?.geometry?.coordinates || []).flat(feature?.geometry?.type === "MultiPolygon" ? 2 : 1);
/** Longest side of the box around a parcel, in meters. */
export function parcelSize(feature) {
  const points = corners(feature);
  if (!points.length) return 0;
  const side = (index) => { const values = points.map((point) => point[index]); return Math.max(...values) - Math.min(...values); };
  return Math.max(side(1), side(0) * Math.cos(points[0][1] * Math.PI / 180)) * 111320;
}
const SYMBOL_METERS = 5;

/** Some counties draw each unit as a one-meter square: use the parcel of the whole building instead. */
async function buildingParcel(unit, { latitude, longitude }, fetchImpl) {
  if (parcelSize(unit) >= SYMBOL_METERS) return unit;
  const reach = 5 / 111320;
  try {
    const around = await query(STATE_LAYER, {
      geometry: [longitude - reach, latitude - reach, longitude + reach, latitude + reach].join(","),
      geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
      outFields: "PARCEL_ID,PHY_ADDR1", returnGeometry: "true"
    }, fetchImpl);
    const address = String(unit.properties?.PHY_ADDR1 || "").trim();
    const sameAddress = around.filter((parcel) => {
      const other = String(parcel.properties?.PHY_ADDR1 || "").trim();
      return /^\d+ \S/.test(other) && (address + " ").startsWith(other + " ") && parcelSize(parcel) >= SYMBOL_METERS;
    });
    return sameAddress.sort((a, b) => parcelSize(b) - parcelSize(a))[0] || unit;
  } catch { return unit; }
}

export async function loadPropertyRecord({ latitude, longitude }, fetchImpl = fetch) {
  try {
    // No resultRecordCount: it makes this service take about a minute.
    const found = await query(STATE_LAYER, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: STATE_FIELDS, returnGeometry: "true"
    }, fetchImpl);
    const parcels = found.filter((parcel) => String(parcel.properties?.PARCEL_ID || "").trim());
    if (!parcels.length) return { status: "not_found", reason: "No parcel under this pin. Move it onto the property and confirm again." };
    // Condo units share one footprint: showing the first unit's data would be wrong.
    const outline = { type: "FeatureCollection", features: [await buildingParcel(parcels[0], { latitude, longitude }, fetchImpl)] };
    const shared = { status: "ambiguous", outline, reason: "Several units share this location, so no single property record can be shown." };
    const state = parcels[0].properties || {};
    let county = null;
    if (Number(state.CO_NO) === MIAMI_DADE && /^\d{13}$/.test(String(state.PARCEL_ID))) {
      try {
        const [match] = await query(COUNTY_LAYER, {
          where: `FOLIO='${state.PARCEL_ID}'`, outFields: COUNTY_FIELDS, returnGeometry: "false"
        }, fetchImpl);
        county = match?.properties || null;
      } catch { /* the statewide record is enough */ }
    }
    // A condo is stored as stacked units, as one unit, or as a common area worth $0 to $100.
    const isCondo = parcels.length > 1 || state.DOR_UC === CONDO_USE || /REFERENCE|CONDO/i.test(String(county?.DOR_DESC || ""))
      || (state.DOR_UC === "009" && !(positive(state.JV) > 1000));
    if (isCondo) {
      let units = [];
      try {
        units = await loadUnits(state, county, parcels.map((parcel) => parcel.properties), fetchImpl);
      } catch {
        return { status: "unavailable", outline, reason: "The list of units could not be loaded. Confirm the location again." };
      }
      return units.length ? { status: "units", outline, units, reason: "This building has several units. Choose one below." } : shared;
    }
    return { ...normalizePropertyRecord(state, county), outline };
  } catch {
    return { status: "unavailable", reason: "Property records could not be reached. Try again in a moment." };
  }
}
