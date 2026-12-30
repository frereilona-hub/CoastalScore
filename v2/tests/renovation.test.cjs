const test = require("node:test");
const assert = require("node:assert/strict");

test("payback is the works, contingency included, divided by the extra rent of a year", async () => {
  const { renovationPayback } = await import("../src/domain/renovation.js");
  const works = { budget: "25000", contingencyPct: "15", currentRent: "3500", rentAfter: "3800" };
  const result = renovationPayback(works);
  assert.equal(Math.round(result.total), 28750);
  assert.equal(result.extraPerYear, 3600);
  assert.equal(result.years.toFixed(1), "8.0");
  assert.equal(renovationPayback({ ...works, currentRent: "" }).reason, "missing_rent");
  assert.equal(renovationPayback({ ...works, rentAfter: "3500" }).reason, "no_increase");
  assert.equal(renovationPayback({ ...works, budget: "0" }).reason, "missing_budget");
});
