/**
 * Prototype address lookup adapter using Nominatim.
 * Production use should move this request behind a backend/proxy and
 * comply with the provider's usage policy.
 */
export async function geocodeFloridaAddress(address, fetchImpl = fetch) {
  const query = String(address ?? "").trim().replace(/\s+/g, " ");
  if (!query) throw new Error("Enter a property address.");
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({
    q: query, format: "jsonv2", limit: "1", countrycodes: "us"
  }).toString();
  const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Address lookup unavailable (HTTP " + response.status + ").");
  const results = await response.json();
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error("Address not found. Include street, city, Florida and ZIP code.");
  }
  const match = results[0];
  const latitude = Number(match.lat), longitude = Number(match.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("The address provider returned invalid coordinates.");
  }
  return {
    displayAddress: match.display_name || query, latitude, longitude,
    provider: "OpenStreetMap Nominatim", matchType: match.type ?? null,
    status: "estimated",
    limitations: ["Geocoding is not proof of parcel identity or building-footprint match."]
  };
}
