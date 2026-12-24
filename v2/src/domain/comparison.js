import { calculateFinancials } from "./financial.js";

export const MAX_COMPARISON_PROPERTIES = 5;

export function createComparisonSnapshot({ label, assumptions } = {}) {
  const financial = calculateFinancials(assumptions || {});
  if (!financial.ok) return { ok: false, errors: financial.errors };
  return {
    ok: true,
    snapshot: {
      label: String(label || "").trim() || "Untitled property",
      assumptions: { ...(assumptions || {}) },
      financial,
      debtStatus: financial.debtError || (financial.annualDebtService === undefined ? "not_provided" : "calculated")
    }
  };
}
