/**
 * CoastalScore evidence rules.
 * Missing data is never interpreted as zero risk.
 */
export const EVIDENCE_STATUS = Object.freeze({
  VERIFIED: "verified", ESTIMATED: "estimated", USER_INPUT: "user_input",
  DEMO: "demo", MISSING: "missing", STALE: "stale"
});

export function createEvidence(input = {}) {
  for (const key of ["metric", "status"]) {
    if (!input[key]) throw new Error('Evidence requires "' + key + '".');
  }
  if (!Object.values(EVIDENCE_STATUS).includes(input.status)) {
    throw new Error("Unsupported evidence status: " + input.status);
  }
  return {
    metric: String(input.metric), value: input.value ?? null, unit: input.unit ?? null,
    status: input.status, sourceName: input.sourceName ?? null,
    sourceUrl: input.sourceUrl ?? null, retrievedAt: input.retrievedAt ?? null,
    resolution: input.resolution ?? null, confidence: input.confidence ?? "not_rated",
    limitations: input.limitations ?? []
  };
}

export function isDecisionGrade(evidence) {
  return Boolean(evidence && evidence.status === EVIDENCE_STATUS.VERIFIED &&
    evidence.sourceName && evidence.retrievedAt && evidence.resolution);
}

export function displayEvidenceValue(evidence) {
  if (!evidence || evidence.status === EVIDENCE_STATUS.MISSING ||
      evidence.value === null || evidence.value === undefined) return "Not available";
  return evidence.value;
}
