/**
 * Census coordinates sit on the street centerline, where the parcel lookup finds
 * nothing and the FEMA zone can differ from the building's. Miami-Dade publishes
 * one official point per property address, so use it when the county has a match.
 */
const ADDRESS_LAYER = "https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/0/query";
const SEARCH_RADIUS_DEGREES = 0.004; // about 400 m: the same street name exists in several cities

// The county writes "111 NW 1 ST" where the Census writes "111 NW 1ST ST, MIAMI, FL, 33128".
export function toCountyAddress(matchedAddress) {
  return String(matchedAddress || "").split(",")[0].trim().toUpperCase().replace(/\b(\d+)(ST|ND|RD|TH)\b/g, "$1");
}

export async function refineMiamiDadeLocation(geocode, fetchImpl = fetch) {
  const { latitude, longitude } = geocode?.coordinates || {};
  const inCounty = latitude > 25.1 && latitude < 26 && longitude > -80.9 && longitude < -80;
  const address = toCountyAddress(geocode?.matchedAddress);
  if (!inCounty || !/^\d+ [A-Z0-9 .'-]+$/.test(address)) return null;
  const url = new URL(ADDRESS_LAYER);
  const r = SEARCH_RADIUS_DEGREES;
  url.search = new URLSearchParams({
    where: `TRUE_SITE_ADDR LIKE '${address.replace(/'/g, "''")}%'`,
    geometry: [longitude - r, latitude - r, longitude + r, latitude + r].join(","),
    geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
    outFields: "TRUE_SITE_ADDR", outSR: "4326", resultRecordCount: "50", f: "json"
  });
  const response = await fetchImpl(url.toString());
  if (!response.ok) return null;
  const features = (await response.json())?.features || [];
  const site = (feature) => String(feature?.attributes?.TRUE_SITE_ADDR || "").trim().toUpperCase();
  // Condo units repeat the building address followed by the unit number.
  const match = features.find((f) => site(f) === address) || features.find((f) => site(f).startsWith(address + " ") && /\d|^UNIT|^[A-Z]$/.test(site(f).slice(address.length + 1)));
  const x = match?.geometry?.x, y = match?.geometry?.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    ...geocode,
    coordinates: { latitude: y, longitude: x },
    source: "Miami-Dade Property Appraiser",
    sourceUrl: "https://www.miamidadepa.gov/",
    matchType: "county_property_point",
    limitations: ["The pin is the county's point for this property address, not a survey. Confirm it on the map."]
  };
}
