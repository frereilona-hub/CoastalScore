/**
 * Restricted relay for the U.S. Census Bureau geocoder and ACS API.
 * Deploy as a Cloudflare Worker separate from the FEMA relay.
 * Required variable: ALLOWED_ORIGIN=https://frereilona-hub.github.io
 * Only two exact Census endpoints and narrowly allowlisted parameters are reachable.
 */
const GEOCODER_HOST = "geocoding.geo.census.gov";
const ACS_HOST = "api.census.gov";
const MAX_ADDRESS_LENGTH = 300;
const ACS_VARIABLES = new Set(["NAME","B01003_001E","B01003_001M","B19013_001E","B19013_001M","B25001_001E","B25001_001M","B25002_001E","B25002_001M","B25002_003E","B25002_003M","B25064_001E","B25064_001M","B15003_001E","B15003_001M","B15003_022E","B15003_022M","B15003_023E","B15003_023M","B15003_024E","B15003_024M","B15003_025E","B15003_025M"]);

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
  if (!rawTarget || rawTarget.length > 3000) throw new Error("Missing or oversized Census target URL.");
  const target = new URL(rawTarget);
  if (target.protocol !== "https:" || target.port || target.username || target.password || target.hash) {
    throw new Error("Only approved HTTPS Census endpoints are allowed.");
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
  if (target.hostname === ACS_HOST && target.pathname === "/data/2024/acs/acs5") {
    if ([...params.keys()].length !== 3 || ["get","for","in"].some((key) => params.getAll(key).length !== 1) ||
        [...params.keys()].some((key) => !["get","for","in"].includes(key))) throw new Error("Unexpected ACS parameters.");
    const vars = (params.get("get") || "").split(",");
    if (vars.length !== ACS_VARIABLES.size || vars.some((v) => !ACS_VARIABLES.has(v)) || new Set(vars).size !== vars.length) {
      throw new Error("Unsupported ACS variables.");
    }
    const tractMatch = /^tract:(\d{6})$/.exec(params.get("for") || "");
    const inMatch = /^state:(\d{2}) county:(\d{3})$/.exec(params.get("in") || "");
    if (!tractMatch || !inMatch) throw new Error("Only one Census tract query is allowed.");
    return { target, type: "ACS" };
  }
  throw new Error("Only the approved Census geocoder and 2024 ACS tract endpoints are allowed.");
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
    if (checked.type === "ACS") {
      const apiKey = String(env.CENSUS_API_KEY || "").trim();
      if (!apiKey) return json({ error: "CENSUS_API_KEY secret is not configured on this Worker." }, 503, origin, allowedOrigin);
      checked.target.searchParams.set("key", apiKey);
    }
    try {
      const upstream = await fetch(checked.target.toString(), {
        headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(12000)
      });
      if (!upstream.ok) return json({ error: `Census ${checked.type} returned HTTP ${upstream.status}.` }, 502, origin, allowedOrigin);
      const payload = await upstream.json();
      const valid = checked.type === "geocoder"
        ? payload && typeof payload === "object" && Array.isArray(payload.result?.addressMatches)
        : Array.isArray(payload) && Array.isArray(payload[0]) && Array.isArray(payload[1]);
      if (!valid) return json({ error: "Census returned an unexpected response." }, 502, origin, allowedOrigin);
      return json(payload, 200, origin, allowedOrigin);
    } catch (error) {
      return json({ error: error?.message || "Census upstream request failed." }, 502, origin, allowedOrigin);
    }
  }
};
