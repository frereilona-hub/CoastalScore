import test from "node:test";
import assert from "node:assert/strict";
import { calculateFinancials, calculateOperatingScenario } from "../src/domain/financial.js";

const base = {
  purchasePrice: 500000, monthlyRent: 4000, annualInsurance: 6000,
  annualTax: 7000, annualUpkeep: 3000, vacancyRate: 5,
  managementRate: 8, annualHoa: 2400, annualCapex: 2000,
  downPaymentPercent: "", annualInterestRate: "", loanTermYears: ""
};

test("canonical V2 engine matches the validated all-in NOI and cash-flow model", () => {
  const result = calculateFinancials(base);
  assert.equal(result.ok, true);
  assert.equal(result.annualGrossRent, 48000);
  assert.equal(result.annualEffectiveRent, 45600);
  assert.equal(result.managementCost, 3648);
  assert.equal(result.noi, 23552);
  assert.equal(result.cashFlow, 21552);
});

test("all-in yields include acquisition costs and initial renovation", () => {
  const result = calculateFinancials({ ...base, acquisitionCosts: 15000, initialRenovation: 25000 });
  assert.equal(result.allInInvestment, 540000);
  assert.equal(result.grossYieldOnAllInCost, 48000 / 540000 * 100);
  assert.equal(result.netOperatingYieldOnAllInCost, 23552 / 540000 * 100);
});

test("custom downside assumptions are explicit and affect stress results", () => {
  const standard = calculateFinancials(base);
  const downside = calculateFinancials({ ...base, rentDeclinePercent: 20,
    vacancyIncreasePoints: 10, insuranceIncreasePercent: 50, taxIncreasePercent: 20,
    upkeepIncreasePercent: 30 });
  assert.equal(downside.ok, true);
  assert.ok(downside.stressNoi < standard.stressNoi);
  assert.equal(downside.stressAssumptions.insuranceIncreasePercent, 50);
});

test("rejects invalid operating percentages and negative acquisition costs", () => {
  assert.ok(calculateFinancials({ ...base, vacancyRate: 101 }).errors.includes("vacancyRate:out_of_range"));
  assert.ok(calculateFinancials({ ...base, acquisitionCosts: -1 }).errors.includes("acquisitionCosts:must_be_non_negative"));
  assert.ok(calculateFinancials({ ...base, insuranceIncreasePercent: 501 }).errors.includes("insuranceIncreasePercent:out_of_range"));
});

test("calculates an interest-free amortizing loan", () => {
  const result = calculateFinancials({ ...base, downPaymentPercent: 20, annualInterestRate: 0, loanTermYears: 20 });
  assert.equal(result.equity, 100000);
  assert.equal(result.annualDebtService, 20000);
  assert.equal(result.leveragedCashFlow, result.cashFlow - 20000);
});

test("does not calculate debt service from incomplete loan inputs", () => {
  const result = calculateFinancials({ ...base, downPaymentPercent: 20, annualInterestRate: "", loanTermYears: 20 });
  assert.equal(result.debtError, "incomplete_loan_parameters");
  assert.equal(result.annualDebtService, undefined);
});

test("rejects out-of-range loan assumptions without breaking unleveraged outputs", () => {
  const result = calculateFinancials({ ...base, downPaymentPercent: 20, annualInterestRate: 31, loanTermYears: 30 });
  assert.equal(result.ok, true);
  assert.equal(result.debtError, "loan_parameters_out_of_range");
  assert.equal(result.noi, 23552);
  assert.equal(result.annualDebtService, undefined);
});

test("calculates a conventional amortizing loan and coverage ratio", () => {
  const result = calculateFinancials({ ...base, downPaymentPercent: 20, annualInterestRate: 6, loanTermYears: 30 });
  assert.equal(result.ok, true);
  assert.ok(result.annualDebtService > 0);
  assert.ok(result.dscr > 0);
  assert.equal(result.equity, 100000);
});

test("cash equity includes acquisition costs and renovation when those costs are not financed", () => {
  const result = calculateFinancials({ ...base, acquisitionCosts: 15000, initialRenovation: 25000,
    downPaymentPercent: 20, annualInterestRate: 6, loanTermYears: 30 });
  assert.equal(result.equity, 140000);
  assert.equal(result.allInInvestment, 540000);
});

test("legacy V2 UI adapter delegates to the canonical engine", () => {
  const compact = calculateOperatingScenario({ price: 500000, monthlyRent: 4000,
    insurance: 6000, tax: 7000, maintenance: 3000, vacancyPct: 5 });
  const canonical = calculateFinancials({ ...base, managementRate: 0, annualHoa: 0, annualCapex: 0 });
  assert.equal(compact.ok, true);
  assert.equal(compact.netOperatingIncome, canonical.noi);
  assert.equal(compact.noiYieldPct, canonical.netOperatingYield);
});
