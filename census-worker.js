/**
 * Restricted relay for the U.S. Census Bureau geocoder and Census Reporter ACS data API.
 * Deploy as a Cloudflare Worker separate from the FEMA relay.
 * Required variable: ALLOWED_ORIGIN=https://frereilona-hub.github.io
 * No Census API key or secret is required for Census Reporter requests.
 */
const GEOCODER_HOST = "geocoding.geo.census.gov";
const REPORTER_HOST = "api.censusreporter.org";
const MAX_ADDRESS_LENGTH = 300;

function corsHeaders(origin, allowedOrigin) {
  const headers = { "Vary": "Origin" };
  if (origin && allowedOrigin && origin === allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Accept";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}
function json(data, status, origin, allowedOrigin) {
  return new Response(JSON.stringify(data), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    ...corsHeaders(origin, allowedOrigin)
  }});
}
export function validateTarget(rawTarget) {
  if (!rawTarget || rawTarget.length > 3000) throw new Error("Missing or oversized data target URL.");
  const target = new URL(rawTarget);
  if (target.protocol !== "https:" || target.port || target.username || target.password || target.hash) {
    throw new Error("Only approved HTTPS data endpoints are allowed.");
  }
  const params = target.searchParams;
  if (target.hostname === GEOCODER_HOST && target.pathname === "/geocoder/geographies/onelineaddress") {
    const allowed = ["address","benchmark","vintage","layers","format"];
    if ([...params.keys()].length !== allowed.length || allowed.some((key) => params.getAll(key).length !== 1) ||
        [...params.keys()].some((key) => !allowed.includes(key))) throw new Error("Unexpected geocoder parameters.");
    const address = params.get("address") || "";
    if (address.trim().length < 6 || address.length > MAX_ADDRESS_LENGTH ||
        params.get("benchmark") !== "Public_AR_Current" || params.get("vintage") !== "Current_Current" ||
        params.get("layers") !== "Census Tracts" || params.get("format") !== "json") {
      throw new Error("Unsupported Census geocoder request.");
    }
    return { target, type: "geocoder" };
  }
  if (target.hostname === REPORTER_HOST && target.pathname === "/1.0/data/show/acs2024_5yr") {
    if ([...params.keys()].length !== 2 || ["table_ids","geo_ids"].some((key) => params.getAll(key).length !== 1) ||
        [...params.keys()].some((key) => !["table_ids","geo_ids"].includes(key))) throw new Error("Unexpected neighborhood data parameters.");
    const tables = (params.get("table_ids") || "").split(",");
    const allowedTables = ["B01003","B19013","B25001","B25002","B25064","B15003"];
    if (tables.length !== allowedTables.length || tables.some((table) => !allowedTables.includes(table)) ||
        new Set(tables).size !== tables.length) throw new Error("Unsupported neighborhood tables.");
    if (!/^14000US\\d{11}$/.test(params.get("geo_ids") || "")) throw new Error("Only one Census tract geography is allowed.");
    return { target, type: "neighborhood" };
  }
  throw new Error("Only the approved Census geocoder and 2024 ACS neighborhood endpoints are allowed.");
}
export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url), origin = request.headers.get("Origin") || "";
    const allowedOrigin = String(env.ALLOWED_ORIGIN || "").trim();
    if (request.method === "OPTIONS") {
      if (!allowedOrigin || origin !== allowedOrigin) return new Response(null, { status: 403, headers: corsHeaders(origin, allowedOrigin) });
      return new Response(null, { status: 204, headers: corsHeaders(origin, allowedOrigin) });
    }
    if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, origin, allowedOrigin);
    if (origin && (!allowedOrigin || origin !== allowedOrigin)) return json({ error: "Origin not allowed." }, 403, origin, allowedOrigin);
    let checked;
    try { checked = validateTarget(requestUrl.searchParams.get("target")); }
    catch (error) { return json({ error: error.message }, 400, origin, allowedOrigin); }
    try {
      const upstream = await fetch(checked.target.toString(), {
        headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(12000)
      });
      if (!upstream.ok) return json({ error: `${checked.type} returned HTTP ${upstream.status}.` }, 502, origin, allowedOrigin);
      const payload = await upstream.json();
      const valid = checked.type === "geocoder"
        ? payload && typeof payload === "object" && Array.isArray(payload.result?.addressMatches)
        : payload && typeof payload === "object" && payload.release && payload.data && typeof payload.data === "object";
      if (!valid) return json({ error: "Data provider returned an unexpected response." }, 502, origin, allowedOrigin);
      return json(payload, 200, origin, allowedOrigin);
    } catch (error) {
      return json({ error: error?.message || "Data provider request failed." }, 502, origin, allowedOrigin);
    }
  }
};
