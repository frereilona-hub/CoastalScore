/**
 * When no map service can place an address on its building, look for the parcel
 * that carries this address in the statewide cadastre, next to the street point.
 */
import { toCountyAddress } from "./miami-dade-address.js";

const LAYER = "https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query";
const REACH_METERS = 120;

const polygonsOf = (geometry) => geometry?.type === "MultiPolygon" ? geometry.coordinates : geometry?.type === "Polygon" ? [geometry.coordinates] : [];

/** Counties draw some parcels in several separate pieces: all of them make the lot. */
export function joinPieces(features) {
  const pieces = [...new Map(features.flatMap((feature) => polygonsOf(feature?.geometry)).map((rings) => [JSON.stringify(rings), rings])).values()];
  return pieces.length ? { type: "MultiPolygon", coordinates: pieces } : null;
}

/** A point certain to be inside the polygon: the middle of its widest part at mid-height. */
export function pointInside(geometry) {
  const polygons = polygonsOf(geometry);
  let best = null;
  for (const rings of polygons) {
    const heights = (rings[0] || []).map((point) => point[1]);
    const y = (Math.min(...heights) + Math.max(...heights)) / 2;
    const crossings = [];
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
      if ((y1 > y) !== (y2 > y)) crossings.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 1; i < crossings.length; i += 2) {
      const width = crossings[i] - crossings[i - 1];
      if (!best || width > best.width) best = { width, longitude: crossings[i - 1] + width / 2, latitude: y };
    }
  }
  return best && { latitude: best.latitude, longitude: best.longitude };
}

export async function findParcelPin(geocode, fetchImpl = fetch) {
  const { latitude, longitude } = geocode.coordinates;
  const address = toCountyAddress(geocode.matchedAddress);
  if (!/^\d+ [A-Z]/.test(address)) return null;
  const search = async (params) => {
    const url = new URL(LAYER);
    url.search = new URLSearchParams({ f: "geojson", outSR: "4326", ...params });
    const response = await fetchImpl(url.toString());
    return response.ok ? (await response.json())?.features || [] : [];
  };
  const north = REACH_METERS / 111320, east = north / Math.cos(latitude * Math.PI / 180);
  const nearby = await search({
    geometry: [longitude - east, latitude - north, longitude + east, latitude + north].join(","),
    geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
    outFields: "CO_NO,PARCEL_ID,DOR_UC,PHY_ADDR1", returnGeometry: "false"
  });
  const rows = nearby.map((feature) => feature.properties || {}).filter((row) =>
    (toCountyAddress(row.PHY_ADDR1).replace(/\s+/g, " ") + " ").startsWith(address + " "));
  // A condo's common area can be a driveway, so prefer a unit when there is one.
  const row = rows.find((item) => item.DOR_UC === "004") || rows[0];
  if (!row) return null;
  const pieces = await search({
    where: `CO_NO=${Number(row.CO_NO)} AND PARCEL_ID='${String(row.PARCEL_ID).replace(/'/g, "''")}'`,
    outFields: "PARCEL_ID", returnGeometry: "true"
  });
  const coordinates = pointInside(joinPieces(pieces));
  return coordinates && {
    ...geocode,
    coordinates,
    source: "Florida Department of Revenue",
    sourceUrl: "https://floridarevenue.com/property/Pages/DataPortal.aspx",
    matchType: "state_parcel_point",
    limitations: ["The pin is inside the parcel recorded for this address, not surveyed. Confirm it on the map."]
  };
}
