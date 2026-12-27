/**
 * National Weather Service (NOAA) operational alert adapter.
 *
 * This adapter reports currently active NWS alerts for a point. It is not a
 * historical hurricane climatology dataset and must not be used as a climate
 * risk score. NWS API point metadata is used to discover the forecast zone.
 */
import { createEvidenceRecord, EvidenceStatus } from "./quality.js";

const NWS_ROOT = "https://api.weather.gov";
const SOURCE = "NOAA National Weather Service API";

function validCoordinates(latitude, longitude) {
  const lat = Number(latitude), lon = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error("Valid decimal latitude and longitude are required");
  }
  return { lat, lon };
}

async function getJson(url, fetchImpl, userAgent) {
  const response = await fetchImpl(url, {
    headers: { Accept: "application/geo+json, application/ld+json, application/json",
      "User-Agent": userAgent }
  });
  if (!response.ok) throw new Error(`NWS API returned HTTP ${response.status}`);
  return response.json();
}

export async function lookupActiveNwsAlerts({
  latitude, longitude, fetchImpl = fetch,
  userAgent = ""
}) {
  let coordinates;
  try {
    coordinates = validCoordinates(latitude, longitude);
    if (!userAgent || /configure-before-production|real contact information to be configured/i.test(userAgent)) {
      return unavailable("Configure a real project contact in the NWS User-Agent before requesting live alerts.");
    }
  } catch (error) {
    return unavailable(error.message);
  }

  try {
    const pointUrl = `${NWS_ROOT}/points/${coordinates.lat},${coordinates.lon}`;
    const point = await getJson(pointUrl, fetchImpl, userAgent);
    const zoneUrl = point?.properties?.forecastZone;
    if (!zoneUrl || typeof zoneUrl !== "string") {
      return unavailable("NWS point response did not include a forecast zone.");
    }

    const zoneId = zoneUrl.split("/").filter(Boolean).pop();
    if (!zoneId) return unavailable("NWS forecast zone identifier is missing.");

    const alertsUrl = new URL(`${NWS_ROOT}/alerts/active`);
    alertsUrl.searchParams.set("zone", zoneId);
    const alertData = await getJson(alertsUrl.toString(), fetchImpl, userAgent);
    const features = Array.isArray(alertData?.features) ? alertData.features : [];
    const alerts = features.map((feature) => {
      const p = feature?.properties || {};
      return {
        id: feature.id || p.id || null,
        event: p.event || null,
        severity: p.severity || null,
        certainty: p.certainty || null,
        urgency: p.urgency || null,
        headline: p.headline || null,
        description: p.description || null,
        effective: p.effective || null,
        expires: p.expires || null,
        senderName: p.senderName || null
      };
    });

    return createEvidenceRecord({
      metric: "nws_active_hazard_alerts",
      value: { zoneId, count: alerts.length, alerts },
      unit: "active alerts in NWS forecast zone",
      status: EvidenceStatus.VERIFIED,
      source: SOURCE,
      sourceUrl: alertsUrl.toString(),
      observedAt: new Date().toISOString(),
      collectedAt: new Date().toISOString(),
      geography: { latitude: coordinates.lat, longitude: coordinates.lon, forecastZone: zoneId },
      method: "NWS point metadata followed by active alerts query for the returned forecast zone",
      limitations: [
        "Operational alerts are time-sensitive and are not a historical climate-risk measure.",
        "Alerts apply to the NWS forecast zone, not necessarily to the exact parcel or building.",
        "No active alert does not mean that a location has no flood, wind, heat or coastal risk.",
        "This feed does not replace FEMA flood maps, NOAA historical datasets or local emergency guidance."
      ]
    });
  } catch (error) {
    return unavailable(error?.message || "NWS alert lookup failed.");
  }
}

function unavailable(reason) {
  return createEvidenceRecord({
    metric: "nws_active_hazard_alerts",
    status: EvidenceStatus.UNAVAILABLE,
    limitations: [reason, "No hazard score is inferred from missing alert data."]
  });
}
