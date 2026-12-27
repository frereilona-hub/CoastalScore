/**
 * CoastalScore V2 financial engine.
 * Deterministic calculations from explicit user assumptions only.
 * NOI excludes debt service; cash flow includes debt service.
 */
export function calculateOperatingScenario(input = {}) {
  const defaults = { hoaMonthly: 0, managementFeePct: 0, downPaymentPct: 100, interestRatePct: 0, loanTermYears: 30, closingCostsPct: 0 };
  const fields = {
    price: input.price, monthlyRent: input.monthlyRent, insurance: input.insurance,
    tax: input.tax, maintenance: input.maintenance, vacancyPct: input.vacancyPct,
    hoaMonthly: input.hoaMonthly ?? defaults.hoaMonthly,
    managementFeePct: input.managementFeePct ?? defaults.managementFeePct,
    downPaymentPct: input.downPaymentPct ?? defaults.downPaymentPct,
    interestRatePct: input.interestRatePct ?? defaults.interestRatePct,
    loanTermYears: input.loanTermYears ?? defaults.loanTermYears,
    closingCostsPct: input.closingCostsPct ?? defaults.closingCostsPct
  };
  const errors = [], values = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (raw === "" || raw === null || raw === undefined || !Number.isFinite(Number(raw))) errors.push(key + ":missing_or_invalid");
    else values[key] = Number(raw);
  }
  if (errors.length) return { ok: false, errors };
  if (values.price <= 0) errors.push("price:must_be_positive");
  for (const key of ["monthlyRent", "insurance", "tax", "maintenance", "hoaMonthly"]) {
    if (values[key] < 0) errors.push(key + ":must_be_non_negative");
  }
  for (const key of ["vacancyPct", "managementFeePct", "downPaymentPct"]) {
    if (values[key] < 0 || values[key] > 100) errors.push(key + ":out_of_range");
  }
  if (values.interestRatePct < 0 || values.interestRatePct > 50) errors.push("interestRatePct:out_of_range");
  if (values.loanTermYears < 1 || values.loanTermYears > 40) errors.push("loanTermYears:out_of_range");
  if (values.closingCostsPct < 0 || values.closingCostsPct > 20) errors.push("closingCostsPct:out_of_range");
  if (errors.length) return { ok: false, errors };

  const grossAnnualRent = values.monthlyRent * 12;
  const effectiveRent = grossAnnualRent * (1 - values.vacancyPct / 100);
  const managementExpense = effectiveRent * values.managementFeePct / 100;
  const hoaAnnual = values.hoaMonthly * 12;
  const fixedOperatingExpenses = values.insurance + values.tax + values.maintenance + hoaAnnual;
  const operatingExpenses = fixedOperatingExpenses + managementExpense;
  const netOperatingIncome = effectiveRent - operatingExpenses;

  const loanAmount = values.price * (1 - values.downPaymentPct / 100);
  const downPaymentAmount = values.price - loanAmount;
  const closingCostsAmount = values.price * values.closingCostsPct / 100;
  const cashInvested = downPaymentAmount + closingCostsAmount;
  const paymentCount = Math.round(values.loanTermYears * 12);
  const monthlyRate = values.interestRatePct / 1200;
  const monthlyMortgagePayment = loanAmount === 0 ? 0
    : monthlyRate === 0 ? loanAmount / paymentCount
    : loanAmount * monthlyRate / (1 - Math.pow(1 + monthlyRate, -paymentCount));
  const annualDebtService = monthlyMortgagePayment * 12;
  const cashFlowAfterDebtService = netOperatingIncome - annualDebtService;
  const noiYieldPct = netOperatingIncome / values.price * 100;
  const cashOnCashPct = cashInvested > 0 ? cashFlowAfterDebtService / cashInvested * 100 : null;

  // Rent needed to cover fixed operating costs, then fixed costs plus debt.
  // Management fees are variable with collected rent, as is vacancy loss.
  const rentContributionFactor = 12 * (1 - values.vacancyPct / 100) * (1 - values.managementFeePct / 100);
  const breakEvenOperatingRentMonthly = rentContributionFactor > 0
    ? fixedOperatingExpenses / rentContributionFactor : null;
  const breakEvenRentMonthly = rentContributionFactor > 0
    ? (fixedOperatingExpenses + annualDebtService) / rentContributionFactor : null;

  const stressEffectiveRent = grossAnnualRent * 0.9 * (1 - Math.min(100, values.vacancyPct + 5) / 100);
  const stressManagementExpense = stressEffectiveRent * values.managementFeePct / 100;
  const stressOperatingExpenses = values.insurance * 1.25 + values.tax * 1.15 +
    values.maintenance * 1.15 + hoaAnnual * 1.15 + stressManagementExpense;
  const stressNOI = stressEffectiveRent - stressOperatingExpenses;
  const stressCashFlow = stressNOI - annualDebtService;

  return {
    ok: true, grossAnnualRent, effectiveRent, managementExpense, hoaAnnual,
    fixedOperatingExpenses, operatingExpenses, netOperatingIncome, noiYieldPct, loanAmount,
    downPaymentAmount, closingCostsAmount, cashInvested, monthlyMortgagePayment,
    annualDebtService, cashFlowAfterDebtService, cashOnCashPct,
    breakEvenOperatingRentMonthly, breakEvenRentMonthly,
    rentAboveBreakEvenMonthly: breakEvenRentMonthly === null ? null : values.monthlyRent - breakEvenRentMonthly,
    stress: {
      effectiveRent: stressEffectiveRent, operatingExpenses: stressOperatingExpenses,
      netOperatingIncome: stressNOI, noiYieldPct: stressNOI / values.price * 100,
      cashFlowAfterDebtService: stressCashFlow
    },
    resilience: cashFlowAfterDebtService >= 0 && stressCashFlow >= 0 ? "resilient"
      : cashFlowAfterDebtService >= 0 ? "sensitive" : "negative",
    assumptions: values,
    exclusions: ["income tax", "utilities not entered", "repairs beyond maintenance allowance", "transaction costs beyond closing-cost estimate"]
  };
}
