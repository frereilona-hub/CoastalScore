/* Run with: node --test tests/financial-engine.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
require('../src/core/financial-engine.js');

const base = {
  purchasePrice: 500000,
  monthlyRent: 4000,
  annualInsurance: 6000,
  annualTax: 7000,
  annualUpkeep: 3000,
  vacancyRate: 5,
  managementRate: 8,
  annualHoa: 2400,
  annualCapex: 2000,
  downPaymentPercent: '',
  annualInterestRate: '',
  loanTermYears: ''
};

test('rejects missing operating assumptions', () => {
  const result = global.CoastalScoreCore.calculateFinancials({});
  assert.equal(result.ok, false);
  assert.ok(result.errors.length > 0);
});

test('calculates gross rent, NOI and gross yield from explicit inputs', () => {
  const result = global.CoastalScoreCore.calculateFinancials(base);
  assert.equal(result.ok, true);
  assert.equal(result.annualGrossRent, 48000);
  assert.equal(result.annualEffectiveRent, 45600);
  assert.equal(result.managementCost, 3648);
  assert.equal(result.noi, 23552);
  assert.equal(result.cashFlow, 21552);
  assert.equal(result.grossYield, 9.6);
});

test('rejects invalid vacancy and management percentages', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, vacancyRate: 101});
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('vacancyRate:out_of_range'));
});

test('calculates an interest-free amortizing loan', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, downPaymentPercent: 20, annualInterestRate: 0, loanTermYears: 20});
  assert.equal(result.ok, true);
  assert.equal(result.equity, 100000);
  assert.equal(result.annualDebtService, 20000);
  assert.equal(result.leveragedCashFlow, result.cashFlow - 20000);
  assert.equal(result.dscr, result.noi / 20000);
});

test('does not silently calculate debt service from incomplete loan inputs', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, downPaymentPercent: 20, annualInterestRate: '', loanTermYears: 20});
  assert.equal(result.ok, true);
  assert.equal(result.debtError, 'incomplete_loan_parameters');
  assert.equal(result.annualDebtService, undefined);
});

test('includes acquisition and initial renovation in all-in investment basis', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, acquisitionCosts: 15000, initialRenovation: 25000});
  assert.equal(result.ok, true);
  assert.equal(result.allInInvestment, 540000);
  assert.equal(result.grossYieldOnAllInCost, 48000 / 540000 * 100);
  assert.equal(result.netOperatingYieldOnAllInCost, 23552 / 540000 * 100);
});

test('allows transparent custom stress assumptions', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, rentDeclinePercent: 20, vacancyIncreasePoints: 10, insuranceIncreasePercent: 50, taxIncreasePercent: 20, upkeepIncreasePercent: 30});
  assert.equal(result.ok, true);
  assert.deepEqual(result.stressAssumptions, {rentDeclinePercent:20, vacancyIncreasePoints:10, insuranceIncreasePercent:50, taxIncreasePercent:20, upkeepIncreasePercent:30});
  assert.ok(result.stressNoi < global.CoastalScoreCore.calculateFinancials(base).stressNoi);
});

test('rejects stress assumptions outside supported bounds', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, insuranceIncreasePercent: 501});
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('insuranceIncreasePercent:out_of_range'));
});

test('rejects negative acquisition costs', () => {
  const result = global.CoastalScoreCore.calculateFinancials({...base, acquisitionCosts: -1});
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('acquisitionCosts:must_be_non_negative'));
});
