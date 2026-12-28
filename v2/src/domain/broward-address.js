/** Puts the pin inside the Broward parcel that carries the address, instead of on the street. */
import { toCountyAddress } from "./miami-dade-address.js";
import { pointInside } from "./parcel-pin.js";
import { BROWARD_LAYER, BROWARD_UNITS_LAYER, nearBroward } from "./property-record.js";

const REACH_METERS = 250; // Census places a number by estimating along the street
const SITUS = ["SITUS_STREET_NUMBER", "SITUS_STREET_DIRECTION", "SITUS_STREET_NAME", "SITUS_STREET_TYPE", "SITUS_STREET_POST_DIR"];

export async function refineBrowardLocation(geocode, fetchImpl = fetch) {
  const { latitude, longitude } = geocode?.coordinates || {};
  const address = toCountyAddress(geocode?.matchedAddress);
  const number = address.match(/^\d+(?= )/)?.[0];
  if (!number || !nearBroward({ latitude, longitude })) return null;
  const north = REACH_METERS / 111320, east = north / Math.cos(latitude * Math.PI / 180);
  const search = async (layer, params) => {
    const url = new URL(layer);
    url.search = new URLSearchParams({ f: "geojson", outSR: "4326", ...params });
    const response = await fetchImpl(url.toString());
    return response.ok ? (await response.json())?.features || [] : [];
  };
  // Condo units are only in the second layer.
  for (const layer of [BROWARD_LAYER, BROWARD_UNITS_LAYER]) {
    try {
      const nearby = await search(layer, {
        where: `SITUS_STREET_NUMBER='${number}'`, outFields: ["FOLIO", ...SITUS].join(), returnGeometry: "false",
        geometry: [longitude - east, latitude - north, longitude + east, latitude + north].join(","),
        geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects"
      });
      const row = nearby.map((feature) => feature.properties || {}).find((item) => /^[A-Z0-9]{12}$/.test(item.FOLIO || "")
        && toCountyAddress(SITUS.map((name) => String(item[name] || "").trim()).filter(Boolean).join(" ")) === address);
      if (!row) continue;
      const [parcel] = await search(layer, { where: `FOLIO='${row.FOLIO}'`, outFields: "FOLIO", returnGeometry: "true" });
      const coordinates = pointInside(parcel?.geometry);
      if (coordinates) return {
        ...geocode, coordinates, source: "Broward County", sourceUrl: "https://bcpa.net/", matchType: "county_property_point",
        limitations: ["The pin is inside the parcel recorded for this address, not surveyed. Confirm it on the map."]
      };
    } catch { /* the other map services are tried next */ }
  }
  return null;
}
