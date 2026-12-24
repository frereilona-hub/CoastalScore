/**
 * Preliminary FEMA National Flood Hazard Layer point screening.
 * Not a parcel determination, elevation certificate, insurance determination,
 * or flood prediction.
 */
const FEMA_LAYER_URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query";

export async function queryFemaFloodLayer({ latitude, longitude }, fetchImpl = fetch) {
  const lat = Number(latitude), lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error("Valid latitude and longitude are required.");
  }
  const params = new URLSearchParams({
    f: "json", where: "1=1", geometry: lon + "," + lat,
    geometryType: "esriGeometryPoint", inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "FLD_ZONE,SFHA_TF,ZONE_SUBTY,DFIRM_ID",
    returnGeometry: "false", resultRecordCount: "10"
  });
  const response = await fetchImpl(FEMA_LAYER_URL + "?" + params);
  if (!response.ok) throw new Error("FEMA service unavailable (HTTP " + response.status + ").");
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message || "FEMA returned an error.");
  return {
    sourceName: "FEMA National Flood Hazard Layer", sourceUrl: FEMA_LAYER_URL,
    layer: 28, retrievedAt: new Date().toISOString(),
    geographicResolution: "Point intersection; not parcel-level confirmation",
    status: "estimated",
    features: (payload.features || []).map(({ attributes = {} }) => ({
      floodZone: attributes.FLD_ZONE ?? null,
      specialFloodHazardArea: attributes.SFHA_TF ?? null,
      zoneSubtype: attributes.ZONE_SUBTY ?? null,
      mapIdentifier: attributes.DFIRM_ID ?? null
    })),
    limitations: [
      "A geocoded point may not match the parcel or building footprint.",
      "No returned polygon does not mean zero flood risk.",
      "Confirm the result on FEMA's official map and with property documentation."
    ]
  };
}
