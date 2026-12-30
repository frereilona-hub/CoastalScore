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

// Our own starting value, not an official figure. It only moves the storm part:
// the year says nothing sure about how high the ground floor is.
const YEAR_ADJUSTMENT = 15;

/** "recent": statewide Florida Building Code (2002). "older": before the post-Andrew codes took hold. */
export function constructionPeriod(yearBuilt) {
  const year = Number(yearBuilt);
  if (!Number.isInteger(year) || year < 1700 || year > new Date().getFullYear() + 5) return null;
  return year >= 2002 ? "recent" : year >= 1995 ? "middle" : "older";
}

function adjustForYear(points, period) {
  const change = period === "recent" ? YEAR_ADJUSTMENT : period === "older" ? -YEAR_ADJUSTMENT : 0;
  return Math.max(0, Math.min(100, points + change));
}

const known = (value) => typeof value === "number" && Number.isFinite(value);

export function calculateOverallScore({ floodRisk, annualLossPer100k, seaLevel, financialRisk, yearBuilt }) {
  const period = constructionPeriod(yearBuilt);
  const points = {
    flood: known(floodRisk) ? 100 - floodRisk : null,
    storm: known(annualLossPer100k) ? adjustForYear(stormPoints(annualLossPer100k), period) : null,
    sea: seaPoints(seaLevel),
    finance: known(financialRisk) ? 100 - financialRisk : null
  };
  if (points.flood === null || points.storm === null) return { score: null, label: "Not enough data for a score", points, period };
  const used = Object.keys(WEIGHTS).filter((key) => points[key] !== null);
  const climate = used.reduce((sum, key) => sum + points[key] * WEIGHTS[key], 0) / used.reduce((sum, key) => sum + WEIGHTS[key], 0);
  const score = Math.round(points.finance === null ? climate : climate * (1 - FINANCE_SHARE) + points.finance * FINANCE_SHARE);
  const label = score >= 70 ? "Rather favourable" : score >= 45 ? "To watch carefully" : "Serious points of concern";
  return { score, label, points, period };
}
