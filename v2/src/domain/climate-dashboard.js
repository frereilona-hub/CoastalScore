/**
 * Presentation-ready climate evidence summaries.
 * This module deliberately separates live operational alerts from long-term hazards.
 */
function getRecord(records, metric) {
  return Array.isArray(records) ? records.find((item) => item?.metric === metric) || null : null;
}
function stateOf(record) {
  if (!record) return "not_assessed";
  return record.status || "not_assessed";
}
function reasonOf(record, fallback) {
  return record?.limitations?.[0] || fallback;
}
export function buildClimateDashboard(records = []) {
  const flood = getRecord(records, "fema_nfhl_point_lookup");
  const alerts = getRecord(records, "nws_active_hazard_alerts");
  const floodValue = flood?.value || null;
  let floodDetail = reasonOf(flood, "Confirm the property pin to request a FEMA point lookup.");
  if (flood && ["verified", "estimated"].includes(flood.status)) {
    floodDetail = floodValue?.floodZone
      ? "Mapped flood zone: " + floodValue.floodZone + (floodValue.sfha ? " · Special Flood Hazard Area flag: " + floodValue.sfha : "")
      : "No mapped feature intersected this point. This does not establish that the property has no flood risk.";
  }
  const alertValue = alerts?.value || null;
  let alertDetail = reasonOf(alerts, "Confirm a property location to retrieve current official alerts for its forecast zone.");
  if (alerts && ["verified", "estimated"].includes(alerts.status)) {
    alertDetail = alertValue.count === 0
      ? "No active NWS alerts were returned for forecast zone " + alertValue.zoneId + " at the time checked. No alert does not mean no climate risk."
      : alertValue.count + " active alert(s) in NWS forecast zone " + alertValue.zoneId + ". Review the alert details below.";
  }
  return {
    score: null,
    scoreStatus: "not_calculated",
    flood: { status: stateOf(flood), detail: floodDetail, source: flood?.source || "FEMA NFHL", observedAt: flood?.observedAt || null, record: flood },
    alerts: { status: stateOf(alerts), detail: alertDetail, source: alerts?.source || "NOAA National Weather Service", observedAt: alerts?.observedAt || null, count: alertValue?.count ?? null, zoneId: alertValue?.zoneId || null, items: Array.isArray(alertValue?.alerts) ? alertValue.alerts : [], record: alerts },
    wind: { status: "not_assessed", detail: "Historical tropical cyclone and wind climatology is not connected yet. Current weather alerts are shown separately." },
    heat: { status: "not_assessed", detail: "Historical extreme-heat observations and climate normals are not connected yet." },
    coastal: { status: "not_assessed", detail: "NOAA Sea Level Rise Viewer offers screening maps. CoastalScore has not yet performed a validated point-level inundation analysis." },
    explanation: "Evidence availability is not hazard severity. No composite Climate Risk Score is calculated."
  };
}
