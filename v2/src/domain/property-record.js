/**
 * Public property records for a confirmed pin. Owner names and mailing
 * addresses exist in these datasets and are deliberately never requested.
 * One exception: see palm-beach.js, where a page is read and its owner name dropped.
 *  - Florida Department of Revenue statewide cadastre: value, sale, year, area.
 *  - Miami-Dade Property Appraiser: also bedrooms and bathrooms.
 *  - Broward County tax roll, published by the county: also bedrooms and bathrooms.
 *  - Palm Beach County: last sale; bedrooms and bathrooms come from palm-beach.js.
 */
import { joinPieces } from "./parcel-pin.js";
import { fetchCounty } from "./county-fields.js";
import { PALM_BEACH, PALM_BEACH_LAYER, PALM_BEACH_FIELDS, PALM_BEACH_PARCEL, nearPalmBeach, palmBeachSale, addPalmBeachRooms } from "./palm-beach.js";

export const STATE_LAYER = "https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query";
export const MIAMI_DADE_LOTS = "https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/PaParcelView_gdb/FeatureServer/0/query";
export const COUNTY_LAYER = "https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/PaGISView_gdb/FeatureServer/0/query";
const STATE_FIELDS = "CO_NO,PARCEL_ID,DOR_UC,JV,ASMNT_YR,ACT_YR_BLT,TOT_LVG_AR,LND_SQFOOT,SALE_PRC1,SALE_YR1,SALE_MO1,PHY_ADDR1,PHY_ADDR2,PHY_CITY,TAX_AUTH_C,PUBLIC_LND";
const COUNTY_FIELDS = "FOLIO,TRUE_SITE_ADDR,TRUE_SITE_UNIT,TRUE_SITE_CITY,ASSESSED_VAL_CUR,ASSESSMENT_YEAR_CUR,DOR_DESC,BEDROOM_COUNT,BATHROOM_COUNT,HALF_BATHROOM_COUNT,BUILDING_HEATED_AREA,LOT_SIZE,YEAR_BUILT,DOS_1,PRICE_1";
const MIAMI_DADE = 23;
/** A box around the county: its edges also hold a few places next to it. */
export const nearMiamiDade = ({ latitude, longitude }) => latitude > 25.1 && latitude < 25.99 && longitude > -80.89 && longitude < -80.08;
const BROWARD = 16;
const BROWARD_SERVICES = "https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/";
// The first layer is recent but has few condo units. The second has them all, with older sales and values that are not used.
export const BROWARD_LAYER = BROWARD_SERVICES + "PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query";
export const BROWARD_UNITS_LAYER = BROWARD_SERVICES + "QAlertBCPA_Parcel_TaxRoll/FeatureServer/3/query";
const BROWARD_FIELDS = ["FOLIO", "BEDS", "BATHS", ...[1, 2, 3, 4, 5].flatMap((n) => [`SALE_DATE_${n}`, `STAMP_AMOUNT_${n}`, `SALE_VER${n}`, `SALE${n}_QUAL_CODE`])].join();
/** A box around the county: its edges also hold a few places next to it. */
export const nearBroward = ({ latitude, longitude }) => latitude > 25.95 && latitude < 26.34 && longitude > -80.89 && longitude < -80.06;
const BROWARD_CONDO = /^\d{6}[A-Z]{2}/; // other numbers are shared by a whole subdivision
const DEED_TAX_RATE = 0.007; // $0.70 per $100 of price, s. 201.02, F.S.
// Leading characters of a parcel number shared by every unit of one condo.
const CONDO_PREFIX = { 16: 8, 23: 9, 39: 10, 58: 10, 60: 10 }; // Broward, Miami-Dade, Hillsborough, Orange, Palm Beach
const CONDO_USE = "004";
const UNITS_REASON = "This building has several units. Choose one below.";
const PAGE = 2000; // both services stop at 2,000 rows per answer
const MINIMUM_MARKET_SALE = 1000; // $0 to $100 deeds are transfers, not market sales

