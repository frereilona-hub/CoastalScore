/**
 * CoastalScore V2 canonical financial engine.
 * Deterministic calculations from explicit user assumptions only.
 * No market rent, insurance premium, tax or financing terms are inferred.
 */

export const DEFAULT_STRESS = Object.freeze({
  rentDeclinePercent: 10,
  vacancyIncreasePoints: 5,
  insuranceIncreasePercent: 25,
  taxIncreasePercent: 15,
  upkeepIncreasePercent: 15
});

const REQUIRED = [
  "purchasePrice", "monthlyRent", "annualInsurance", "annualTax",
  "annualUpkeep", "vacancyRate", "managementRate", "annualHoa", "annualCapex"
];
const OPTIONAL_COSTS = ["acquisitionCosts", "initialRenovation"];
const STRESS_KEYS = Object.keys(DEFAULT_STRESS);

export function calculateFinancials(input = {}) {
  const values = {};
  const errors = [];

  for (const key of REQUIRED) {
    const raw = input[key];
    if (raw === "" || raw === null || raw === undefined || !Number.isFinite(Number(raw))) {
      errors.push(key + ":missing_or_invalid");
    } else {
      values[key] = Number(raw);
    }
  }

  for (const key of OPTIONAL_COSTS) {
    const raw = input[key];
    const value = raw === "" || raw === null || raw === undefined ? 0 : Number(raw);
    if (!Number.isFinite(value) || value < 0) errors.push(key + ":must_be_non_negative");
    else values[key] = value;
  }

  const stress = {};
  for (const key of STRESS_KEYS) {
    const raw = input[key];
    const value = raw === "" || raw === null || raw === undefined
      ? DEFAULT_STRESS[key] : Number(raw);
    const max = key === "rentDeclinePercent" || key === "vacancyIncreasePoints" ? 100 : 500;
    if (!Number.isFinite(value) || value < 0 || value > max) errors.push(key + ":out_of_range");
    else stress[key] = value;
  }

  if (errors.length) return { ok: false, errors };
  if (values.purchasePrice <= 0) errors.push("purchasePrice:must_be_positive");
  for (const key of ["monthlyRent", "annualInsurance", "annualTax", "annualUpkeep", "annualHoa", "annualCapex"]) {
    if (values[key] < 0) errors.push(key + ":must_be_non_negative");
  }
  for (const key of ["vacancyRate", "managementRate"]) {
    if (values[key] < 0 || values[key] > 100) errors.push(key + ":out_of_range");
  }
  if (errors.length) return { ok: false, errors };

  const gross = values.monthlyRent * 12;
  const effective = gross * (1 - values.vacancyRate / 100);
  const management = effective * values.managementRate / 100;
  const noi = effective - values.annualInsurance - values.annualTax -
    values.annualUpkeep - management - values.annualHoa;
  const cash = noi - values.annualCapex;
  const allInInvestment = values.purchasePrice + values.acquisitionCosts + values.initialRenovation;

  const stressedGross = gross * (1 - stress.rentDeclinePercent / 100);
  const stressedVacancy = Math.min(100, values.vacancyRate + stress.vacancyIncreasePoints);
  const stressEffective = stressedGross * (1 - stressedVacancy / 100);
  const stressNoi = stressEffective -
    values.annualInsurance * (1 + stress.insuranceIncreasePercent / 100) -
    values.annualTax * (1 + stress.taxIncreasePercent / 100) -
    values.annualUpkeep * (1 + stress.upkeepIncreasePercent / 100) -
    stressEffective * values.managementRate / 100 - values.annualHoa;
  const stressCash = stressNoi - values.annualCapex;

  const result = {
    ok: true,
    version: "2.2.0",
    currency: "USD",
    annualGrossRent: gross,
    annualEffectiveRent: effective,
    managementCost: management,
    noi,
    cashFlow: cash,
    grossYield: gross / values.purchasePrice * 100,
    netOperatingYield: noi / values.purchasePrice * 100,
    allInInvestment,
    acquisitionCosts: values.acquisitionCosts,
    initialRenovation: values.initialRenovation,
    grossYieldOnAllInCost: gross / allInInvestment * 100,
    netOperatingYieldOnAllInCost: noi / allInInvestment * 100,
    insuranceToGrossRent: gross > 0 ? values.annualInsurance / gross * 100 : null,
    stressNoi,
    stressCashFlow: stressCash,
    stressNetOperatingYield: stressNoi / values.purchasePrice * 100,
    stressNetOperatingYieldOnAllInCost: stressNoi / allInInvestment * 100,
    stressAssumptions: { ...stress },
    resilience: cash >= 0 && stressCash >= 0 ? "resilient" : cash >= 0 ? "sensitive" : "negative",
    assumptions: { ...values }
  };

  const debtKeys = ["downPaymentPercent", "annualInterestRate", "loanTermYears"];
  const debtProvided = debtKeys.every((key) => input[key] !== "" && input[key] !== null && input[key] !== undefined);
  if (debtProvided) {
    const down = Number(input.downPaymentPercent);
    const rate = Number(input.annualInterestRate);
    const years = Number(input.loanTermYears);
    if (!Number.isFinite(down) || down < 0 || down >= 100 ||
        !Number.isFinite(rate) || rate < 0 || rate > 30 ||
        !Number.isFinite(years) || years < 1 || years > 50) {
      result.debtError = "loan_parameters_out_of_range";
    } else {
      // Acquisition costs and renovation are assumed to be paid in cash.
      const equity = values.purchasePrice * down / 100 +
        values.acquisitionCosts + values.initialRenovation;
      const principal = values.purchasePrice - equity;
      const monthlyRate = rate / 1200;
      const months = years * 12;
      const payment = monthlyRate === 0 ? principal / months
        : principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
      const annualDebtService = payment * 12;
      Object.assign(result, {
        equity, annualDebtService,
        leveragedCashFlow: cash - annualDebtService,
        stressLeveragedCashFlow: stressCash - annualDebtService,
        cashOnCash: equity > 0 ? (cash - annualDebtService) / equity * 100 : null,
        dscr: annualDebtService > 0 ? noi / annualDebtService : null
      });
    }
  } else if (debtKeys.some((key) => input[key] !== "" && input[key] !== null && input[key] !== undefined)) {
    result.debtError = "incomplete_loan_parameters";
  }

  return result;
}

