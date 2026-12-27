const test = require("node:test");
const assert = require("node:assert/strict");

test("break-even rent includes operating costs, vacancy, management and debt", async () => {
  const { calculateOperatingScenario } = await import("../src/domain/financial.js");
  const result = calculateOperatingScenario({
    price: 300000, monthlyRent: 2500, insurance: 2400, tax: 3600,
    maintenance: 1200, vacancyPct: 5, hoaMonthly: 200,
    managementFeePct: 10, downPaymentPct: 20, interestRatePct: 6,
    loanTermYears: 30, closingCostsPct: 3
  });
  assert.equal(result.ok, true);
  const factor = 12 * 0.95 * 0.9;
  const expectedOperating = (2400 + 3600 + 1200 + 2400) / factor;
  const expectedAllIn = (2400 + 3600 + 1200 + 2400 + result.annualDebtService) / factor;
  assert.ok(Math.abs(result.breakEvenOperatingRentMonthly - expectedOperating) < 0.001);
  assert.ok(Math.abs(result.breakEvenRentMonthly - expectedAllIn) < 0.001);
  assert.ok(Math.abs(result.rentAboveBreakEvenMonthly - (2500 - expectedAllIn)) < 0.001);
});

test("break-even rent is unavailable when all collected rent is lost", async () => {
  const { calculateOperatingScenario } = await import("../src/domain/financial.js");
  const result = calculateOperatingScenario({
    price: 100000, monthlyRent: 1000, insurance: 1000, tax: 1000,
    maintenance: 0, vacancyPct: 100, hoaMonthly: 0, managementFeePct: 0,
    downPaymentPct: 100, interestRatePct: 0, loanTermYears: 30, closingCostsPct: 0
  });
  assert.equal(result.ok, true);
  assert.equal(result.breakEvenRentMonthly, null);
  assert.equal(result.breakEvenOperatingRentMonthly, null);
});
