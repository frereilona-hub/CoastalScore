/** Puts the pin inside the county parcel that carries the address, instead of on the street. */
import { toCountyAddress } from "./miami-dade-address.js";
import { joinPieces, pointInside } from "./parcel-pin.js";

const REACH_METERS = 250; // Census places a number by estimating along the street

/** `fields` starts with the street number, then the other parts of the address in order. */
export async function refineParcelAddress(geocode, { near, layers, id, pattern, fields, source, sourceUrl }, fetchImpl = fetch) {
  const { latitude, longitude } = geocode?.coordinates || {};
  const address = toCountyAddress(geocode?.matchedAddress);
  const number = address.match(/^\d+(?= )/)?.[0];
  if (!number || !near({ latitude, longitude })) return null;
  const north = REACH_METERS / 111320, east = north / Math.cos(latitude * Math.PI / 180);
  const search = async (layer, params) => {
    const url = new URL(layer);
    url.search = new URLSearchParams({ f: "geojson", outSR: "4326", ...params });
    const response = await fetchImpl(url.toString());
    return response.ok ? (await response.json())?.features || [] : [];
  };
  for (const layer of layers) {
    try {
      const nearby = await search(layer, {
        where: `${fields[0]}='${number}'`, outFields: [id, ...fields].join(), returnGeometry: "false",
        geometry: [longitude - east, latitude - north, longitude + east, latitude + north].join(","),
        geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects"
      });
      const row = nearby.map((feature) => feature.properties || {}).find((item) => pattern.test(item[id] || "")
        && toCountyAddress(fields.map((name) => String(item[name] || "").trim()).filter(Boolean).join(" ")) === address);
      if (!row) continue;
      const pieces = await search(layer, { where: `${id}='${row[id]}'`, outFields: id, returnGeometry: "true" });
      const coordinates = pointInside(joinPieces(pieces));
      if (coordinates) return {
        ...geocode, coordinates, source, sourceUrl, matchType: "county_property_point",
        limitations: ["The pin is inside the parcel recorded for this address, not surveyed. Confirm it on the map."]
      };
    } catch { /* the other map services are tried next */ }
  }
  return null;
}
