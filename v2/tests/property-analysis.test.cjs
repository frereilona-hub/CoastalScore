const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function dataUrl(source) {
  return "data:text/javascript;base64," + Buffer.from(source).toString("base64");
}

async function loadModule() {
  const root = path.join(__dirname, "../src/domain");
  const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
  const qualityUrl = dataUrl(read("quality.js"));
  const catalogUrl = dataUrl(read("climate-catalog.js"));
  const fema = read("fema.js").replace('"./quality.js"', JSON.stringify(qualityUrl));
  const nws = read("nws-alerts.js").replace('"./quality.js"', JSON.stringify(qualityUrl));
  const assessment = read("climate-assessment.js").replace('"./climate-catalog.js"', JSON.stringify(catalogUrl));
  const assessmentUrl = dataUrl(assessment);
  const census = read("census-geocoder.js");
  const femaUrl = dataUrl(fema), nwsUrl = dataUrl(nws), censusUrl = dataUrl(census);
  let source = read("property-analysis.js");
  source = source.replace('"./census-geocoder.js"', JSON.stringify(censusUrl))
    .replace('"./fema.js"', JSON.stringify(femaUrl))
    .replace('"./nws-alerts.js"', JSON.stringify(nwsUrl))
    .replace('"./climate-assessment.js"', JSON.stringify(assessmentUrl));
  return import(dataUrl(source));
}

test("prepares a geocoded property but waits for explicit pin confirmation", async () => {
  const { preparePropertyLocation } = await loadModule();
  const result = await preparePropertyLocation({
    address: "1200 Brickell Ave, Miami, FL 33131",
    censusProxyUrl: "https://example.workers.dev/census",
    fetchImpl: async () => ({ ok: true, json: async () => ({
      result: { addressMatches: [{
        matchedAddress: "1200 BRICKELL AVE, MIAMI, FL 33131",
        coordinates: { x: -80.1918, y: 25.7617 }
      }] }
    }) })
  });
  assert.equal(result.status, "awaiting_coordinate_confirmation");
  assert.equal(result.coordinatesConfirmed, false);
  assert.deepEqual(result.climateEvidence, []);
});

test("blocks hazard lookups when coordinate confirmation is absent", async () => {
  const { preparePropertyLocation, assessConfirmedPropertyLocation } = await loadModule();
  const preparedLocation = await preparePropertyLocation({
    address: "1200 Brickell Ave, Miami, FL 33131",
    censusProxyUrl: "https://example.workers.dev/census",
    fetchImpl: async () => ({ ok: true, json: async () => ({
      result: { addressMatches: [{
        matchedAddress: "1200 BRICKELL AVE, MIAMI, FL 33131",
        coordinates: { x: -80.1918, y: 25.7617 }
      }] }
    }) })
  });
  await assert.rejects(() => assessConfirmedPropertyLocation({
    preparedLocation, confirmed: false, femaWorkerUrl: "https://example.workers.dev/fema"
  }), /Explicit coordinate confirmation/);
});

test("runs FEMA and NWS lookups only after coordinate confirmation", async () => {
  const { preparePropertyLocation, assessConfirmedPropertyLocation } = await loadModule();
  const preparedLocation = await preparePropertyLocation({
    address: "1200 Brickell Ave, Miami, FL 33131",
    censusProxyUrl: "https://example.workers.dev/census",
    fetchImpl: async () => ({ ok: true, json: async () => ({
      result: { addressMatches: [{
        matchedAddress: "1200 BRICKELL AVE, MIAMI, FL 33131",
        coordinates: { x: -80.1918, y: 25.7617 }
      }] }
    }) })
  });
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("/fema")) return { ok: true, json: async () => ({
      source: "FEMA National Flood Hazard Layer",
      queriedAt: "2026-12-22T00:00:00.000Z",
      coordinates: { lat: 25.7617, lon: -80.1918 }, layer: 28, features: []
    }) };
    if (String(url).includes("/nws")) return { ok: true, json: async () => ({
      source: "NOAA National Weather Service API",
      queriedAt: "2026-12-22T00:00:00.000Z",
      coordinates: { lat: 25.7617, lon: -80.1918 },
      forecastZone: "FLZ172",
      alerts: []
    }) };
    return { ok: true, json: async () => ({ features: [] }) };
  };
  const result = await assessConfirmedPropertyLocation({
    preparedLocation, confirmed: true,
    femaWorkerUrl: "https://example.workers.dev/fema",
    nwsWorkerUrl: "https://example.workers.dev/nws", fetchImpl
  });
  assert.equal(result.coordinatesConfirmed, true);
  assert.equal(result.status, "partial");
  assert.equal(result.climateAssessment.score, null);
  assert.equal(result.climateEvidence.length, 2);
  assert.equal(result.climateEvidence[0].status, "verified");
  assert.equal(result.climateEvidence[1].status, "verified");
  assert.equal(calls.length, 2);
});
