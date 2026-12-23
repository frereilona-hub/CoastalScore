/**
 * Evidence-first climate assessment.
 * Produces coverage and readiness, never a synthetic hazard score.
 */
import { CLIMATE_INDICATORS } from "./climate-catalog.js";

const ACCEPTED_STATUSES = new Set(["verified", "estimated", "user_input"]);
const BLOCKING_STATUSES = new Set(["unavailable", "not_assessed"]);

export function assessClimateEvidence(records = [], requiredIds = CLIMATE_INDICATORS.map((item) => item.id)) {
  if (!Array.isArray(records)) throw new Error("Climate evidence records must be an array");
  if (!Array.isArray(requiredIds) || requiredIds.some((id) => typeof id !== "string" || !id)) {
    throw new Error("Required indicator identifiers must be non-empty strings");
  }

  const byMetric = new Map();
  for (const record of records) {
    if (!record || typeof record.metric !== "string" || !record.metric) {
      throw new Error("Every climate evidence record must have a metric identifier");
    }
    if (byMetric.has(record.metric)) {
      throw new Error(`Duplicate climate evidence metric: ${record.metric}`);
    }
    byMetric.set(record.metric, record);
  }

  const indicators = requiredIds.map((id) => {
    const definition = CLIMATE_INDICATORS.find((item) => item.id === id);
    const record = byMetric.get(id) || null;
    const status = record?.status || "not_assessed";
    return {
      id,
      hazard: definition?.hazard || "other",
      label: definition?.label || id,
      status,
      present: Boolean(record),
      usable: ACCEPTED_STATUSES.has(status),
      source: record?.source || null,
      observedAt: record?.observedAt || null,
      limitations: [...(definition?.limitations || []), ...(record?.limitations || [])]
    };
  });

  const usable = indicators.filter((item) => item.usable).length;
  const blocked = indicators.filter((item) => !item.usable).length;
  const total = indicators.length;
  const status = total === 0 ? "not_assessed"
    : blocked === 0 ? "assessed"
    : usable > 0 ? "partial" : "not_assessed";

  return {
    status,
    total,
    usable,
    blocked,
    coverageRatio: total ? usable / total : null,
    indicators,
    score: null,
    scoreStatus: "not_calculated",
    explanation: "No composite climate score is calculated. Coverage describes evidence availability, not hazard severity."
  };
}
