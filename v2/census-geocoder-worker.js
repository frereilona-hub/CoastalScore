/**
 * Restricted relay for the U.S. Census Bureau Geocoder.
 * Not a general-purpose/open proxy.
 */
const ALLOWED_ORIGINS = new Set([
  "https://frereilona-hub.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);
const HOST = "geocoding.geo.census.gov";
const PATH = "/geocoder/locations/onelineaddress";

function cors(origin) {
  const h = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(origin) }
  });
}
function validateTarget(raw) {
  if (!raw || raw.length > 2000) throw new Error("Missing or oversized Census target URL.");
  const target = new URL(raw);
  if (target.protocol !== "https:" || target.hostname !== HOST || target.pathname !== PATH ||
      target.username || target.password || target.port) {
    throw new Error("Only the official Census Geocoder endpoint is allowed.");
  }
  const keys = [...target.searchParams.keys()];
  if (keys.some(k => !["address", "benchmark", "format"].includes(k)) ||
      target.searchParams.get("benchmark") !== "Public_AR_Current" ||
      target.searchParams.get("format") !== "json" ||
      !target.searchParams.get("address") || target.searchParams.get("address").length > 300) {
    throw new Error("Invalid Census Geocoder query parameters.");
  }
  return target;
}
export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, origin);
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
    let target;
    try {
      target = validateTarget(new URL(request.url).searchParams.get("target"));
    } catch (error) {
      return json({ error: error.message || "Invalid target URL." }, 400, origin);
    }
    try {
      const upstream = await fetch(target.toString(), {
        headers: { "Accept": "application/json" },
        signal: AbortSignal.timeout(15000)
      });
      if (!upstream.ok) return json({ error: "Census Geocoder returned HTTP " + upstream.status }, 502, origin);
      let parsed;
      try { parsed = await upstream.json(); }
      catch { return json({ error: "Census Geocoder returned invalid JSON." }, 502, origin); }
      return json(parsed, 200, origin);
    } catch (error) {
      return json({ error: error?.message || "Census Geocoder request failed." }, 502, origin);
    }
  }
};
