/**
 * NOAA/National Weather Service active-alert adapter.
 * Requests go through the CoastalScore Worker when its URL is configured;
 * otherwise the browser queries the NWS directly. Alerts are operational,
 * not historical climate-risk evidence.
 */
import { createEvidenceRecord, EvidenceStatus } from "./quality.js";

function unavailable(reason) {
  return createEvidenceRecord({
    metric: "nws_active_hazard_alerts",
    status: EvidenceStatus.UNAVAILABLE,
    limitations: [reason, "No hazard score is inferred from missing alert data."]
  });
}

export async function lookupActiveNwsAlerts({
  workerUrl, latitude, longitude, fetchImpl = fetch
}) {
  const lat = Number(latitude), lon = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return unavailable("Valid decimal latitude and longitude are required.");
  }
  const direct = !String(workerUrl || "").trim();
  if (direct && typeof document === "undefined") {
    return unavailable("NWS Worker URL is not configured.");
  }
  try {
    if (direct) return toRecord(await fetchDirect(lat, lon, fetchImpl), lat, lon, "NWS point metadata followed by active alerts query from the browser");
    const url = new URL(String(workerUrl).trim());
    if (url.protocol !== "https:") return unavailable("NWS Worker URL must use HTTPS.");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    const response = await fetchImpl(url.toString(), {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return unavailable("NWS Worker returned HTTP " + response.status + ".");
    const payload = await response.json();
    if (payload?.error) return unavailable(payload.error);
    if (payload?.source !== "NOAA National Weather Service API" ||
        !payload.queriedAt || typeof payload.forecastZone !== "string" ||
        !Array.isArray(payload.alerts)) {
      return unavailable("NWS Worker response did not match the expected data contract.");
    }
    return toRecord(payload, lat, lon, "NWS point metadata followed by active alerts query through a restricted server-side relay");
  } catch (error) {
    return unavailable("The National Weather Service did not answer. Try again later: this does not mean there is no alert.");
  }
}

// api.weather.gov allows browser requests, so no relay is required.
// It redirects coordinates with trailing zeros, hence Number().
async function fetchDirect(lat, lon, fetchImpl) {
  const get = async (target) => {
    const response = await fetchImpl(target, { headers: { Accept: "application/geo+json" } });
    if (!response.ok) throw new Error("NWS returned HTTP " + response.status + ".");
    return response.json();
  };
  const point = await get(`https://api.weather.gov/points/${Number(lat.toFixed(4))},${Number(lon.toFixed(4))}`);
  const zone = String(point?.properties?.forecastZone || "").split("/").pop();
  if (!/^[A-Z]{2}Z\d{3}$/.test(zone)) throw new Error("NWS did not return a forecast zone.");
  const data = await get(`https://api.weather.gov/alerts/active?zone=${zone}`);
  if (!Array.isArray(data?.features)) throw new Error("NWS alert data unavailable.");
  return {
    forecastZone: zone,
    queriedAt: new Date().toISOString(),
    alerts: data.features.map(({ properties: p = {} }) => ({
      event: p.event, severity: p.severity, urgency: p.urgency,
      headline: p.headline, effective: p.effective, expires: p.expires
    }))
  };
}

function toRecord(payload, lat, lon, method) {
    const alertsUrl = new URL("https://api.weather.gov/alerts/active");
    alertsUrl.searchParams.set("zone", payload.forecastZone);
    return createEvidenceRecord({
      metric: "nws_active_hazard_alerts",
      value: {
        zoneId: payload.forecastZone,
        count: payload.alerts.length,
        alerts: payload.alerts
      },
      unit: "active alerts in NWS forecast zone",
      status: EvidenceStatus.VERIFIED,
      source: "NOAA National Weather Service API",
      sourceUrl: alertsUrl.toString(),
      observedAt: payload.queriedAt,
      collectedAt: new Date().toISOString(),
      geography: {
        latitude: Number(payload.coordinates?.lat ?? lat),
        longitude: Number(payload.coordinates?.lon ?? lon),
        forecastZone: payload.forecastZone
      },
      method,
      limitations: [
        "Operational alerts are time-sensitive and are not a historical climate-risk measure.",
        "Alerts apply to the NWS forecast zone, not necessarily to the exact parcel or building.",
        "No active alert does not mean that a location has no flood, wind, heat or coastal risk.",
        "This feed does not replace FEMA flood maps, NOAA historical datasets or local emergency guidance."
      ]
    });
}
