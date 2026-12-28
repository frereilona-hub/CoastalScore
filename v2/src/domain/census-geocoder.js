/**
 * U.S. Census Bureau address geocoder adapter.
 *
 * The Census API does not provide ordinary browser CORS access. Calls must go
 * through a controlled same-origin/server proxy that allowlists the Census host.
 * Census coordinates are address-range interpolations, not rooftop surveys.
 */
const CENSUS_ROOT = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const SOURCE = "U.S. Census Bureau Geocoding Services";
const OSM_SOURCE = "OpenStreetMap";
const PHOTON_SOURCE = "Photon / OpenStreetMap";
let lastPublicGeocoderRequestAt = 0;

export function buildCensusGeocoderUrl(address) {
  const value = String(address || "").trim();
  if (value.length < 6) throw new Error("Enter a complete U.S. street address");
  if (value.length > 300) throw new Error("Address is too long");
  const url = new URL(CENSUS_ROOT);
  url.searchParams.set("address", value);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");
  return url.toString();
}

export function normalizeCensusGeocoderResponse(payload, requestedAddress) {
  const matches = payload?.result?.addressMatches;
  if (!Array.isArray(matches)) {
    return unavailable(requestedAddress, "Census response did not contain addressMatches.");
  }
  if (matches.length === 0) {
    return {
      status: "no_match",
      requestedAddress,
      matchedAddress: null,
      coordinates: null,
      tigerLine: null,
      source: SOURCE,
      sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
      benchmark: "Public_AR_Current",
      limitations: ["No address match was returned; no climate or property lookup should run."]
    };
  }
  const match = matches[0];
  const x = Number(match?.coordinates?.x);
  const y = Number(match?.coordinates?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < -180 || x > 180 || y < -90 || y > 90) {
    return unavailable(requestedAddress, "Census match did not contain valid longitude/latitude coordinates.");
  }
  return {
    status: "matched",
    requestedAddress,
    matchedAddress: match.matchedAddress || null,
    coordinates: { latitude: y, longitude: x },
    tigerLine: match.tigerLine?.tigerLineId || null,
    source: SOURCE,
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
    benchmark: payload?.result?.input?.benchmark?.benchmarkName || "Public_AR_Current",
    matchType: "address_range_interpolation",
    limitations: [
      "Census coordinates are interpolated along TIGER address ranges and are not guaranteed rooftop or parcel-centroid coordinates.",
      "Confirm the pin on a map before using it for property-specific screening.",
      "The Census Geocoder covers the United States, Puerto Rico and U.S. Island Areas only."
    ]
  };
}

export function normalizeOpenStreetMapResponse(payload, requestedAddress) {
  if (!Array.isArray(payload)) {
    return unavailable(requestedAddress, "OpenStreetMap geocoder returned an unexpected response.");
  }
  const match = payload[0];
  if (!match) {
    return {
      status: "no_match",
      requestedAddress,
      matchedAddress: null,
      coordinates: null,
      source: OSM_SOURCE,
      sourceUrl: "https://nominatim.openstreetmap.org/",
      matchType: "openstreetmap_address_match",
      limitations: ["No OpenStreetMap address match was returned; no hazard lookup should run."]
    };
  }
  const latitude = Number(match.lat);
  const longitude = Number(match.lon);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return unavailable(requestedAddress, "OpenStreetMap match did not contain valid coordinates.");
  }
  return {
    status: "matched",
    requestedAddress,
    matchedAddress: match.display_name || requestedAddress,
    coordinates: { latitude, longitude },
    source: OSM_SOURCE,
    sourceUrl: "https://nominatim.openstreetmap.org/",
    matchType: "openstreetmap_address_match",
    limitations: [
      "Pilot geocoding fallback based on OpenStreetMap data; address coverage and rooftop precision vary.",
      "Coordinates are not a parcel boundary or building survey. Confirm the pin on the map.",
      "The public Nominatim service has a strict usage policy and no availability guarantee; it is not suitable for high-volume commercial production."
    ]
  };
}


