/**
 * Public property records for a confirmed pin. Owner names and mailing
 * addresses exist in these datasets and are deliberately never requested.
 *  - Florida Department of Revenue statewide cadastre: value, sale, year, area.
 *  - Miami-Dade Property Appraiser: also bedrooms and bathrooms.
 */
const STATE_LAYER = "https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query";
const COUNTY_LAYER = "https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/PaGISView_gdb/FeatureServer/0/query";
const STATE_FIELDS = "CO_NO,PARCEL_ID,DOR_UC,JV,ASMNT_YR,ACT_YR_BLT,TOT_LVG_AR,LND_SQFOOT,SALE_PRC1,SALE_YR1,SALE_MO1";
const COUNTY_FIELDS = "FOLIO,DOR_DESC,BEDROOM_COUNT,BATHROOM_COUNT,HALF_BATHROOM_COUNT,BUILDING_HEATED_AREA,LOT_SIZE,YEAR_BUILT,DOS_1,PRICE_1";
const MIAMI_DADE = 23;
const MINIMUM_MARKET_SALE = 1000; // $0 to $100 deeds are transfers, not market sales

const USE_TYPES = {
  "001": "Single-family home", "004": "Condo", "002": "Other", "005": "Other",
  "003": "Multi-family", "008": "Multi-family", "000": "Land"
};

const positive = (value) => {
  const number = Number(value);
  return value !== null && value !== "" && Number.isFinite(number) && number > 0 ? number : null;
};

async function query(layer, params, fetchImpl) {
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
    type: USE_TYPES[useCode] || "Other",
    use: county?.DOR_DESC || null,
    marketValue: positive(state?.JV),
    marketValueYear: positive(state?.ASMNT_YR),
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

export async function loadPropertyRecord({ latitude, longitude }, fetchImpl = fetch) {
  try {
    // No resultRecordCount: it makes this service take about a minute.
    const parcels = await query(STATE_LAYER, {
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", outFields: STATE_FIELDS, returnGeometry: "true"
    }, fetchImpl);
    if (!parcels.length) return { status: "not_found", reason: "No parcel under this pin. Move it onto the property and confirm again." };
    // Condo units share one footprint: showing the first unit's data would be wrong.
    const outline = { type: "FeatureCollection", features: parcels.slice(0, 1) };
    const shared = { status: "ambiguous", outline, reason: "Several units share this location, so no single property record can be shown." };
    if (parcels.length > 1) return shared;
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
    // A condo building's own folio carries no value: each unit has its own.
    if (/REFERENCE|CONDO/i.test(String(county?.DOR_DESC || "")) && !positive(state.JV)) return shared;
    return { ...normalizePropertyRecord(state, county), outline };
  } catch {
    return { status: "unavailable", reason: "Property records could not be reached. Try again in a moment." };
  }
}
