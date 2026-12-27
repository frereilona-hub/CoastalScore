const test = require("node:test");
const assert = require("node:assert/strict");

async function loadFinancialModule() {
  const fs = require("node:fs");
  const path = require("node:path");
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/financial.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

test("calculates mortgage debt service, cash flow and cash-on-cash return", async () => {
  const { calculateOperatingScenario } = await loadFinancialModule();
  const result = calculateOperatingScenario({
    price: 500000, monthlyRent: 3500, insurance: 3000, tax: 6000,
    maintenance: 2400, vacancyPct: 5, hoaMonthly: 500,
    managementFeePct: 8, downPaymentPct: 25, interestRatePct: 7,
    loanTermYears: 30, closingCostsPct: 3
  });
  assert.equal(result.ok, true);
  assert.equal(result.loanAmount, 375000);
  assert.equal(result.downPaymentAmount, 125000);
  assert.equal(result.closingCostsAmount, 15000);
  assert.ok(result.monthlyMortgagePayment > 2400 && result.monthlyMortgagePayment < 2500);
  assert.ok(result.annualDebtService > 29000 && result.annualDebtService < 30000);
  assert.equal(result.cashInvested, 140000);
  assert.ok(Number.isFinite(result.cashFlowAfterDebtService));
  assert.ok(Number.isFinite(result.cashOnCashPct));
  assert.ok(Number.isFinite(result.stress.cashFlowAfterDebtService));
});

test("supports a cash purchase and zero-interest loan without division errors", async () => {
  const { calculateOperatingScenario } = await loadFinancialModule();
  const result = calculateOperatingScenario({
    price: 100000, monthlyRent: 1000, insurance: 0, tax: 0,
    maintenance: 0, vacancyPct: 0, downPaymentPct: 100,
    interestRatePct: 0, loanTermYears: 30
  });
  assert.equal(result.ok, true);
  assert.equal(result.loanAmount, 0);
  assert.equal(result.annualDebtService, 0);
  assert.equal(result.cashFlowAfterDebtService, result.netOperatingIncome);
});

test("preserves compatibility with the original six financial inputs", async () => {
  const { calculateOperatingScenario } = await loadFinancialModule();
  const result = calculateOperatingScenario({
    price: 200000, monthlyRent: 1800, insurance: 1200,
    tax: 2400, maintenance: 600, vacancyPct: 5
  });
  assert.equal(result.ok, true);
  assert.equal(result.loanAmount, 0);
  assert.equal(result.cashFlowAfterDebtService, result.netOperatingIncome);
});

test("rejects invalid financing and operating assumptions", async () => {
  const { calculateOperatingScenario } = await loadFinancialModule();
  const base = {
    price: 300000, monthlyRent: 2000, insurance: 1000,
    tax: 2000, maintenance: 500, vacancyPct: 5
  };
  assert.equal(calculateOperatingScenario({ ...base, interestRatePct: 51 }).ok, false);
  assert.equal(calculateOperatingScenario({ ...base, hoaMonthly: -1 }).ok, false);
  assert.equal(calculateOperatingScenario({ ...base, downPaymentPct: 101 }).ok, false);
});
