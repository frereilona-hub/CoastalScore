/**
 * CoastalScore V2 financial domain.
 * Deterministic calculations from user-entered assumptions only.
 * No live rent, insurance, tax or market data is inferred here.
 */
export function calculateOperatingScenario(input) {
  const fields = {
    price: input.price, monthlyRent: input.monthlyRent, insurance: input.insurance,
    tax: input.tax, maintenance: input.maintenance, vacancyPct: input.vacancyPct
  };
  const errors = [];
  const values = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (raw === "" || raw === null || raw === undefined || !Number.isFinite(Number(raw))) {
      errors.push(key + ":missing_or_invalid");
    } else {
      values[key] = Number(raw);
    }
  }
  if (errors.length) return { ok: false, errors };
  if (values.price <= 0) errors.push("price:must_be_positive");
  for (const key of ["monthlyRent", "insurance", "tax", "maintenance"]) {
    if (values[key] < 0) errors.push(key + ":must_be_non_negative");
  }
  if (values.vacancyPct < 0 || values.vacancyPct > 100) errors.push("vacancyPct:out_of_range");
  if (errors.length) return { ok: false, errors };

  const grossAnnualRent = values.monthlyRent * 12;
  const effectiveRent = grossAnnualRent * (1 - values.vacancyPct / 100);
  const operatingExpenses = values.insurance + values.tax + values.maintenance;
  const netOperatingIncome = effectiveRent - operatingExpenses;
  const noiYieldPct = (netOperatingIncome / values.price) * 100;
  const stressEffectiveRent = grossAnnualRent * 0.9 *
    (1 - Math.min(100, values.vacancyPct + 5) / 100);
  const stressOperatingExpenses = values.insurance * 1.25 +
    values.tax * 1.15 + values.maintenance * 1.15;
  const stressNOI = stressEffectiveRent - stressOperatingExpenses;

  return {
    ok: true,
    grossAnnualRent,
    effectiveRent,
    operatingExpenses,
    netOperatingIncome,
    noiYieldPct,
    stress: {
      effectiveRent: stressEffectiveRent,
      operatingExpenses: stressOperatingExpenses,
      netOperatingIncome: stressNOI,
      noiYieldPct: (stressNOI / values.price) * 100
    },
    resilience: netOperatingIncome >= 0 && stressNOI >= 0
      ? "resilient"
      : netOperatingIncome >= 0 ? "sensitive" : "negative",
    assumptions: values,
    exclusions: ["financing", "acquisition costs", "income tax", "HOA", "unentered expenses"]
  };
}
