/**
 * Census tract neighborhood snapshot using official ACS 5-year estimates.
 * These are area-level survey estimates, not property-level facts or real-time market data.
 */
const GEOCODER_ROOT = "https://geocoding.geo.census.gov/geocoder/geographies/coordinates";
// The Census data API now requires a key, which a public page cannot keep secret.
// Census Reporter republishes the same ACS tables without one.
const ACS_ROOT = "https://api.censusreporter.org/1.0/data/show/acs2024_5yr";
export const ACS_PERIOD = "2020–2024";
export const ACS_SOURCE = "U.S. Census Bureau · 2024 ACS 5-year, via Census Reporter";
const TABLES = {
  population: "B01003", medianAge: "B01002", medianHouseholdIncome: "B19013",
  medianHomeValue: "B25077", medianGrossRent: "B25064"
};
const TENURE_TABLE = "B25003";

export function buildCensusGeographyUrl(coordinates) {
  const latitude = Number(coordinates?.latitude);
  const longitude = Number(coordinates?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error("Valid confirmed latitude and longitude are required.");
  }
  const url = new URL(GEOCODER_ROOT);
  url.searchParams.set("x", String(longitude));
  url.searchParams.set("y", String(latitude));
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");
  return url.toString();
}

export function normalizeCensusTract(payload) {
  const geographies = payload?.result?.geographies || {};
  const tracts = geographies["Census Tracts"] || geographies["Census Tract"] || [];
  const tract = Array.isArray(tracts) ? tracts[0] : null;
  const state = String(tract?.STATE || "");
  const county = String(tract?.COUNTY || "");
  const tractCode = String(tract?.TRACT || "");
  if (!/^\d{2}$/.test(state) || !/^\d{3}$/.test(county) || !/^\d{6}$/.test(tractCode)) {
    return { status: "unavailable", tract: null, reason: "The Census Geocoder did not return a valid census tract for this pin." };
  }
  return {
    status: "matched",
    tract: { state, county, tract: tractCode, name: tract.NAME || null, geoid: state + county + tractCode },
    source: "U.S. Census Bureau Geocoder",
    sourceUrl: "https://geocoding.geo.census.gov/geocoder/"
  };
}

export function buildAcsUrl(tract) {
  if (!/^\d{11}$/.test(String(tract?.geoid || ""))) throw new Error("A valid Census tract code is required.");
  const url = new URL(ACS_ROOT);
  url.searchParams.set("table_ids", [...Object.values(TABLES), TENURE_TABLE].join(","));
  url.searchParams.set("geo_ids", "14000US" + tract.geoid);
  return url.toString();
}

function estimate(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function normalizeAcsData(payload, tract) {
  const geoId = "14000US" + tract?.geoid;
  const tables = payload?.data?.[geoId];
  if (!tables) return { status: "unavailable", metrics: null, reason: "The ACS service returned an unexpected response." };
  const read = (table, line = "001") => ({
    value: estimate(tables[table]?.estimate?.[table + line]),
    marginOfError: estimate(tables[table]?.error?.[table + line])
  });
  const metrics = Object.fromEntries(Object.entries(TABLES).map(([name, table]) => [name, read(table)]));
  const households = read(TENURE_TABLE).value;
  const share = (line) => {
    const count = read(TENURE_TABLE, line).value;
    return { value: households && count !== null ? count / households * 100 : null, marginOfError: null };
  };
  metrics.ownerOccupiedPct = share("002");
  metrics.renterOccupiedPct = share("003");
  if (Object.values(metrics).every(item => item.value === null)) {
    return { status: "unavailable", metrics: null, reason: "The ACS tract record contains no usable estimates." };
  }
  return {
    status: "estimated",
    geographyName: payload.geography?.[geoId]?.name || tract?.name || "Census tract",
    tract,
    metrics,
    source: ACS_SOURCE,
    sourceUrl: "https://censusreporter.org/profiles/" + geoId + "/",
    dataPeriod: ACS_PERIOD,
    dataset: "ACS 5-Year Detailed Tables",
    collectedAt: new Date().toISOString(),
    limitations: [
      "These are estimates for the entire Census tract, not for the individual property or its immediate block.",
      "ACS 5-year estimates combine survey responses collected over 2020–2024 and are not real-time market data.",
      "Margins of error are shown where published; small-area estimates can be imprecise.",
      "Median gross rent is a neighborhood-wide survey statistic, not a rent comparable or property valuation.",
      "This dataset does not measure crime, school quality, walkability, insurance cost or property-level safety."
    ]
  };
}

export async function loadNeighborhoodSnapshot({ coordinates, censusWorkerUrl, censusLookup = null, fetchImpl = fetch }) {
  const workerUrl = String(censusWorkerUrl || "").trim();
  if (!workerUrl && !censusLookup) {
    return {
      status: "unavailable", metrics: null,
      reason: "Neighborhood statistics need the Census Worker URL. Deploy the included census-worker.js and enter its URL under Advanced setup → Data connections."
    };
  }
  let endpoint = null;
  try {
    if (workerUrl) {
      endpoint = new URL(workerUrl);
      if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error();
      endpoint.searchParams.set("target", buildCensusGeographyUrl(coordinates));
    }
  } catch {
    return { status: "unavailable", metrics: null, reason: "Enter a valid Census Worker URL to retrieve the neighborhood tract." };
  }
  try {
    let geography;
    if (endpoint) {
      const geoResponse = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
      if (!geoResponse.ok) throw new Error("Census geography lookup returned HTTP " + geoResponse.status + ".");
      geography = await geoResponse.json();
    } else {
      geography = await censusLookup(buildCensusGeographyUrl(coordinates));
    }
    const tractResult = normalizeCensusTract(geography);
    if (tractResult.status !== "matched") return { status: "unavailable", metrics: null, reason: tractResult.reason };
    const acsResponse = await fetchImpl(buildAcsUrl(tractResult.tract), { headers: { Accept: "application/json" } });
    if (!acsResponse.ok) throw new Error("ACS data service returned HTTP " + acsResponse.status + ".");
    return normalizeAcsData(await acsResponse.json(), tractResult.tract);
  } catch (error) {
    return { status: "unavailable", metrics: null, reason: error?.message || "Neighborhood data could not be retrieved." };
  }
}
