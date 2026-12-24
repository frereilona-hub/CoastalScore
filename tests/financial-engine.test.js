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
  assert.equal(result.noi, 19552);
  assert.equal(result.cashFlow, 17552);
  assert.equal(result.grossYield, 9.6);
});

test('rejects invalid vacancy and management percentages', () => {
  const result = global.CoastalScoreCore.calculateFinancials({
    ...base,
    vacancyRate: 101
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('vacancyRate:out_of_range'));
});

test('calculates an interest-free amortizing loan', () => {
  const result = global.CoastalScoreCore.calculateFinancials({
    ...base,
    downPaymentPercent: 20,
    annualInterestRate: 0,
    loanTermYears: 20
  });
  assert.equal(result.ok, true);
  assert.equal(result.equity, 100000);
  assert.equal(result.annualDebtService, 20000);
  assert.equal(result.leveragedCashFlow, result.cashFlow - 20000);
  assert.equal(result.dscr, result.noi / 20000);
});

test('does not silently calculate debt service from incomplete loan inputs', () => {
  const result = global.CoastalScoreCore.calculateFinancials({
    ...base,
    downPaymentPercent: 20,
    annualInterestRate: '',
    loanTermYears: 20
  });
  assert.equal(result.ok, true);
  assert.equal(result.debtError, 'incomplete_loan_parameters');
  assert.equal(result.annualDebtService, undefined);
});
