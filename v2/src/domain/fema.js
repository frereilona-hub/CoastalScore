/**
 * FEMA NFHL adapter for CoastalScore V2.
 *
 * The browser talks to the existing Cloudflare Worker, never directly to FEMA.
 * A successful point lookup describes mapped flood-zone intersection only.
 * It is not a parcel-level determination, elevation certificate, insurance quote,
 * or guarantee that a property will/will not flood.
 */
import { createEvidenceRecord, EvidenceStatus } from "./quality.js";

const FEMA_SOURCE = "FEMA National Flood Hazard Layer";
const COUNTY_SOURCE = "Miami-Dade County GIS — FEMA-derived flood-zone layer";

const DISTRICT_SOURCE = "South Florida Water Management District — FEMA flood-zone layer";

export function buildFemaLookupUrl(workerBaseUrl, latitude, longitude) {
  const base = String(workerBaseUrl || "").trim();
  if (!base) throw new Error("FEMA worker URL is not configured");
  const url = new URL(base);
  if (!["https:", "http:"].includes(url.protocol)) {
    throw new Error("FEMA worker URL must use HTTP or HTTPS");
  }
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error("Valid decimal latitude and longitude are required");
  }
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lon));
  return url.toString();
}

function firstAttributes(features) {
  for (const feature of features) {
    if (feature && feature.attributes && typeof feature.attributes === "object") {
      return feature.attributes;
    }
  }
  return null;
}

/**
 * Convert the worker response into a provenance-rich evidence record.
 * Empty successful results are recorded as a verified absence of an intersecting
 * mapped feature, never as proof of zero flood risk.
 */
export function normalizeFemaResponse(payload, requestedCoordinates = {}) {
  const limitations = [
    "Point lookup only; it does not establish the flood zone for an entire parcel or building.",
    "FEMA map coverage and effective dates may differ; verify material decisions against the official map.",
    "A mapped zone is not a prediction of the timing or depth of a future flood."
  ];

  if (!payload || typeof payload !== "object" || payload.error) {
    return createEvidenceRecord({
      metric: "fema_nfhl_point_lookup",
      status: EvidenceStatus.UNAVAILABLE,
      limitations: [...limitations, payload?.error || "No valid response received from the FEMA data relay."]
    });
  }

  const source = payload.source === FEMA_SOURCE ? FEMA_SOURCE
    : payload.source === COUNTY_SOURCE ? COUNTY_SOURCE
    : payload.source === DISTRICT_SOURCE ? DISTRICT_SOURCE : null;

  if (!source || !payload.queriedAt || !Array.isArray(payload.features)) {
    return createEvidenceRecord({
      metric: "fema_nfhl_point_lookup",
      status: EvidenceStatus.UNAVAILABLE,
      limitations: [...limitations, "Response did not match the expected FEMA relay contract."]
    });
  }

  const attributes = firstAttributes(payload.features);
  const zone = attributes?.FLD_ZONE == null ? null : String(attributes.FLD_ZONE).trim();
  const isOfficialFema = source === FEMA_SOURCE;
  const status = isOfficialFema ? EvidenceStatus.VERIFIED : EvidenceStatus.ESTIMATED;
  const value = attributes
    ? { floodZone: zone || null, sfha: attributes.SFHA_TF ?? null,
        zoneSubtype: attributes.ZONE_SUBTY ?? null, dfirmId: attributes.DFIRM_ID ?? null }
    : { floodZone: null, sfha: null, zoneSubtype: null, dfirmId: null,
        result: "NO_INTERSECTING_FEATURE" };

  return createEvidenceRecord({
    metric: "fema_nfhl_point_lookup",
    value,
    unit: "mapped point intersection",
    status,
    source,
    sourceUrl: isOfficialFema
      ? "https://hazards.fema.gov/femaportal/"
      : source === DISTRICT_SOURCE ? "https://geoweb.sfwmd.gov/" : "https://gisweb.miamidade.gov/",
    observedAt: payload.queriedAt,
    collectedAt: new Date().toISOString(),
    geography: {
      latitude: Number(payload.coordinates?.lat ?? requestedCoordinates.latitude),
      longitude: Number(payload.coordinates?.lon ?? requestedCoordinates.longitude),
      layer: payload.layer ?? null
    },
    method: "Point intersection against the source flood-zone layer",
    limitations: [
      ...limitations,
      ...(payload.fallback ? ["Public agency copy of the FEMA map; not a direct FEMA NFHL response."] : []),
      ...(payload.exceededTransferLimit ? ["Source reported a transfer limit; results may be incomplete."] : []),
      ...(!attributes ? ["No mapped feature intersected this point; this does not mean the property has no flood risk."] : [])
    ]
  });
}

export async function lookupFemaPoint({
  workerUrl, latitude, longitude, fetchImpl = fetch
}) {
  try {
    const url = buildFemaLookupUrl(workerUrl, latitude, longitude);
    const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      return normalizeFemaResponse({ error: `FEMA relay returned HTTP ${response.status}` });
    }
    const payload = await response.json();
    return normalizeFemaResponse(payload, { latitude: Number(latitude), longitude: Number(longitude) });
  } catch (error) {
    return normalizeFemaResponse({ error: error?.message || "FEMA lookup failed" });
  }
}