/**
 * Compatibility adapter for the first V2 calculator UI.
 * It maps the compact form into the canonical engine, so there is one calculation
 * implementation rather than two competing financial models.
 */
export function calculateOperatingScenario(input = {}) {
  const result = calculateFinancials({
    purchasePrice: input.price,
    monthlyRent: input.monthlyRent,
    annualInsurance: input.insurance,
    annualTax: input.tax,
    annualUpkeep: input.maintenance,
    vacancyRate: input.vacancyPct,
    managementRate: 0,
    annualHoa: 0,
    annualCapex: 0
  });
  if (!result.ok) {
    const aliases = { purchasePrice: "price", annualInsurance: "insurance", annualTax: "tax",
      annualUpkeep: "maintenance", vacancyRate: "vacancyPct" };
    return { ok: false, errors: result.errors.map((error) => {
      const [key, reason] = error.split(":");
      return (aliases[key] || key) + ":" + reason;
    }) };
  }
  return {
    ...result,
    grossAnnualRent: result.annualGrossRent,
    effectiveRent: result.annualEffectiveRent,
    operatingExpenses: Number(input.insurance) + Number(input.tax) + Number(input.maintenance),
    netOperatingIncome: result.noi,
    noiYieldPct: result.netOperatingYield,
    stress: {
      effectiveRent: result.annualGrossRent * (1 - DEFAULT_STRESS.rentDeclinePercent / 100) *
        (1 - Math.min(100, Number(input.vacancyPct) + DEFAULT_STRESS.vacancyIncreasePoints) / 100),
      operatingExpenses: Number(input.insurance) * 1.25 + Number(input.tax) * 1.15 + Number(input.maintenance) * 1.15,
      netOperatingIncome: result.stressNoi,
      noiYieldPct: result.stressNetOperatingYield
    },
    assumptions: {
      price: Number(input.price), monthlyRent: Number(input.monthlyRent),
      insurance: Number(input.insurance), tax: Number(input.tax),
      maintenance: Number(input.maintenance), vacancyPct: Number(input.vacancyPct)
    },
    exclusions: ["financing", "acquisition costs", "income tax", "HOA", "unentered expenses"]
  };
}
