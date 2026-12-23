/**
 * Restricted relay for the U.S. Census Bureau geocoder.
 *
 * Deploy as a separate Cloudflare Worker from the FEMA relay.
 * Required Worker variable: ALLOWED_ORIGIN=https://frereilona-hub.github.io
 * Only the exact Census geocoder endpoint is reachable; this is not an open proxy.
 */
const CENSUS_HOST = "geocoding.geo.census.gov";
const CENSUS_PATH = "/geocoder/locations/onelineaddress";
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
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin, allowedOrigin)
    }
  });
}

function validateTarget(rawTarget) {
  if (!rawTarget || rawTarget.length > 2000) throw new Error("Missing or oversized Census target URL.");
  const target = new URL(rawTarget);
  if (target.protocol !== "https:" || target.hostname !== CENSUS_HOST ||
      target.pathname !== CENSUS_PATH || target.port || target.username || target.password || target.hash) {
    throw new Error("Only the official Census address geocoder endpoint is allowed.");
  }
  const params = target.searchParams;
  if ([...params.keys()].length !== 3 ||
      ["address", "benchmark", "format"].some((key) => params.getAll(key).length !== 1)) {
    throw new Error("Census geocoder parameters must be present exactly once.");
  }
  const address = params.get("address") || "";
  if (address.trim().length < 6 || address.length > MAX_ADDRESS_LENGTH) {
    throw new Error("Provide a complete U.S. street address (maximum 300 characters).");
  }
  if (params.get("benchmark") !== "Public_AR_Current" || params.get("format") !== "json") {
    throw new Error("Unsupported Census geocoder parameters.");
  }
  if ([...params.keys()].some((key) => !["address", "benchmark", "format"].includes(key))) {
    throw new Error("Unexpected Census geocoder parameter.");
  }
  return target;
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = String(env.ALLOWED_ORIGIN || "").trim();

    if (request.method === "OPTIONS") {
      if (!allowedOrigin || origin !== allowedOrigin) {
        return new Response(null, { status: 403, headers: corsHeaders(origin, allowedOrigin) });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin, allowedOrigin) });
    }
    if (request.method !== "GET") {
      return json({ error: "Method not allowed." }, 405, origin, allowedOrigin);
    }
    if (origin && (!allowedOrigin || origin !== allowedOrigin)) {
      return json({ error: "Origin not allowed." }, 403, origin, allowedOrigin);
    }

    let target;
    try {
      target = validateTarget(requestUrl.searchParams.get("target"));
    } catch (error) {
      return json({ error: error.message }, 400, origin, allowedOrigin);
    }

    try {
      const upstream = await fetch(target.toString(), {
        headers: { "Accept": "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(12000)
      });
      if (!upstream.ok) {
        return json({ error: `Census geocoder returned HTTP ${upstream.status}.` },
          502, origin, allowedOrigin);
      }
      const payload = await upstream.json();
      if (!payload || typeof payload !== "object" || !payload.result ||
          !Array.isArray(payload.result.addressMatches)) {
        return json({ error: "Census geocoder returned an unexpected response." },
          502, origin, allowedOrigin);
      }
      return json(payload, 200, origin, allowedOrigin);
    } catch (error) {
      return json({ error: error?.message || "Census upstream request failed." },
        502, origin, allowedOrigin);
    }
  }
};
