/** Deterministic operating scenario. Inputs are user assumptions, not market data. */
export function calculateOperatingScenario(input) {
  const number = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const price = number(input.price);
  const monthlyRent = number(input.monthlyRent);
  const insurance = number(input.insurance);
  const tax = number(input.tax);
  const maintenance = number(input.maintenance);
  const vacancyPct = Math.min(100, number(input.vacancyPct));
  const grossAnnualRent = monthlyRent * 12;
  const effectiveRent = grossAnnualRent * (1 - vacancyPct / 100);
  const operatingExpenses = insurance + tax + maintenance;
  const netOperatingIncome = effectiveRent - operatingExpenses;
  return {
    grossAnnualRent,
    effectiveRent,
    operatingExpenses,
    netOperatingIncome,
    noiYieldPct: price > 0 ? (netOperatingIncome / price) * 100 : null,
    assumptions: { price, monthlyRent, insurance, tax, maintenance, vacancyPct },
    exclusions: ["financing", "acquisition costs", "income tax", "HOA", "unentered expenses"]
  };
}
