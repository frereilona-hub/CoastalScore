import { calculateFinancials } from "./financial.js";

export const MAX_COMPARISON_PROPERTIES = 5;

export function createComparisonSnapshot({ label, assumptions, location } = {}) {
  const financial = calculateFinancials(assumptions || {});
  if (!financial.ok) return { ok: false, errors: financial.errors };
  return {
    ok: true,
    snapshot: {
      label: String(label || "").trim() || "Untitled property",
      assumptions: { ...(assumptions || {}) },
      location: location && location.confirmed === true &&
        Number.isFinite(location.latitude) && location.latitude >= -90 && location.latitude <= 90 &&
        Number.isFinite(location.longitude) && location.longitude >= -180 && location.longitude <= 180
        ? { latitude: location.latitude, longitude: location.longitude, confirmed: true }
        : null,
      financial,
      debtStatus: financial.debtError || (financial.annualDebtService === undefined ? "not_provided" : "calculated")
    }
  };
}