const USE_TYPES = {
  "001": "Single-family home", "004": "Condo", "002": "Other", "005": "Other",
  "003": "Multi-family", "008": "Multi-family", "000": "Land", "010": "Land", "040": "Land", "070": "Land"
};
/** The state's own use codes, in plain words. A code missing here is not shown. */
const USE_NAMES = {
  "000": "Vacant residential land", "001": "Single-family home", "002": "Mobile home",
  "003": "Apartment building, 10 units or more", "004": "Condo", "005": "Cooperative",
  "008": "Building with fewer than 10 units", "010": "Vacant commercial land", "011": "Shops",
  "012": "Shops with offices or homes", "016": "Shopping center", "017": "Office building",
  "018": "Office building", "021": "Restaurant", "028": "Parking lot or mobile home park",
  "039": "Hotel or motel", "040": "Vacant industrial land", "048": "Warehouse",
  "070": "Vacant institutional land", "071": "Place of worship", "083": "Public school",
  "086": "County property", "087": "State property", "088": "Federal property",
  "089": "City property"
};
const VACANT = ["000", "010", "040", "070"];

const positive = (value) => {
  const number = Number(value);
  return value !== null && value !== "" && Number.isFinite(number) && number > 0 ? number : null;
};

async function queryOnce(layer, params, fetchImpl) {
  const url = new URL(layer);
  url.search = new URLSearchParams({ outSR: "4326", f: "geojson", ...params });
  const response = await fetchCounty(url.toString(), fetchImpl);
  if (!response.ok) throw new Error("Property records returned HTTP " + response.status + ".");
  const payload = await response.json();
  if (!Array.isArray(payload?.features)) throw new Error("Property records returned an unexpected response.");
  return payload.features;
}

/** The lot under the pin can be one piece of a larger parcel: the outline must show all of it. */
async function wholeParcel(parcel, layer, where, fetchImpl) {
  try {
    const geometry = joinPieces(await queryOnce(layer, { where, outFields: "OBJECTID", returnGeometry: "true" }, fetchImpl));
    return geometry?.coordinates.length > 1 ? { ...parcel, geometry } : parcel;
  } catch { return parcel; }
}

/** Broward writes 2 baths and a half bath as 2.5, or as 2.1 in older rows. */
function browardBaths(value) {
  const number = positive(value);
  return number && Math.floor(number) + (number % 1 > 0.05 ? 0.5 : 0);
}

/** Broward gives the tax paid on each deed, not the price. */
function browardSale(row) {
  for (let n = 1; n <= 5; n++) {
    const price = Math.round((positive(row[`STAMP_AMOUNT_${n}`]) || 0) / DEED_TAX_RATE / 100) * 100;
    if (price < MINIMUM_MARKET_SALE) continue;
    const time = row[`SALE_DATE_${n}`];
    const date = typeof time === "number" ? new Date(time).toISOString().slice(0, 7) : null;
    return {
      price, date,
      ...(row[`SALE${n}_QUAL_CODE`] === "05" ? { severalUnits: true } : {}),
      // "D" and "T": the county sets these aside, such as sales between relatives or by a bank.
      ...(/^[DT]$/.test(row[`SALE_VER${n}`] || "") ? { unusual: true } : {})
    };
  }
  return null;
}

/** Adds what only the county knows. The state keeps the value, the area and the year. */
export function addBrowardDetails(record, row, { withSale = true } = {}) {
  if (!row) return record;
  return {
    ...record, beds: positive(row.BEDS), baths: browardBaths(row.BATHS),
    lastSale: (withSale && browardSale(row)) || record.lastSale,
    source: "Broward County tax roll · Florida Department of Revenue"
  };
}

