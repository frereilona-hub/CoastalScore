import test from "node:test";
import assert from "node:assert/strict";
import { createComparisonSnapshot, MAX_COMPARISON_PROPERTIES } from "../src/domain/comparison.js";

const assumptions = {
  purchasePrice: 500000, monthlyRent: 4000, annualInsurance: 6000,
  annualTax: 7000, annualUpkeep: 3000, vacancyRate: 5,
  managementRate: 8, annualHoa: 2400, annualCapex: 2000,
  acquisitionCosts: 15000, initialRenovation: 25000,
  downPaymentPercent: 20, annualInterestRate: 6, loanTermYears: 30
};

test("comparison snapshot retains a named, validated financial scenario", () => {
  const result = createComparisonSnapshot({ label: "Brickell condo", assumptions });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.label, "Brickell condo");
  assert.equal(result.snapshot.financial.allInInvestment, 540000);
  assert.equal(result.snapshot.debtStatus, "calculated");
});

test("comparison snapshot rejects invalid financial assumptions", () => {
  const result = createComparisonSnapshot({ label: "Bad property", assumptions: { ...assumptions, purchasePrice: 0 } });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("purchasePrice:must_be_positive"));
});

test("comparison snapshot supports financial-only scenarios without loan data", () => {
  const result = createComparisonSnapshot({ label: "", assumptions: { ...assumptions,
    downPaymentPercent: "", annualInterestRate: "", loanTermYears: "" } });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.label, "Untitled property");
  assert.equal(result.snapshot.debtStatus, "not_provided");
});

test("comparison workspace is limited to five properties", () => {
  assert.equal(MAX_COMPARISON_PROPERTIES, 5);
});

test("saved portfolio snapshot retains assumptions for safe recalculation", () => {
  const result = createComparisonSnapshot({ label: "Miami rental", assumptions });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.assumptions.purchasePrice, assumptions.purchasePrice);
  assert.equal(result.snapshot.assumptions.annualInsurance, assumptions.annualInsurance);
});


test("portfolio snapshot retains only explicitly confirmed valid coordinates", () => {
  const confirmed = createComparisonSnapshot({
    label: "Miami address",
    assumptions,
    location: { latitude: 25.7617, longitude: -80.1918, confirmed: true }
  });
  assert.deepEqual(confirmed.snapshot.location, {
    latitude: 25.7617, longitude: -80.1918, confirmed: true
  });
  const unconfirmed = createComparisonSnapshot({
    label: "Unconfirmed address",
    assumptions,
    location: { latitude: 25.7617, longitude: -80.1918, confirmed: false }
  });
  assert.equal(unconfirmed.snapshot.location, null);
  const invalid = createComparisonSnapshot({
    label: "Invalid coordinates",
    assumptions,
    location: { latitude: 125, longitude: -80, confirmed: true }
  });
  assert.equal(invalid.snapshot.location, null);
});
