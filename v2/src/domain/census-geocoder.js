/**
 * U.S. Census Bureau address geocoder with Census tract lookup.
 * Coordinates are interpolated along TIGER address ranges, not rooftop surveyed.
 */
const CENSUS_ROOT = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";
const SOURCE = "U.S. Census Bureau Geocoding Services";

export function buildCensusGeocoderUrl(address) {
  const value = String(address || "").trim();
  if (value.length < 6) throw new Error("Enter a complete U.S. street address");
  if (value.length > 300) throw new Error("Address is too long");
  const url = new URL(CENSUS_ROOT);
  url.searchParams.set("address", value);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("layers", "Census Tracts");
  url.searchParams.set("format", "json");
  return url.toString();
}

export function normalizeCensusGeocoderResponse(payload, requestedAddress) {
  const matches = payload?.result?.addressMatches;
  if (!Array.isArray(matches)) return unavailable(requestedAddress, "Census response did not contain addressMatches.");
  if (!matches.length) return {
    status: "no_match", requestedAddress, matchedAddress: null, coordinates: null,
    censusTractGeoid: null, tigerLine: null, source: SOURCE,
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
    benchmark: "Public_AR_Current",
    limitations: ["No address match was returned; no neighborhood or climate lookup should run."]
  };
  const match = matches[0];
  const x = Number(match?.coordinates?.x), y = Number(match?.coordinates?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < -180 || x > 180 || y < -90 || y > 90) {
    return unavailable(requestedAddress, "Census match did not contain valid longitude/latitude coordinates.");
  }
  const tracts = match?.geographies?.["Census Tracts"];
  const geoid = Array.isArray(tracts) ? String(tracts[0]?.GEOID || "") : "";
  const validGeoid = /^\d{11}$/.test(geoid) ? geoid : null;
  return {
    status: "matched", requestedAddress, matchedAddress: match.matchedAddress || null,
    coordinates: { latitude: y, longitude: x }, censusTractGeoid: validGeoid,
    censusTractName: validGeoid ? (tracts[0].NAME || null) : null,
    tigerLine: match.tigerLine?.tigerLineId || null, source: SOURCE,
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
    benchmark: payload?.result?.input?.benchmark?.benchmarkName || "Public_AR_Current",
    matchType: "address_range_interpolation",
    limitations: [
      "Census coordinates are interpolated along TIGER address ranges and are not guaranteed rooftop or parcel-centroid coordinates.",
      "Census tract statistics describe a neighborhood area, not this individual property.",
      "Confirm the pin on a map before using it for property-specific screening.",
      "The Census Geocoder covers the United States, Puerto Rico and U.S. Island Areas only."
    ]
  };
}

export async function geocodeUsAddress({ address, proxyUrl, fetchImpl = fetch }) {
  let targetUrl;
  try { targetUrl = buildCensusGeocoderUrl(address); }
  catch (error) { return unavailable(String(address || ""), error.message); }
  const proxy = String(proxyUrl || "").trim();
  if (!proxy) return unavailable(address, "A controlled Census proxy URL is not configured.");
  let endpoint;
  try {
    endpoint = new URL(proxy);
    if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error();
    endpoint.searchParams.set("target", targetUrl);
  } catch { return unavailable(address, "Census proxy URL must be a valid HTTP(S) URL."); }
  try {
    const response = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(address, `Census proxy returned HTTP ${response.status}.`);
    return normalizeCensusGeocoderResponse(await response.json(), address);
  } catch (error) { return unavailable(address, error?.message || "Census geocoding request failed."); }
}

function unavailable(address, reason) {
  return {
    status: "unavailable", requestedAddress: address, matchedAddress: null,
    coordinates: null, censusTractGeoid: null, source: SOURCE,
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
    benchmark: "Public_AR_Current",
    limitations: [reason, "No downstream hazard or neighborhood lookup should run without a valid geocoding result."]
  };
}
