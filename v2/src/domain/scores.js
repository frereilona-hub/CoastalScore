/**
 * Transparent screening scores for the V2 pilot.
 * Financial risk is derived only from user-entered assumptions.
 * Climate score is deliberately withheld until multiple climate hazard datasets exist.
 */
export function calculateFinancialRiskScore(scenario) {
  if (!scenario || scenario.ok !== true) return { score: null, status: "not_assessed", explanation: "Complete valid financial assumptions first." };
  let points = 0;
  const drivers = [];
  if (scenario.cashFlowAfterDebtService < 0) { points += 40; drivers.push("Negative annual cash flow after debt service"); }
  else if (scenario.stress.cashFlowAfterDebtService < 0) { points += 25; drivers.push("Cash flow turns negative in the downside scenario"); }
  else { points += 5; drivers.push("Cash flow remains positive in the downside scenario"); }
  if (scenario.cashOnCashPct === null || scenario.cashOnCashPct <= 0) { points += 25; drivers.push("Cash-on-cash return is zero or unavailable"); }
  else if (scenario.cashOnCashPct < 4) { points += 20; drivers.push("Cash-on-cash return is below 4%"); }
  else if (scenario.cashOnCashPct < 8) { points += 12; drivers.push("Cash-on-cash return is between 4% and 8%"); }
  else if (scenario.cashOnCashPct < 12) { points += 6; drivers.push("Cash-on-cash return is between 8% and 12%"); }
  else { points += 2; drivers.push("Cash-on-cash return is at least 12%"); }
  if (scenario.noiYieldPct <= 0) { points += 20; drivers.push("Net operating income is zero or negative"); }
  else if (scenario.noiYieldPct < 3) { points += 15; drivers.push("NOI yield is below 3%"); }
  else if (scenario.noiYieldPct < 5) { points += 10; drivers.push("NOI yield is between 3% and 5%"); }
  else if (scenario.noiYieldPct < 8) { points += 5; drivers.push("NOI yield is between 5% and 8%"); }
  else { points += 2; drivers.push("NOI yield is at least 8%"); }
  if (scenario.rentAboveBreakEvenMonthly !== null && scenario.rentAboveBreakEvenMonthly < 0) { points += 15; drivers.push("Entered rent is below estimated break-even rent"); }
  else { points += 3; drivers.push("Entered rent covers estimated break-even rent"); }
  const score = Math.max(0, Math.min(100, Math.round(points)));
  return { score, status: "screening", label: score >= 70 ? "High modeled risk" : score >= 40 ? "Moderate modeled risk" : "Lower modeled risk", drivers, methodology: "Financial screening v1: cash flow/downside 40 pts, cash-on-cash 25 pts, NOI yield 20 pts, break-even rent 15 pts. Based only on user-entered assumptions; not a forecast." };
}

export function assessFloodScreening(record) {
  if (!record || record.status !== "verified" || record.metric !== "fema_nfhl_point_lookup") return { score: null, status: "not_assessed", label: "Awaiting verified FEMA data", explanation: "A verified FEMA NFHL point result is required." };
  const zone = String(record.value?.floodZone || "").trim().toUpperCase();
  const sfha = String(record.value?.sfha ?? "").trim().toUpperCase();
  const subtype = String(record.value?.zoneSubtype || "");
  if (record.value?.higherOnParcel) return { score: 80, status: "screening", label: "High-risk zone on part of the parcel", zone: record.value.parcelZones[0], explanation: "The pin is outside it, but other points of the parcel are inside. Check where the building stands on the official map." };
  if (!zone) return { score: null, status: "not_assessed", label: "No mapped zone returned", explanation: "No intersecting mapped feature is not proof of no flood risk." };
  if (/^[AV]/.test(zone) || sfha === "T") return { score: 80, status: "screening", label: "Higher mapped flood exposure", zone, explanation: "Mapped FEMA Special Flood Hazard Area indicator. Verify the parcel and current map determination." };
  if (zone === "X" && /0\.2|shaded/i.test(subtype)) return { score: 45, status: "screening", label: "Moderate mapped flood exposure", zone, explanation: "Mapped shaded Zone X indicator; screening only." };
  if (zone === "X") return { score: 20, status: "screening", label: "Lower mapped flood exposure", zone, explanation: "Mapped Zone X at this point; this does not mean zero flood risk." };
  return { score: null, status: "not_assessed", label: "Zone needs review", zone, explanation: "This flood-zone code is not mapped by the pilot scoring rules." };
}
