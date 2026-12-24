import test from "node:test";
import assert from "node:assert/strict";

import { EvidenceStatus, createEvidenceRecord, evidenceCoverage } from "../src/domain/quality.js";
import { normalizeFemaResponse, buildFemaLookupUrl, lookupFemaPoint } from "../src/domain/fema.js";
import { lookupActiveNwsAlerts } from "../src/domain/nws-alerts.js";
import { assessClimateEvidence } from "../src/domain/climate-assessment.js";
import { assessConfirmedPropertyLocation } from "../src/domain/property-analysis.js";

test("verified evidence requires a source and observation date", () => {
  assert.throws(() => createEvidenceRecord({
    metric: "test_metric",
    status: EvidenceStatus.VERIFIED
  }), /source and observation date/);
});

test("unavailable evidence cannot contain a numeric value", () => {
  assert.throws(() => createEvidenceRecord({
    metric: "test_metric",
    value: 0,
    status: EvidenceStatus.UNAVAILABLE
  }), /cannot carry a numeric value/);
});

test("evidence coverage counts verified records without describing hazard severity", () => {
  const result = evidenceCoverage([
    createEvidenceRecord({ metric: "flood", status: EvidenceStatus.VERIFIED, source: "FEMA", observedAt: "2026-12-24" }),
    createEvidenceRecord({ metric: "heat", status: EvidenceStatus.NOT_ASSESSED })
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.verified, 1);
  assert.equal(result.ratio, 0.5);
});

test("FEMA point lookup normalizes a direct NFHL zone as verified evidence", () => {
  const result = normalizeFemaResponse({
    source: "FEMA National Flood Hazard Layer",
    queriedAt: "2026-12-24T10:00:00Z",
    layer: 28,
    coordinates: { lat: 25.7617, lon: -80.1918 },
    features: [{ attributes: { FLD_ZONE: "AE", SFHA_TF: "T", ZONE_SUBTY: "1 PCT ANNUAL CHANCE FLOOD HAZARD", DFIRM_ID: "12086C" } }]
  });
  assert.equal(result.status, EvidenceStatus.VERIFIED);
  assert.equal(result.value.floodZone, "AE");
  assert.equal(result.geography.layer, 28);
  assert.ok(result.limitations.some((item) => item.includes("parcel or building")));
});

test("Miami-Dade fallback remains estimated and is not mislabeled as direct FEMA", () => {
  const result = normalizeFemaResponse({
    source: "Miami-Dade County GIS — FEMA-derived flood-zone layer",
    fallback: true,
    queriedAt: "2026-12-24T10:00:00Z",
    coordinates: { lat: 25.76, lon: -80.19 },
    layer: 63,
    features: [{ attributes: { FLD_ZONE: "X", SFHA_TF: "F" } }]
  });
  assert.equal(result.status, EvidenceStatus.ESTIMATED);
  assert.match(result.source, /Miami-Dade/);
  assert.ok(result.limitations.some((item) => item.includes("fallback")));
});

test("an empty FEMA intersection is not represented as zero flood risk", () => {
  const result = normalizeFemaResponse({
    source: "FEMA National Flood Hazard Layer",
    queriedAt: "2026-12-24T10:00:00Z",
    coordinates: { lat: 25.76, lon: -80.19 },
    features: []
  });
  assert.equal(result.status, EvidenceStatus.VERIFIED);
  assert.equal(result.value.result, "NO_INTERSECTING_FEATURE");
  assert.ok(result.limitations.some((item) => item.includes("does not mean the property has no flood risk")));
});

test("malformed FEMA payload is unavailable, not low risk", () => {
  const result = normalizeFemaResponse({ source: "unknown", features: [] });
  assert.equal(result.status, EvidenceStatus.UNAVAILABLE);
  assert.equal(result.value, null);
});

test("FEMA lookup URL validates worker protocol and coordinates", () => {
  const url = new URL(buildFemaLookupUrl("https://example.workers.dev", 25.76, -80.19));
  assert.equal(url.searchParams.get("lat"), "25.76");
  assert.equal(url.searchParams.get("lon"), "-80.19");
  assert.throws(() => buildFemaLookupUrl("javascript:alert(1)", 25, -80), /HTTP or HTTPS/);
  assert.throws(() => buildFemaLookupUrl("https://example.workers.dev", 91, -80), /Valid decimal/);
});

test("FEMA adapter converts HTTP failures into unavailable evidence", async () => {
  const result = await lookupFemaPoint({
    workerUrl: "https://example.workers.dev",
    latitude: 25.76,
    longitude: -80.19,
    fetchImpl: async () => ({ ok: false, status: 503 })
  });
  assert.equal(result.status, EvidenceStatus.UNAVAILABLE);
  assert.ok(result.limitations.some((item) => item.includes("HTTP 503")));
});

test("NWS adapter retrieves active alerts from the forecast zone", async () => {
  const calls = [];
  const result = await lookupActiveNwsAlerts({
    latitude: 25.76,
    longitude: -80.19,
    userAgent: "CoastalScore test (test@example.com)",
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (String(url).includes("/points/")) {
        return { ok: true, json: async () => ({ properties: { forecastZone: "https://api.weather.gov/zones/forecast/FLZ172" } }) };
      }
      return { ok: true, json: async () => ({ features: [{
        id: "https://api.weather.gov/alerts/urn:test",
        properties: { event: "Flood Watch", severity: "Moderate", certainty: "Possible", urgency: "Future", headline: "Test alert", effective: "2026-12-24T10:00:00Z", expires: "2026-12-25T10:00:00Z" }
      }] }) };
    }
  });
  assert.equal(result.status, EvidenceStatus.VERIFIED);
  assert.equal(result.value.count, 1);
  assert.equal(result.value.alerts[0].event, "Flood Watch");
  assert.ok(calls.some((url) => url.includes("/alerts/active?zone=FLZ172")));
  assert.ok(result.limitations.some((item) => item.includes("not a historical climate-risk measure")));
});

