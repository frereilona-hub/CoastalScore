const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync('src/core/financial-engine.js','utf8'), context);
const calculate = context.window.CoastalScoreCore.calculateFinancials;
const base = { purchasePrice:300000, monthlyRent:2500, annualInsurance:6000, annualTax:4000, annualUpkeep:2000, vacancyRate:5, managementRate:8, annualHoa:1200, annualCapex:1500 };
test('calculates base operating case and explicit stress case', () => {
 const r=calculate(base); assert.equal(r.ok,true); assert.equal(r.annualGrossRent,30000);
 assert.equal(r.noi,15168); assert.equal(r.cashFlow,13668); assert.equal(r.resilience,'resilient');
});
test('rejects missing and invalid operating inputs', () => {
 assert.equal(calculate({...base,purchasePrice:0}).ok,false);
 assert.equal(calculate({...base,vacancyRate:101}).ok,false);
 assert.equal(calculate({...base,annualInsurance:-1}).ok,false);
});
test('calculates debt service and DSCR only when loan assumptions are complete', () => {
 const r=calculate({...base,downPaymentPercent:25,annualInterestRate:7,loanTermYears:30});
 assert.equal(r.ok,true); assert.ok(r.annualDebtService>0); assert.ok(r.dscr>0); assert.ok(Number.isFinite(r.leveragedCashFlow));
});
test('does not silently calculate partial financing assumptions', () => {
 const r=calculate({...base,downPaymentPercent:20,annualInterestRate:'',loanTermYears:30});
 assert.equal(r.debtError,'incomplete_loan_parameters');
});