export function normalizePhotonResponse(payload, requestedAddress) {
  const features = Array.isArray(payload?.features) ? payload.features : [];
  const match = features.find(feature => {
    const props = feature?.properties || {};
    return String(props.countrycode || "").toLowerCase() === "us" ||
      String(props.country || "").toLowerCase() === "united states";
  });
  if (!match) return {
    status: "no_match", requestedAddress, matchedAddress: null, coordinates: null,
    source: PHOTON_SOURCE, sourceUrl: "https://photon.komoot.io/",
    matchType: "openstreetmap_address_match",
    limitations: ["No U.S. address match was returned. Check the street, city, state and ZIP code."]
  };
  const coords = match.geometry?.coordinates || [];
  const longitude = Number(coords[0]), latitude = Number(coords[1]);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return unavailable(requestedAddress, "Map search returned invalid coordinates.");
  }
  const p = match.properties || {};
  const matchedAddress = [
    p.housenumber, p.street, p.name && !p.street ? p.name : null,
    p.city || p.locality || p.district, p.state, p.postcode, p.country
  ].filter(Boolean).join(", ");
  return {
    status: "matched", requestedAddress,
    matchedAddress: matchedAddress || requestedAddress,
    coordinates: { latitude, longitude },
    source: PHOTON_SOURCE, sourceUrl: "https://photon.komoot.io/",
    matchType: "openstreetmap_address_match",
    limitations: [
      "Pilot geocoding uses OpenStreetMap data through Photon; address coverage and rooftop precision vary.",
      "Coordinates are not a parcel boundary or building survey. Confirm the marker on the map.",
      "The public Photon demo service is best-effort and subject to fair-use limits; use a dedicated geocoder before commercial or high-volume operation."
    ]
  };
}

async function geocodeWithPhoton(address, fetchImpl) {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", String(address || "").trim());
  url.searchParams.set("limit", "5");
  url.searchParams.set("lang", "en");
  try {
    const response = await fetchImpl(url.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(address, "Map search returned HTTP " + response.status + ".");
    return normalizePhotonResponse(await response.json(), address);
  } catch (error) {
    return unavailable(address, error?.message || "Map search could not connect.");
  }
}

async function geocodeWithOpenStreetMap(address, fetchImpl) {
  // Nominatim's public service policy requires no more than one request per second.
  const waitMs = Math.max(0, 1000 - (Date.now() - lastPublicGeocoderRequestAt));
  if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
  lastPublicGeocoderRequestAt = Date.now();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("q", String(address || "").trim());
  try {
    const response = await fetchImpl(url.toString(), {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return unavailable(address, `OpenStreetMap geocoder returned HTTP ${response.status}.`);
    return normalizeOpenStreetMapResponse(await response.json(), address);
  } catch (error) {
    return unavailable(address, error?.message || "OpenStreetMap geocoding request failed.");
  }
}

export async function geocodeUsAddress({ address, proxyUrl, fetchImpl = fetch }) {
  try {
    buildCensusGeocoderUrl(address);
  } catch (error) {
    return unavailable(String(address || ""), error.message);
  }
  const proxy = String(proxyUrl || "").trim();
  // This fallback lets the public pilot geocode addresses before its dedicated
  // Census Worker is deployed. It is intentionally not a production-scale service.
  if (!proxy) {
    const photon = await geocodeWithPhoton(address, fetchImpl);
    if (photon.status === "matched") return photon;
    const nominatim = await geocodeWithOpenStreetMap(address, fetchImpl);
    if (nominatim.status === "matched") return nominatim;
    return photon.status === "unavailable" ? nominatim : photon;
  }
  let endpoint;
  try {
    endpoint = new URL(proxy);
    if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error();
    endpoint.searchParams.set("target", buildCensusGeocoderUrl(address));
  } catch {
    return unavailable(address, "Census proxy URL must be a valid HTTP(S) URL.");
  }
  try {
    const response = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(address, `Census proxy returned HTTP ${response.status}.`);
    return normalizeCensusGeocoderResponse(await response.json(), address);
  } catch (error) {
    return unavailable(address, error?.message || "Census geocoding request failed.");
  }
}

function unavailable(address, reason) {
  return {
    status: "unavailable",
    requestedAddress: address,
    matchedAddress: null,
    coordinates: null,
    source: SOURCE,
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/",
    benchmark: "Public_AR_Current",
    limitations: [reason, "No downstream hazard lookup should run without confirmed coordinates."]
  };
}