test("NWS adapter keeps an empty active-alert list separate from long-term risk", async () => {
  const result = await lookupActiveNwsAlerts({
    latitude: 25.76,
    longitude: -80.19,
    userAgent: "CoastalScore test (test@example.com)",
    fetchImpl: async (url) => String(url).includes("/points/")
      ? { ok: true, json: async () => ({ properties: { forecastZone: "https://api.weather.gov/zones/forecast/FLZ172" } }) }
      : { ok: true, json: async () => ({ features: [] }) }
  });
  assert.equal(result.status, EvidenceStatus.VERIFIED);
  assert.equal(result.value.count, 0);
  assert.ok(result.limitations.some((item) => item.includes("does not mean that a location has no")));
});

test("climate assessment reports partial evidence and never invents a composite score", () => {
  const records = [
    createEvidenceRecord({ metric: "fema_nfhl_point_lookup", value: { floodZone: "AE" }, status: EvidenceStatus.VERIFIED, source: "FEMA", observedAt: "2026-12-24" }),
    createEvidenceRecord({ metric: "nws_active_hazard_alerts", value: { count: 0 }, status: EvidenceStatus.VERIFIED, source: "NWS", observedAt: "2026-12-24" })
  ];
  const result = assessClimateEvidence(records);
  assert.equal(result.status, "partial");
  assert.equal(result.score, null);
  assert.equal(result.scoreStatus, "not_calculated");
  assert.ok(result.blocked > 0);
});

test("climate assessment rejects duplicate evidence metrics", () => {
  const record = createEvidenceRecord({ metric: "fema_nfhl_point_lookup", status: EvidenceStatus.NOT_ASSESSED });
  assert.throws(() => assessClimateEvidence([record, record]), /Duplicate climate evidence metric/);
});

test("hazard lookups are blocked until the map coordinate is explicitly confirmed", async () => {
  const preparedLocation = {
    address: "Miami, FL",
    geocode: { status: "matched", coordinates: { latitude: 25.76, longitude: -80.19 } }
  };
  await assert.rejects(() => assessConfirmedPropertyLocation({
    preparedLocation,
    confirmed: false,
    femaWorkerUrl: "",
    fetchImpl: async () => { throw new Error("Must not be called"); }
  }), /Explicit coordinate confirmation is required/);
});
