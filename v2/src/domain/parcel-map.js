/**
 * Parcel map: from a point on the map to the official street address.
 * The maps of Miami-Dade, Broward and Palm Beach draw parcels faster than the state's.
 * Miami-Dade gives the address too; elsewhere it comes from the statewide cadastre. Owner names are never requested.
 */
import { MIAMI_DADE_LOTS, nearMiamiDade, STATE_LAYER, BROWARD_LAYER, nearBroward, splitUnit, siteStreet, COUNTY_LAYER } from "./property-record.js";
import { PALM_BEACH_LAYER, nearPalmBeach } from "./palm-beach.js";
import { fetchCounty } from "./county-fields.js";

const ADDRESS_FIELDS = "CO_NO,PARCEL_ID,DOR_UC,PHY_ADDR1,PHY_ADDR2,PHY_CITY,PHY_ZIPCD";
const CONDO_USE = "004";
const COUNTIES = [
  {
    near: nearMiamiDade, layer: MIAMI_DADE_LOTS, id: "FOLIO", number: 23, pattern: /^\d{13}$/, condo: null,
    fields: "FOLIO,TRUE_SITE_ADDR,TRUE_SITE_UNIT,TRUE_SITE_CITY,TRUE_SITE_ZIP_CODE",
    row: (item) => ({ CO_NO: 23, PARCEL_ID: item.FOLIO, PHY_ADDR1: siteStreet(item), PHY_CITY: item.TRUE_SITE_CITY, PHY_ZIPCD: String(item.TRUE_SITE_ZIP_CODE || "").slice(0, 5) })
  },
  { near: nearBroward, layer: BROWARD_LAYER, id: "FOLIO", number: 16, pattern: /^[A-Z0-9]{12}$/, condo: /^(\d{6}[A-Z]{2})/ },
  { near: nearPalmBeach, layer: PALM_BEACH_LAYER, id: "PARCEL_NUMBER", number: 60, pattern: /^\d{17}$/, condo: null }
];

async function search(layer, params, fetchImpl) {
  const url = new URL(layer);
  url.search = new URLSearchParams({ f: "geojson", outSR: "4326", ...params });
  const response = await fetchCounty(url.toString(), fetchImpl);
  const payload = response.ok ? await response.json() : null;
  if (!Array.isArray(payload?.features)) throw new Error("The parcel service did not answer.");
  return payload.features;
}

async function around(geometry, geometryType, { latitude, longitude }, fetchImpl) {
  const place = { geometry, geometryType, inSR: "4326", spatialRel: "esriSpatialRelIntersects", returnGeometry: "true", geometryPrecision: "6" };
  // Near a county line, both counties are drawn.
  const found = (await Promise.all(COUNTIES.filter((item) => item.near({ latitude, longitude })).map(async (county) => {
    try {
      return (await search(county.layer, { ...place, outFields: county.fields || county.id }, fetchImpl))
        .filter((feature) => county.pattern.test(feature.properties?.[county.id] || ""))
        .map((feature) => ({ id: feature.properties[county.id], county, geometry: feature.geometry, row: county.row?.(feature.properties) || null }));
    } catch { return []; }
  }))).flat();
  if (found.length) return found;
  return (await search(STATE_LAYER, { ...place, outFields: ADDRESS_FIELDS }, fetchImpl))
    .filter((feature) => String(feature.properties?.PARCEL_ID || "").trim())
    .map((feature) => ({ id: feature.properties.PARCEL_ID, county: null, geometry: feature.geometry, row: feature.properties }));
}

/** Every parcel in the part of the map on screen. */
export const loadParcels = ({ south, west, north, east }, fetchImpl = fetch) =>
  around([west, south, east, north].join(","), "esriGeometryEnvelope", { latitude: (south + north) / 2, longitude: (west + east) / 2 }, fetchImpl);

export const loadParcelsAt = (point, fetchImpl = fetch) =>
  around(`${point.longitude},${point.latitude}`, "esriGeometryPoint", point, fetchImpl);

