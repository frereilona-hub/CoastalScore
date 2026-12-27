/**
 * Restricted server-side relay for NOAA/National Weather Service active alerts.
 * Deploy as a Cloudflare Worker and set CONTACT_EMAIL to a real monitored address.
 */
const ALLOWED_ORIGINS = new Set([
  "https://frereilona-hub.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);
const API = "https://api.weather.gov";
function cors(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60", ...cors(origin) }
  });
}
function coordinates(url) {
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error("Provide valid decimal lat and lon query parameters.");
  }
  return { lat, lon };
}
async function getJson(url, userAgent) {
  const response = await fetch(url, {
    headers: { "Accept": "application/geo+json, application/ld+json, application/json", "User-Agent": userAgent },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("NWS API returned HTTP " + response.status);
  return response.json();
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors(origin) });
    }
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, origin);
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
    let point;
    try { point = coordinates(new URL(request.url)); }
    catch (error) { return json({ error: error.message }, 400, origin); }
    const contact = String(env.CONTACT_EMAIL || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
      return json({ error: "Set a valid CONTACT_EMAIL Worker environment variable before enabling NWS requests." }, 503, origin);
    }
    const userAgent = "CoastalScore/0.1 (contact: " + contact + ")";
    try {
      const pointUrl = API + "/points/" + point.lat + "," + point.lon;
      const pointData = await getJson(pointUrl, userAgent);
      const zoneUrl = pointData?.properties?.forecastZone;
      const zoneId = typeof zoneUrl === "string" ? zoneUrl.split("/").filter(Boolean).pop() : "";
      if (!zoneId) throw new Error("NWS point response did not include a forecast zone.");
      const alertsUrl = new URL(API + "/alerts/active");
      alertsUrl.searchParams.set("zone", zoneId);
      const alertData = await getJson(alertsUrl.toString(), userAgent);
      const alerts = (Array.isArray(alertData?.features) ? alertData.features : []).map(feature => {
        const p = feature?.properties || {};
        return {
          id: feature.id || p.id || null, event: p.event || null,
          severity: p.severity || null, certainty: p.certainty || null,
          urgency: p.urgency || null, headline: p.headline || null,
          description: p.description || null, effective: p.effective || null,
          expires: p.expires || null, senderName: p.senderName || null
        };
      });
      return json({
        source: "NOAA National Weather Service API",
        queriedAt: new Date().toISOString(),
        coordinates: point,
        forecastZone: zoneId,
        alerts
      }, 200, origin);
    } catch (error) {
      return json({ error: error?.message || "NWS alert lookup failed." }, 502, origin);
    }
  }
};
