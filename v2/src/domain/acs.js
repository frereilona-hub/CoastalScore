/**
 * 2024 ACS 5-year neighborhood indicators for a Census tract.
 * Values are tract-level estimates, not property-level facts.
 */
const ACS_ROOT = "https://api.census.gov/data/2024/acs/acs5";
const VARIABLES = [
  "NAME", "B01003_001E", "B01003_001M", "B19013_001E", "B19013_001M",
  "B25001_001E", "B25001_001M", "B25002_001E", "B25002_001M",
  "B25002_003E", "B25002_003M", "B25064_001E", "B25064_001M", "B15003_001E", "B15003_001M", "B15003_022E", "B15003_022M", "B15003_023E", "B15003_023M", "B15003_024E", "B15003_024M", "B15003_025E", "B15003_025M"
];
const SOURCE = "U.S. Census Bureau — 2024 ACS 5-Year Estimates";

export function buildAcsTractUrl(geoid) {
  const id = String(geoid || "");
  if (!/^\d{11}$/.test(id)) throw new Error("A valid 11-digit Census tract GEOID is required.");
  const state = id.slice(0, 2), county = id.slice(2, 5), tract = id.slice(5);
  const url = new URL(ACS_ROOT);
  url.searchParams.set("get", VARIABLES.join(","));
  url.searchParams.set("for", `tract:${tract}`);
  url.searchParams.set("in", `state:${state} county:${county}`);
  return url.toString();
}

export function normalizeAcsTractResponse(payload, geoid, observedAt = new Date().toISOString()) {
  if (!Array.isArray(payload) || payload.length < 2 || !Array.isArray(payload[0]) || !Array.isArray(payload[1])) {
    return unavailable(geoid, "ACS response was malformed.");
  }
  const headers = payload[0], row = payload[1];
  if (headers.length !== row.length || !headers.includes("NAME")) return unavailable(geoid, "ACS response columns did not match.");
  const values = Object.fromEntries(headers.map((key, index) => [key, row[index]]));
  const state = String(values.state || ""), county = String(values.county || ""), tract = String(values.tract || "");
  if (!/^\d{2}$/.test(state) || !/^\d{3}$/.test(county) || !/^\d{6}$/.test(tract) || state + county + tract !== geoid) {
    return unavailable(geoid, "ACS response did not match the requested Census tract.");
  }
  const estimate = (key) => parseEstimate(values[key]);
  const population = estimate("B01003_001E");
  const income = estimate("B19013_001E");
  const housingUnits = estimate("B25001_001E");
  const occupiedAndVacantTotal = estimate("B25002_001E");
  const vacantUnits = estimate("B25002_003E");
  const medianGrossRent = estimate("B25064_001E");
  const educationPopulation = estimate("B15003_001E");
  const degreeParts = ["022","023","024","025"].map((code) => ({
    estimate: estimate(`B15003_${code}E`), moe: estimate(`B15003_${code}M`)
  }));
  const degreeCount = degreeParts.every((part) => part.estimate !== null)
    ? degreeParts.reduce((sum, part) => sum + part.estimate, 0) : null;
  const degreeMoe = degreeParts.every((part) => part.moe !== null)
    ? Math.sqrt(degreeParts.reduce((sum, part) => sum + part.moe ** 2, 0)) : null;
  const educationMoe = estimate("B15003_001M");
  const degreeRate = educationPopulation !== null && educationPopulation > 0 && degreeCount !== null
    ? degreeCount / educationPopulation * 100 : null;
  const degreeRateMoe = degreeRate !== null && degreeMoe !== null && educationMoe !== null
    ? (Math.sqrt(Math.max(0, degreeMoe ** 2 - (degreeRate / 100) ** 2 * educationMoe ** 2)) / educationPopulation) * 100
    : null;
  const vacancyRate = occupiedAndVacantTotal !== null && vacantUnits !== null && occupiedAndVacantTotal > 0
    ? (vacantUnits / occupiedAndVacantTotal) * 100 : null;
  return {
    status: "available", geoid, geography: values.NAME || `Census tract ${geoid}`,
    year: 2024, survey: "ACS 5-Year Estimates", source: SOURCE,
    sourceUrl: `https://api.census.gov/data/2024/acs/acs5?get=NAME&for=tract:${tract}&in=state:${state}%20county:${county}`,
    observedAt,
    metrics: {
      population: { estimate: population, marginOfError: estimate("B01003_001M"), unit: "people" },
      medianHouseholdIncome: { estimate: income, marginOfError: estimate("B19013_001M"), unit: "USD/year" },
      housingUnits: { estimate: housingUnits, marginOfError: estimate("B25001_001M"), unit: "units" },
      vacantUnits: { estimate: vacantUnits, marginOfError: estimate("B25002_003M"), unit: "units" },
      vacancyRate: { estimate: vacancyRate, marginOfError: null, unit: "percent", derived: true },
      medianGrossRent: { estimate: medianGrossRent, marginOfError: estimate("B25064_001M"), unit: "USD/month" },
      population25Plus: { estimate: educationPopulation, marginOfError: educationMoe, unit: "people" },
      bachelorsOrHigherRate: { estimate: degreeRate, marginOfError: degreeRateMoe, unit: "percent", derived: true }
    },
    limitations: [
      "These are statistical estimates for the entire Census tract, not measurements of the property or its building.",
      "ACS 5-year estimates pool survey responses across five years; margins of error should be considered.",
      "A missing or suppressed estimate is shown as unavailable, never as zero."
    ]
  };
}

function parseEstimate(value) {
  if (value === null || value === undefined || value === "" || value === "-") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function unavailable(geoid, reason) {
  return { status: "unavailable", geoid: String(geoid || ""), source: SOURCE, year: 2024, metrics: null, limitations: [reason] };
}

export async function fetchAcsTract({ geoid, proxyUrl, fetchImpl = fetch }) {
  let target;
  try { target = buildAcsTractUrl(geoid); }
  catch (error) { return unavailable(geoid, error.message); }
  const proxy = String(proxyUrl || "").trim();
  if (!proxy) return unavailable(geoid, "A controlled Census proxy URL is not configured.");
  try {
    const endpoint = new URL(proxy);
    if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error("Census proxy URL must use HTTP or HTTPS.");
    endpoint.searchParams.set("target", target);
    const response = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(geoid, `Census proxy returned HTTP ${response.status}.`);
    return normalizeAcsTractResponse(await response.json(), geoid);
  } catch (error) { return unavailable(geoid, error?.message || "ACS request failed."); }
}