const polygonsOf = (geometry) => geometry?.type === "MultiPolygon" ? geometry.coordinates : geometry?.type === "Polygon" ? [geometry.coordinates] : [];

export function contains(geometry, { latitude, longitude }) {
  return polygonsOf(geometry).some((rings) => {
    let inside = false;
    // Holes count too: a point in a hole crosses one more ring.
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
      if ((y1 > latitude) !== (y2 > latitude) && longitude < x1 + (latitude - y1) / (y2 - y1) * (x2 - x1)) inside = !inside;
    }
    return inside;
  });
}

/** "3800 N OCEAN DR UNIT 453" gives the building: "3800 N OCEAN DR". Null without a street number. */
function streetAddress(row) {
  let street = splitUnit(String(row?.PHY_ADDR1 || "").trim()).address.replace(/\s+/g, " ").trim();
  const words = street.split(" ");
  if (row?.DOR_UC === CONDO_USE && words.length > 3 && /\d/.test(words.at(-1))) street = words.slice(0, -1).join(" ");
  if (!/^[1-9]\d*[A-Z]? \S/i.test(street)) return null;
  const city = String(row.PHY_CITY || "").trim(), zip = String(row.PHY_ZIPCD || "").trim();
  return `${street}${city ? ", " + city : ""}, FL${/^3[2-4]\d{3}$/.test(zip) ? " " + zip : ""}`;
}

// A Miami-Dade condo building's lot carries a reference number with no address: its units have it.
async function miamiDadeUnitRows(ids, fetchImpl) {
  const reference = ids.find((id) => /^\d{9}0001$/.test(id));
  if (!reference) return [];
  const found = await search(COUNTY_LAYER, {
    where: `FOLIO LIKE '${reference.slice(0, 9)}%'`, resultRecordCount: "200", returnGeometry: "false",
    outFields: "FOLIO,TRUE_SITE_ADDR,TRUE_SITE_UNIT,TRUE_SITE_CITY,TRUE_SITE_ZIP_CODE"
  }, fetchImpl);
  return found.map(({ properties: item }) => ({ CO_NO: 23, PARCEL_ID: item.FOLIO, PHY_ADDR1: siteStreet(item), PHY_CITY: item.TRUE_SITE_CITY, PHY_ZIPCD: String(item.TRUE_SITE_ZIP_CODE || "").slice(0, 5) }));
}

/** Official address of the parcels under one point: several for a condo with several houses. */
export async function describeParcels(found, fetchImpl = fetch) {
  if (!found.length) return null;
  const { id, county } = found[0];
  const parcels = found.filter((parcel) => parcel.county === county);
  let rows = parcels.map((parcel) => parcel.row).filter(Boolean);
  if (county && !rows.some(streetAddress)) {
    const ids = [...new Set(parcels.map((parcel) => parcel.id))];
    const prefix = id.match(county.condo || /^$/)?.[1];
    // Condo towers are drawn once in Broward: their units share the start of the parcel number.
    const where = prefix ? `PARCEL_ID LIKE '${prefix}%'` : `PARCEL_ID IN (${ids.slice(0, 60).map((item) => `'${item}'`).join()})`;
    rows = (await search(STATE_LAYER, { where: `CO_NO=${county.number} AND ${where}`, outFields: ADDRESS_FIELDS, returnGeometry: "false" }, fetchImpl)).map((feature) => feature.properties);
  }
  if (county?.number === 23 && !rows.some(streetAddress)) {
    const units = await miamiDadeUnitRows(parcels.map((parcel) => parcel.id), fetchImpl);
    if (units.length) rows = units;
  }
  const condo = rows.some((row) => row.DOR_UC === CONDO_USE) || new Set(rows.map((row) => row.PARCEL_ID)).size > 1;
  const addresses = [...new Set(rows.map(streetAddress).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return { addresses, condo, parcelId: id, countyNumber: county?.number || Number(rows[0]?.CO_NO) || null };
}
