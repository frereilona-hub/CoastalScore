/**
 * Census tract neighborhood snapshot using official ACS 5-year estimates.
 * These are area-level survey estimates, not property-level facts or real-time market data.
 */
const GEOCODER_ROOT = "https://geocoding.geo.census.gov/geocoder/geographies/coordinates";
const ACS_ROOT = "https://api.census.gov/data/2024/acs/acs5/profile";
export const ACS_YEAR = 2024;
export const ACS_PERIOD = "2020–2024";
export const ACS_SOURCE = "U.S. Census Bureau · 2024 ACS 5-year Data Profile";
const VARIABLES = [
  "NAME",
  "DP05_0001E", "DP05_0001M",
  "DP05_0018E", "DP05_0018M",
  "DP03_0062E", "DP03_0062M",
  "DP04_0089E", "DP04_0089M",
  "DP04_0134E", "DP04_0134M",
  "DP04_0046PE", "DP04_0046PM",
  "DP04_0047PE", "DP04_0047PM"
];
const SOURCE_URL = "https://www.census.gov/programs-surveys/acs/data/data-via-api.html";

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

export function buildAcsProfileUrl(tract, year = ACS_YEAR) {
  if (!tract || !/^\d{2}$/.test(String(tract.state)) ||
      !/^\d{3}$/.test(String(tract.county)) || !/^\d{6}$/.test(String(tract.tract))) {
    throw new Error("A valid Census state, county and tract code is required.");
  }
  if (Number(year) !== ACS_YEAR) throw new Error("Unsupported ACS vintage.");
  const url = new URL(ACS_ROOT);
  url.searchParams.set("get", VARIABLES.join(","));
  url.searchParams.set("for", "tract:" + tract.tract);
  url.searchParams.set("in", "state:" + tract.state + " county:" + tract.county);
  return url.toString();
}

function estimate(value) {
  if (value === null || value === undefined || value === "" || ["-666666666","-888888888","-999999999","-"].includes(String(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function normalizeAcsProfile(payload, tract) {
  if (!Array.isArray(payload) || payload.length < 2 || !Array.isArray(payload[0]) || !Array.isArray(payload[1])) {
    return { status: "unavailable", metrics: null, reason: "The ACS API returned an unexpected response." };
  }
  const [headers, values] = payload;
  const record = Object.fromEntries(headers.map((key, index) => [key, values[index]]));
  const fields = {
    population: ["DP05_0001E", "DP05_0001M"],
    medianAge: ["DP05_0018E", "DP05_0018M"],
    medianHouseholdIncome: ["DP03_0062E", "DP03_0062M"],
    medianHomeValue: ["DP04_0089E", "DP04_0089M"],
    medianGrossRent: ["DP04_0134E", "DP04_0134M"],
    ownerOccupiedPct: ["DP04_0046PE", "DP04_0046PM"],
    renterOccupiedPct: ["DP04_0047PE", "DP04_0047PM"]
  };
  const metrics = {};
  for (const [name, [estimateKey, marginKey]] of Object.entries(fields)) {
    metrics[name] = { value: estimate(record[estimateKey]), marginOfError: estimate(record[marginKey]) };
  }
  if (Object.values(metrics).every(item => item.value === null)) {
    return { status: "unavailable", metrics: null, reason: "The ACS tract record contains no usable estimates." };
  }
  return {
    status: "estimated",
    geographyName: record.NAME || tract?.name || "Census tract",
    tract,
    metrics,
    source: ACS_SOURCE,
    sourceUrl: SOURCE_URL,
    dataPeriod: ACS_PERIOD,
    dataset: "ACS 5-Year Data Profile",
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

export async function loadNeighborhoodSnapshot({ coordinates, censusWorkerUrl, fetchImpl = fetch }) {
  const workerUrl = String(censusWorkerUrl || "").trim();
  if (!workerUrl) {
    return {
      status: "unavailable", metrics: null,
      reason: "Neighborhood statistics need the Census Worker URL. Deploy the included census-worker.js and enter its URL under Advanced setup → Data connections."
    };
  }
  let endpoint;
  try {
    endpoint = new URL(workerUrl);
    if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error();
    endpoint.searchParams.set("target", buildCensusGeographyUrl(coordinates));
  } catch {
    return { status: "unavailable", metrics: null, reason: "Enter a valid Census Worker URL to retrieve the neighborhood tract." };
  }
  try {
    const geoResponse = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (!geoResponse.ok) throw new Error("Census geography lookup returned HTTP " + geoResponse.status + ".");
    const tractResult = normalizeCensusTract(await geoResponse.json());
    if (tractResult.status !== "matched") return { status: "unavailable", metrics: null, reason: tractResult.reason };
    const acsResponse = await fetchImpl(buildAcsProfileUrl(tractResult.tract), { headers: { Accept: "application/json" } });
    if (!acsResponse.ok) throw new Error("Census ACS API returned HTTP " + acsResponse.status + ".");
    return normalizeAcsProfile(await acsResponse.json(), tractResult.tract);
  } catch (error) {
    return { status: "unavailable", metrics: null, reason: error?.message || "Neighborhood data could not be retrieved." };
  }
}