export function normalizePropertyRecord(state, county) {
  const code = String(state?.DOR_UC || "").trim();
  const useCode = code && code.padStart(3, "0"); // an empty code is unknown, not "000" (land)
  const baths = county ? (Number(county.BATHROOM_COUNT) || 0) + (Number(county.HALF_BATHROOM_COUNT) || 0) / 2 : null;
  const countySale = positive(county?.PRICE_1) >= MINIMUM_MARKET_SALE;
  const stateSale = positive(state?.SALE_PRC1) >= MINIMUM_MARKET_SALE;
  const saleDate = String(county?.DOS_1 || "");
  const yearBuilt = positive(county?.YEAR_BUILT) || positive(state?.ACT_YR_BLT);
  const livingArea = positive(county?.BUILDING_HEATED_AREA) || positive(state?.TOT_LVG_AR);
  return {
    status: "found",
    parcelId: state?.PARCEL_ID || county?.FOLIO || null,
    countyNumber: Number(state?.CO_NO) || (county ? MIAMI_DADE : null),
    taxCode: String(state?.TAX_AUTH_C || "").trim() || null,
    type: USE_TYPES[useCode] || "Other",
    use: county?.DOR_DESC || null,
    useName: USE_NAMES[useCode] || null,
    // The tax file itself says so: a missing year alone proves nothing.
    noBuilding: VACANT.includes(useCode) && !yearBuilt && !livingArea,
    publicLand: Boolean(String(state?.PUBLIC_LND || "").trim()),
    siteAddress: [state?.PHY_ADDR1, state?.PHY_CITY].map((part) => String(part || "").trim()).filter(Boolean).join(", ") || null,
    marketValue: positive(state?.JV),
    marketValueYear: positive(state?.ASMNT_YR),
    assessedValue: positive(county?.ASSESSED_VAL_CUR),
    assessedValueYear: positive(county?.ASSESSMENT_YEAR_CUR),
    beds: positive(county?.BEDROOM_COUNT),
    baths: positive(baths),
    livingArea,
    lotSize: Math.round(positive(county?.LOT_SIZE) || positive(state?.LND_SQFOOT)) || null,
    yearBuilt,
    lastSale: countySale
      ? { price: Number(county.PRICE_1), date: /^\d{8}$/.test(saleDate) ? saleDate.slice(0, 4) + "-" + saleDate.slice(4, 6) : null }
      : stateSale
        ? { price: Number(state.SALE_PRC1), date: [state.SALE_YR1, String(state.SALE_MO1 || "").padStart(2, "0")].filter((part) => Number(part)).join("-") || null }
        : null,
    source: county ? "Miami-Dade Property Appraiser · Florida Department of Revenue" : "Florida Department of Revenue"
  };
}

/** The county's own page for this parcel; null where no direct address is known. */
export function officialRecordUrl(record) {
  const id = String(record?.parcelId || "");
  if (record?.countyNumber === MIAMI_DADE && /^\d{13}$/.test(id)) return "https://apps.miamidadepa.gov/propertysearch/#/?folio=" + id;
  if (record?.countyNumber === BROWARD && /^[A-Z0-9]{12}$/.test(id)) return "https://bcpa.net/RecInfo.asp?URL_Folio=" + id;
  if (record?.countyNumber === PALM_BEACH && PALM_BEACH_PARCEL.test(id)) return "https://pbcpao.gov/Property/Details?parcelId=" + id;
  return null;
}

