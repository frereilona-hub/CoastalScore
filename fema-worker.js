/**
 * CoastalScore FEMA proxy — deploy as a Cloudflare Worker.
 * Endpoint: https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/?lat=25.7617&lon=-80.1918
 * This worker only relays public FEMA NFHL layer 28 data; it does not calculate risk.
 */
const ALLOWED_ORIGINS = new Set([
  "https://frereilona-hub.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);
const FEMA_QUERIES = [
  "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query",
  "https://hazards.fema.gov/gis/nfhl/rest/services/public/NFHL/MapServer/28/query"
];

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "https://frereilona-hub.github.io";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", ...corsHeaders(origin) }
  });
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, origin);
    const lat = Number(url.searchParams.get("lat"));
    const lon = Number(url.searchParams.get("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return json({ error: "Provide valid decimal lat and lon query parameters." }, 400, origin);
    }
    const params = new URLSearchParams({
      f: "json",
      where: "1=1",
      geometry: JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "FLD_ZONE,SFHA_TF,ZONE_SUBTY,DFIRM_ID",
      returnGeometry: "false",
      resultRecordCount: "10"
    });
    const upstreamErrors = [];
    for (const endpoint of FEMA_QUERIES) {
      try {
        const upstream = await fetch(endpoint + "?" + params.toString(), {
          headers: { "Accept": "application/json", "User-Agent": "CoastalScore/1.0 (FEMA NFHL screening)" },
          signal: AbortSignal.timeout(20000)
        });
        if (!upstream.ok) {
          upstreamErrors.push(new URL(endpoint).pathname + " returned HTTP " + upstream.status);
          continue;
        }
        const data = await upstream.json();
        if (data.error) {
          upstreamErrors.push(data.error.message || "FEMA service returned an error");
          continue;
        }
        return json({
          source: "FEMA National Flood Hazard Layer",
          layer: 28,
          queriedAt: new Date().toISOString(),
          coordinates: { lat, lon },
          features: Array.isArray(data.features) ? data.features : [],
          exceededTransferLimit: Boolean(data.exceededTransferLimit)
        }, 200, origin);
      } catch (error) {
        upstreamErrors.push((error && error.message) ? error.message : "upstream request failed");
      }
    }
    return json({ error: "All FEMA NFHL endpoints failed: " + upstreamErrors.join(" | ") }, 502, origin);
  }
};
