const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function loadScores() {
  const source = fs.readFileSync(path.join(__dirname, "../src/domain/scores.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

test("financial risk score is unavailable until valid scenario inputs exist", async () => {
  const { calculateFinancialRiskScore } = await loadScores();
  assert.equal(calculateFinancialRiskScore({ ok: false }).score, null);
});

test("financial risk score is deterministic and bounded from 0 to 100", async () => {
  const { calculateFinancialRiskScore } = await loadScores();
  const result = calculateFinancialRiskScore({
    ok: true, cashFlowAfterDebtService: -1000,
    stress: { cashFlowAfterDebtService: -2000 },
    cashOnCashPct: -2, noiYieldPct: -1, rentAboveBreakEvenMonthly: -100
  });
  assert.equal(result.score, 100);
  assert.equal(result.status, "screening");
  assert.ok(result.methodology.includes("cash flow/downside 40 pts"));
});

test("verified FEMA special flood hazard zone produces a flood screening indicator", async () => {
  const { assessFloodScreening } = await loadScores();
  const result = assessFloodScreening({
    metric: "fema_nfhl_point_lookup", status: "verified",
    value: { floodZone: "AE", sfha: "T" }
  });
  assert.equal(result.score, 80);
  assert.equal(result.zone, "AE");
});

test("unavailable or empty FEMA result never becomes a low-risk score", async () => {
  const { assessFloodScreening } = await loadScores();
  assert.equal(assessFloodScreening({ status: "unavailable" }).score, null);
  assert.equal(assessFloodScreening({
    metric: "fema_nfhl_point_lookup", status: "verified",
    value: { floodZone: null }
  }).score, null);
});

test("Zone X is described as mapped exposure, not zero risk", async () => {
  const { assessFloodScreening } = await loadScores();
  const result = assessFloodScreening({
    metric: "fema_nfhl_point_lookup", status: "verified",
    value: { floodZone: "X", sfha: "F" }
  });
  assert.equal(result.score, 20);
  assert.match(result.explanation, /does not mean zero flood risk/);
});
