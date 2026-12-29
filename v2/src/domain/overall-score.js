/**
 * CoastalScore: our own screening method, 0 to 100, higher is better.
 * Not an official rating. Without the flood zone and the storm damage figure, no score is shown.
 */
const WEIGHTS = { flood: 40, storm: 30, sea: 30 };
const FINANCE_SHARE = 0.4;

const stormPoints = (loss) => loss < 50 ? 90 : loss < 150 ? 70 : loss < 300 ? 50 : loss < 600 ? 30 : 10;

function seaPoints(seaLevel) {
  if (seaLevel?.result === "dry") return 90;
  if (seaLevel?.result === "water") return seaLevel.feet >= 6 ? 60 : seaLevel.feet >= 4 ? 40 : 15;
  return null; // inconclusive is unknown, never "safe"
}

const known = (value) => typeof value === "number" && Number.isFinite(value);

export function calculateOverallScore({ floodRisk, annualLossPer100k, seaLevel, financialRisk }) {
  const points = {
    flood: known(floodRisk) ? 100 - floodRisk : null,
    storm: known(annualLossPer100k) ? stormPoints(annualLossPer100k) : null,
    sea: seaPoints(seaLevel),
    finance: known(financialRisk) ? 100 - financialRisk : null
  };
  if (points.flood === null || points.storm === null) return { score: null, label: "Not enough data for a score", points };
  const used = Object.keys(WEIGHTS).filter((key) => points[key] !== null);
  const climate = used.reduce((sum, key) => sum + points[key] * WEIGHTS[key], 0) / used.reduce((sum, key) => sum + WEIGHTS[key], 0);
  const score = Math.round(points.finance === null ? climate : climate * (1 - FINANCE_SHARE) + points.finance * FINANCE_SHARE);
  const label = score >= 70 ? "Rather favourable" : score >= 45 ? "To watch carefully" : "Serious points of concern";
  return { score, label, points };
}
