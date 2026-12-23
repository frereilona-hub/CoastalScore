/** Evidence states are explicit: absence of evidence must never become a low-risk result. */
export const EvidenceStatus = Object.freeze({
  VERIFIED: "verified",
  ESTIMATED: "estimated",
  USER_INPUT: "user_input",
  UNAVAILABLE: "unavailable",
  NOT_ASSESSED: "not_assessed"
});

export function createEvidenceRecord({
  metric, value = null, unit = null, status = EvidenceStatus.NOT_ASSESSED,
  source = null, sourceUrl = null, observedAt = null, collectedAt = null,
  geography = null, method = null, limitations = []
}) {
  if (!metric) throw new Error("Evidence metric is required");
  if (status === EvidenceStatus.VERIFIED && (!source || !observedAt)) {
    throw new Error("Verified evidence requires a source and observation date");
  }
  if ([EvidenceStatus.UNAVAILABLE, EvidenceStatus.NOT_ASSESSED].includes(status) && value !== null) {
    throw new Error("Unavailable or unassessed evidence cannot carry a numeric value");
  }
  return {
    metric, value, unit, status, source, sourceUrl, observedAt, collectedAt,
    geography, method, limitations: [...limitations]
  };
}

export function evidenceCoverage(records = []) {
  const total = records.length;
  const verified = records.filter((r) => r.status === EvidenceStatus.VERIFIED).length;
  return {
    total,
    verified,
    ratio: total ? verified / total : null,
    label: total ? `${verified}/${total} indicators verified` : "No indicators assessed"
  };
}
