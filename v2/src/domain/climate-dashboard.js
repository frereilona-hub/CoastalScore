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
const AREA_NOTE = "Area average (Census tract), FEMA.";
const perYear = (value) => value === 0 ? "0" : value >= 1 ? value.toFixed(1) : value.toFixed(2);
const dollars = (value) => "$" + (value > 0 && value < 1 ? "<1" : Math.round(value));
function hazardParts(item, events) {
  const parts = [];
  if (item.eventsPerYear !== null) parts.push(events, " " + perYear(item.eventsPerYear) + ". ");
  if (item.lossPer100k >= 1) parts.push("Expected building damage per year, per $100,000 of building:", " " + dollars(item.lossPer100k) + ". ");
  return [...parts, AREA_NOTE];
}
// Returned in pieces so that the interface can translate each one.
function seaLevelParts({ elevationFt, seaLevel }) {
  const parts = elevationFt === null ? [] : ["Ground elevation:", " " + elevationFt.toFixed(1) + " ft. "];
  if (seaLevel.result === "water") parts.push("NOAA shows water here with sea-level rise of", " " + seaLevel.feet + " ft.");
  else if (seaLevel.result === "dry") parts.push("NOAA shows no water here with sea-level rise up to", " " + seaLevel.feet + " ft.");
  else parts.push("The NOAA map is inconclusive here: check the official viewer.");
  return parts;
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
    if (floodValue?.parcelZones?.length > 1) floodDetail += " · Zones found on the parcel: " + floodValue.parcelZones.join(", ");
    if (floodValue?.parcelPoints === 0) floodDetail += " · Only the pin could be checked, not the rest of the parcel.";
  }
  const alertValue = alerts?.value || null;
  let alertDetail = reasonOf(alerts, "Confirm a property location to retrieve current official alerts for its forecast zone.");
  if (alerts && ["verified", "estimated"].includes(alerts.status)) {
    alertDetail = alertValue.count === 0
      ? "No active NWS alerts were returned for forecast zone " + alertValue.zoneId + " at the time checked. No alert does not mean no climate risk."
      : alertValue.count + " active alert(s) in NWS forecast zone " + alertValue.zoneId + ". Review the alert details below.";
  }
  const index = getRecord(records, "fema_national_risk_index");
  const coast = getRecord(records, "coastal_elevation_sea_level");
  const hazard = (name, events, missing) => {
    if (!index) return { status: "not_assessed", detail: missing };
    if (!index.value) return { status: index.status, detail: reasonOf(index, missing) };
    const item = index.value[name];
    if (!item) return { status: "unavailable", detail: "FEMA has no figure for this hazard in this area." };
    return { status: index.status, detail: hazardParts(item, events) };
  };
  const losses = [index?.value?.hurricane?.lossPer100k, index?.value?.coastal?.lossPer100k];
  // Without the hurricane figure a total would look falsely low.
  const annualLossPer100k = typeof losses[0] === "number" ? losses[0] + (losses[1] || 0) : null;
  const coastalParts = coast?.value ? seaLevelParts(coast.value) : [];
  const coastalIndex = hazard("coastal", "Coastal floods per year:", "");
  if (index?.value?.coastal) coastalParts.push(...(coastalParts.length ? [" "] : []), ...coastalIndex.detail);
  return {
    score: null,
    scoreStatus: "not_calculated",
    flood: { status: stateOf(flood), detail: floodDetail, source: flood?.source || "FEMA NFHL", observedAt: flood?.observedAt || null, record: flood },
    alerts: { status: stateOf(alerts), detail: alertDetail, source: alerts?.source || "NOAA National Weather Service", observedAt: alerts?.observedAt || null, count: alertValue?.count ?? null, zoneId: alertValue?.zoneId || null, items: Array.isArray(alertValue?.alerts) ? alertValue.alerts : [], record: alerts },
    wind: hazard("hurricane", "Hurricanes affecting the area per year:", "Confirm the property pin to load FEMA hurricane data."),
    heat: hazard("heat", "Heat waves per year:", "Confirm the property pin to load FEMA heat data."),
    coastal: coastalParts.length
      ? { status: "estimated", detail: coastalParts }
      : { status: stateOf(coast), detail: reasonOf(coast, "Confirm the property pin to load elevation and sea-level data.") },
    annualLossPer100k,
    explanation: "Evidence availability is not hazard severity. No composite Climate Risk Score is calculated."
  };
}
