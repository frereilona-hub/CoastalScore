/** Public schools around the pin, from the National Center for Education Statistics. Locations only, no ratings. */
const LAYER = "https://services1.arcgis.com/Ua5sjt3LWTPigjyD/arcgis/rest/services/Public_School_Locations_Current/FeatureServer/0/query";
export const SCHOOL_RADIUS_M = 3200; // about 2 miles

function miles(a, b) {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos((a.latitude + b.latitude) / 2 * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.hypot(x, y) * 3958.8;
}

export async function loadNearbySchools(coordinates, fetchImpl = fetch) {
  const url = new URL(LAYER);
  url.search = new URLSearchParams({
    f: "json", where: "1=1", geometry: `${coordinates.longitude},${coordinates.latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
    spatialRel: "esriSpatialRelIntersects", distance: String(SCHOOL_RADIUS_M), units: "esriSRUnit_Meter",
    outFields: "NAME,STREET,CITY,LAT,LON", returnGeometry: "false"
  });
  try {
    const response = await fetchImpl(url.toString());
    const payload = response.ok ? await response.json() : null;
    if (!payload || payload.error || !Array.isArray(payload.features)) return { status: "unavailable", schools: [] };
    const schools = payload.features.map(({ attributes: a }) => ({
      name: String(a.NAME || "").trim(), address: [a.STREET, a.CITY].filter(Boolean).join(", "),
      miles: miles(coordinates, { latitude: Number(a.LAT), longitude: Number(a.LON) })
    })).filter((school) => school.name && Number.isFinite(school.miles)).sort((a, b) => a.miles - b.miles);
    return { status: "found", schools: schools.slice(0, 8) };
  } catch { return { status: "unavailable", schools: [] }; }
}
