/** How long the extra rent takes to pay for the works. No rise in the property's value is assumed. */
export function renovationPayback({ budget, contingencyPct, currentRent, rentAfter }) {
  const amount = (value) => Math.max(0, Number(value) || 0);
  const total = amount(budget) * (1 + Math.min(100, amount(contingencyPct)) / 100);
  const extraPerYear = (amount(rentAfter) - amount(currentRent)) * 12;
  const reason = !amount(currentRent) ? "missing_rent" : !total ? "missing_budget" : extraPerYear <= 0 ? "no_increase" : null;
  return { total, extraPerYear, reason, years: reason ? null : total / extraPerYear };
}