const UNIT_PATTERN = /[\s,]*(?:#|\b(?:apt|apartment|unit|suite|ste|penthouse|ph)\b\.?\s*#?)\s*([a-z0-9]+(?:-[a-z0-9]+)?)(?=[\s,]|$)/i;

/** Splits "1000 Venetian Way Apt 1001, Miami, FL" into the building address and "1001". */
export function splitUnit(address) {
  const text = String(address || "");
  // Requires a digit or a single letter, so "Unit Miami" is not read as a unit.
  const match = text.match(UNIT_PATTERN);
  if (!match || !/\d|^[a-z]$/i.test(match[1])) return { address: text, unit: null };
  const penthouse = /\b(?:ph|penthouse)\b/i.test(match[0]) ? "PH" : "";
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

// The county's address field can end with the unit number: keep the street only.
export function siteStreet(row) {
  const unit = String(row?.TRUE_SITE_UNIT || "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const address = String(row?.TRUE_SITE_ADDR || "").trim();
  return unit ? address.replace(new RegExp(`(?:\\s+(?:UNIT|APT|STE|NO)\\.?:?)?[\\s#]+${unit}$`, "i"), "") : address;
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
    record.address = String(siteStreet(county) || state?.PHY_ADDR1 || "").trim();
    record.lotSize = null; // the land belongs to the whole building
    if (county && !state) record.source = "Miami-Dade Property Appraiser";
    return record;
  });
  const count = (key) => records.reduce((map, record) => map.set(key(record), (map.get(key(record)) || 0) + 1), new Map());
  const saleKey = (record) => record.lastSale && record.lastSale.price + "|" + record.lastSale.date;
  const sales = count(saleKey);
  const names = count((record) => record.unit);
  const places = count((record) => record.unit + "|" + record.address);
  // Condo villas have no unit number, but each has its own address.
  const villas = records.every((record) => !record.unit && /^\d/.test(record.address)) && new Set(records.map((record) => record.address)).size === records.length;
  return records.map((record) => {
    // One deed for several units repeats its total price on each of them.
    if (record.lastSale) record.lastSale.severalUnits = sales.get(saleKey(record)) > 1;
    const label = !record.unit ? (villas ? record.address : "№ " + record.parcelId)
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

/** Listing a whole building by parcel number can take longer than other queries. */
const SLOW_QUERY_MS = 45000;

async function loadCountyUnits(building, prefix, state, fetchImpl) {
  const text = (value) => String(value || "").trim().replace(/'/g, "''");
  const address = text(siteStreet(building));
  if (address) {
    const rows = await queryAll(COUNTY_LAYER, {
      where: `TRUE_SITE_ADDR LIKE '${address}%' AND TRUE_SITE_CITY='${text(building.TRUE_SITE_CITY)}'`, outFields: COUNTY_FIELDS
    }, fetchImpl).then((found) => found.filter((row) => text(siteStreet(row)).toUpperCase() === address.toUpperCase()));
    if (rows.some((row) => row.TRUE_SITE_UNIT)) return rows;
  }
  // The county does not always answer for the building: the state record also gives its street.
  const street = text(state?.PHY_ADDR1).toUpperCase();
  if (!address && street) {
    try {
      const rows = (await queryAll(COUNTY_LAYER, { where: `TRUE_SITE_ADDR LIKE '${street}%'`, outFields: COUNTY_FIELDS }, fetchImpl))
        .filter((row) => String(row.FOLIO || "").startsWith(prefix) && text(siteStreet(row)).toUpperCase() === street);
      if (rows.some((row) => row.TRUE_SITE_UNIT)) return rows;
    } catch { /* the search by parcel number below still applies */ }
  }
  // Some building records have no address. This search is slower.
  const patient = (url, options) => fetchImpl(url, { ...options, timeout: SLOW_QUERY_MS });
  return queryAll(COUNTY_LAYER, { where: `FOLIO LIKE '${prefix}%'`, outFields: COUNTY_FIELDS }, patient);
}

const loadBrowardCondo = (prefix, fetchImpl) =>
  queryAll(STATE_LAYER, { where: `CO_NO=${BROWARD} AND PARCEL_ID LIKE '${prefix}%'`, outFields: STATE_FIELDS }, fetchImpl);

/**
 * The state map takes 5 to 30 seconds to find a pin, but answers quickly to a parcel number,
 * and the county map gives that number at once. Null: use the state map, as for any other county.
 */
async function loadBrowardRecord({ latitude, longitude }, fetchImpl) {
  if (!nearBroward({ latitude, longitude })) return null;
  try {
    const found = await query(BROWARD_LAYER, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: BROWARD_FIELDS, returnGeometry: "true"
    }, fetchImpl);
    const parcels = found.filter((parcel) => /^[A-Z0-9]{12}$/.test(parcel.properties?.FOLIO || ""));
    const condo = BROWARD_CONDO.test(parcels[0]?.properties.FOLIO || "");
    const prefix = parcels[0]?.properties.FOLIO.slice(0, CONDO_PREFIX[BROWARD]);
    if (!parcels.length || (condo ? parcels.some((parcel) => !parcel.properties.FOLIO.startsWith(prefix)) : parcels.length > 1)) return null;
    const outline = { type: "FeatureCollection", features: [parcels[0]] };
    if (condo) {
      const units = normalizeUnits(await loadBrowardCondo(prefix, fetchImpl));
      if (!units.length) return null;
      return { status: "units", outline, units: await addBrowardUnitDetails(units, prefix, fetchImpl), reason: UNITS_REASON };
    }
    const row = parcels[0].properties;
    const [whole, [match]] = await Promise.all([
      wholeParcel(parcels[0], BROWARD_LAYER, `FOLIO='${row.FOLIO}'`, fetchImpl),
      query(STATE_LAYER, { where: `CO_NO=${BROWARD} AND PARCEL_ID='${row.FOLIO}'`, outFields: STATE_FIELDS, returnGeometry: "false" }, fetchImpl)
    ]);
    outline.features = [whole];
    const state = match?.properties;
    // Co-ops and common areas follow the general path.
    if (!state || state.DOR_UC === CONDO_USE || state.DOR_UC === "009") return null;
    return { ...addBrowardDetails(normalizePropertyRecord(state, null), row), outline };
  } catch { return null; }
}

const PALM_BEACH_SOURCE = "Palm Beach County Property Appraiser · Florida Department of Revenue";

/** Units of a Palm Beach condo, with their last sale. Rooms are read once a unit is chosen. */
async function loadPalmBeachUnits(prefix, fetchImpl) {
  const [stateRows, countyRows] = await Promise.all([
    queryAll(STATE_LAYER, { where: `CO_NO=${PALM_BEACH} AND PARCEL_ID LIKE '${prefix}%'`, outFields: STATE_FIELDS }, fetchImpl),
    queryAll(PALM_BEACH_LAYER, { where: `PARCEL_NUMBER LIKE '${prefix}%'`, outFields: PALM_BEACH_FIELDS }, fetchImpl).catch(() => [])
  ]);
  const byNumber = new Map(countyRows.map((row) => [row.PARCEL_NUMBER, palmBeachSale(row)]));
  // The state repeats a parcel drawn in several pieces.
  const units = normalizeUnits([...new Map(stateRows.map((row) => [row.PARCEL_ID, row])).values()]);
  const key = (sale) => sale.price + "|" + sale.date;
  const repeats = new Map();
  for (const sale of byNumber.values()) if (sale) repeats.set(key(sale), (repeats.get(key(sale)) || 0) + 1);
  for (const { record } of units) {
    record.source = PALM_BEACH_SOURCE;
    const sale = byNumber.get(record.parcelId);
    if (sale) record.lastSale = { ...sale, severalUnits: repeats.get(key(sale)) > 1 };
  }
  return units;
}

/** Same path as Broward: the county map finds the parcel, the state gives its value. */
async function loadPalmBeachRecord({ latitude, longitude }, fetchImpl) {
  if (!nearPalmBeach({ latitude, longitude })) return null;
  try {
    const found = await query(PALM_BEACH_LAYER, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: PALM_BEACH_FIELDS, returnGeometry: "true"
    }, fetchImpl);
    const parcels = found.filter((parcel) => PALM_BEACH_PARCEL.test(parcel.properties?.PARCEL_NUMBER || ""));
    if (!parcels.length) return null;
    const row = parcels[0].properties, prefix = row.PARCEL_NUMBER.slice(0, CONDO_PREFIX[PALM_BEACH]);
    const outline = { type: "FeatureCollection", features: [parcels[0]] };
    if (parcels.some((parcel) => parcel.properties.CONDO === "YES")) {
      if (parcels.some((parcel) => !parcel.properties.PARCEL_NUMBER.startsWith(prefix))) return null;
      const units = await loadPalmBeachUnits(prefix, fetchImpl);
      return units.length ? { status: "units", outline, units, reason: UNITS_REASON } : null;
    }
    if (parcels.length > 1) return null;
    const [whole, [match]] = await Promise.all([
      wholeParcel(parcels[0], PALM_BEACH_LAYER, `PARCEL_NUMBER='${row.PARCEL_NUMBER}'`, fetchImpl),
      query(STATE_LAYER, { where: `CO_NO=${PALM_BEACH} AND PARCEL_ID='${row.PARCEL_NUMBER}'`, outFields: STATE_FIELDS, returnGeometry: "false" }, fetchImpl)
    ]);
    outline.features = [whole];
    const state = match?.properties;
    // Co-ops and common areas follow the general path.
    if (!state || state.DOR_UC === CONDO_USE || state.DOR_UC === "009") return null;
    const record = normalizePropertyRecord(state, null);
    record.lastSale = palmBeachSale(row) || record.lastSale;
    record.source = PALM_BEACH_SOURCE;
    await addPalmBeachRooms(record, fetchImpl);
    return { ...record, outline };
  } catch { return null; }
}

/** Bedrooms and bathrooms of every unit; the list stays useful without them. */
async function addBrowardUnitDetails(units, prefix, fetchImpl) {
  try {
    const rows = await queryAll(BROWARD_UNITS_LAYER, { where: `FOLIO LIKE '${prefix}%'`, outFields: "FOLIO,BEDS,BATHS" }, fetchImpl);
    const byFolio = new Map(rows.map((row) => [row.FOLIO, row]));
    return units.map((unit) => ({ ...unit, record: addBrowardDetails(unit.record, byFolio.get(unit.record.parcelId), { withSale: false }) }));
  } catch { return units; }
}

async function loadUnits(state, building, stacked, fetchImpl) {
  const county = Number(state.CO_NO);
  const length = CONDO_PREFIX[county];
  const prefix = String(state.PARCEL_ID || "").slice(0, length);
  if (!length || !/^[A-Z0-9]+$/i.test(prefix) || prefix.length < length) return normalizeUnits(stacked);
  if (county === BROWARD) {
    if (!BROWARD_CONDO.test(prefix)) return normalizeUnits(stacked);
    const rows = stacked.length > 1 ? stacked : await loadBrowardCondo(prefix, fetchImpl);
    return addBrowardUnitDetails(normalizeUnits(rows), prefix, fetchImpl);
  }
  if (county === PALM_BEACH) return loadPalmBeachUnits(prefix, fetchImpl);
  // The state file only holds the building itself for Miami-Dade condos.
  if (county === MIAMI_DADE) {
    const units = normalizeUnits([], await loadCountyUnits(building, prefix, state, fetchImpl));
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

/** This service takes 2 to 20 seconds to find a number in the whole county, but well under a second around the pin. */
async function loadMiamiDadeRow(folio, { latitude, longitude }, fetchImpl) {
  const ask = (area = {}) => query(COUNTY_LAYER, { where: `FOLIO='${folio}'`, outFields: COUNTY_FIELDS, returnGeometry: "false", ...area }, fetchImpl);
  const reach = 0.003; // about 300 m
  const near = {
    geometry: [longitude - reach, latitude - reach, longitude + reach, latitude + reach].join(","),
    geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects"
  };
  try {
    const [match] = await ask(near);
    // On a very large lot the county point can be further away.
    return (match || (await ask())[0])?.properties || null;
  } catch { return null; /* the statewide record is enough */ }
}

/** The county map names the lot at once, and the state then answers by number. Null: search the state map by position. */
async function findMiamiDadeParcel({ latitude, longitude }, fetchImpl) {
  if (!nearMiamiDade({ latitude, longitude })) return null;
  try {
    const lots = await query(MIAMI_DADE_LOTS, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: "FOLIO", returnGeometry: "false"
    }, fetchImpl);
    const folios = [...new Set(lots.map((lot) => String(lot.properties?.FOLIO || "")))];
    if (folios.length !== 1 || !/^\d{13}$/.test(folios[0])) return null;
    const [pieces, county] = await Promise.all([
      query(STATE_LAYER, { where: `CO_NO=${MIAMI_DADE} AND PARCEL_ID='${folios[0]}'`, outFields: STATE_FIELDS, returnGeometry: "true" }, fetchImpl),
      loadMiamiDadeRow(folios[0], { latitude, longitude }, fetchImpl)
    ]);
    const geometry = joinPieces(pieces);
    // Several rows for one number are pieces of the same lot, not units.
    return geometry && pieces[0].properties
      ? { parcels: [{ ...pieces[0], geometry: geometry.coordinates.length > 1 ? geometry : pieces[0].geometry }], county } : null;
  } catch { return null; }
}

export async function loadPropertyRecord({ latitude, longitude }, fetchImpl = fetch) {
  const broward = await loadBrowardRecord({ latitude, longitude }, fetchImpl);
  if (broward) return broward;
  const palmBeach = await loadPalmBeachRecord({ latitude, longitude }, fetchImpl);
  if (palmBeach) return palmBeach;
  try {
    // No resultRecordCount: it makes this service take about a minute.
    const miami = await findMiamiDadeParcel({ latitude, longitude }, fetchImpl);
    const found = miami?.parcels || await query(STATE_LAYER, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: STATE_FIELDS, returnGeometry: "true"
    }, fetchImpl);
    const parcels = found.filter((parcel) => String(parcel.properties?.PARCEL_ID || "").trim());
    if (!parcels.length) return { status: "not_found", reason: "No parcel under this pin. Move it onto the property and confirm again." };
    // Condo units share one footprint: showing the first unit's data would be wrong.
    const outline = { type: "FeatureCollection", features: [await buildingParcel(parcels[0], { latitude, longitude }, fetchImpl)] };
    const shared = { status: "ambiguous", outline, reason: "Several units share this location, so no single property record can be shown." };
    const state = parcels[0].properties || {};
    const [lot] = outline.features;
    const whole = miami || parcels.length > 1 || state.DOR_UC === CONDO_USE || parcelSize(lot) < SYMBOL_METERS ? lot
      : wholeParcel(lot, STATE_LAYER, `CO_NO=${Number(state.CO_NO)} AND PARCEL_ID='${String(state.PARCEL_ID).replace(/'/g, "''")}'`, fetchImpl);
    const county = miami ? miami.county
      : Number(state.CO_NO) === MIAMI_DADE && /^\d{13}$/.test(String(state.PARCEL_ID)) ? await loadMiamiDadeRow(state.PARCEL_ID, { latitude, longitude }, fetchImpl) : null;
    // A condo is stored as stacked units, as one unit, or as a common area worth $0 to $100.
    const isCondo = parcels.length > 1 || state.DOR_UC === CONDO_USE || /REFERENCE|CONDO/i.test(String(county?.DOR_DESC || ""))
      || (state.DOR_UC === "009" && !(positive(state.JV) > 1000))
      // A Miami-Dade building's reference number has no value, and the county does not always answer for it.
      || (Number(state.CO_NO) === MIAMI_DADE && !county && !positive(state.JV) && /^\d{9}0001$/.test(String(state.PARCEL_ID)));
    if (isCondo) {
      let units = [];
      try {
        units = await loadUnits(state, county, parcels.map((parcel) => parcel.properties), fetchImpl);
      } catch {
        return { status: "unavailable", outline, reason: "The list of units could not be loaded. Confirm the location again." };
      }
      return units.length ? { status: "units", outline, units, reason: UNITS_REASON } : shared;
    }
    outline.features = [await whole];
    let record = normalizePropertyRecord(state, county);
    if (Number(state.CO_NO) === BROWARD && /^[A-Z0-9]{12}$/.test(String(state.PARCEL_ID))) {
      try {
        const [match] = await query(BROWARD_LAYER, { where: `FOLIO='${state.PARCEL_ID}'`, outFields: BROWARD_FIELDS, returnGeometry: "false" }, fetchImpl);
        record = addBrowardDetails(record, match?.properties);
      } catch { /* the statewide record is enough */ }
    }
    await addPalmBeachRooms(record, fetchImpl);
    return { ...record, outline };
  } catch {
    return { status: "unavailable", reason: "Property records could not be reached. Try again in a moment." };
  }
}
