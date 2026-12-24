/**
 * Neighborhood indicators from the Census Reporter API, sourced from ACS 2024 5-year estimates.
 * Census Reporter republishes Census Bureau ACS estimates and margins of error.
 * Values describe a Census tract, not an individual property.
 */
const API_ROOT = "https://api.censusreporter.org/1.0/data/show/acs2024_5yr";
const TABLES = ["B01003","B19013","B25001","B25002","B25064","B15003"];
const SOURCE = "U.S. Census Bureau — 2024 ACS 5-Year Estimates, accessed via Census Reporter";

export function buildAcsTractUrl(geoid) {
  const id = String(geoid || "");
  if (!/^\\d{11}$/.test(id)) throw new Error("A valid 11-digit Census tract GEOID is required.");
  const url = new URL(API_ROOT);
  url.searchParams.set("table_ids", TABLES.join(","));
  url.searchParams.set("geo_ids", `14000US${id}`);
  return url.toString();
}

function numeric(value) {
  if (value === null || value === undefined || value === "" || value === "-") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function tableValue(data, table, column, kind = "estimate") {
  return numeric(data?.[table]?.[kind]?.[column]);
}
function metric(data, table, column) {
  return {
    estimate: tableValue(data, table, column, "estimate"),
    marginOfError: tableValue(data, table, column, "error")
  };
}

export function normalizeAcsTractResponse(payload, geoid, observedAt = new Date().toISOString()) {
  const id = String(geoid || "");
  const geographyId = `14000US${id}`;
  const tables = payload?.data?.[geographyId];
  if (!/^\\d{11}$/.test(id) || !tables || !payload?.release?.id) {
    return unavailable(geoid, "Census Reporter returned incomplete data or a different geography.");
  }
  const population = metric(tables, "B01003", "B01003001");
  const income = metric(tables, "B19013", "B19013001");
  const housingUnits = metric(tables, "B25001", "B25001001");
  const totalUnits = metric(tables, "B25002", "B25002001");
  const vacantUnits = metric(tables, "B25002", "B25002003");
  const medianGrossRent = metric(tables, "B25064", "B25064001");
  const educationPopulation = metric(tables, "B15003", "B15003001");
  const degreeParts = ["022","023","024","025"].map(code => metric(tables, "B15003", `B15003${code}`));
  const degreeCount = degreeParts.every(part => part.estimate !== null)
    ? degreeParts.reduce((sum, part) => sum + part.estimate, 0) : null;
  const degreeMoe = degreeParts.every(part => part.marginOfError !== null)
    ? Math.sqrt(degreeParts.reduce((sum, part) => sum + part.marginOfError ** 2, 0)) : null;
  const degreeRate = educationPopulation.estimate > 0 && degreeCount !== null
    ? degreeCount / educationPopulation.estimate * 100 : null;
  const degreeRateMoe = degreeRate !== null && degreeMoe !== null && educationPopulation.marginOfError !== null
    ? Math.sqrt(Math.max(0, degreeMoe ** 2 - (degreeRate / 100) ** 2 * educationPopulation.marginOfError ** 2)) /
      educationPopulation.estimate * 100 : null;
  const vacancyRate = totalUnits.estimate > 0 && vacantUnits.estimate !== null
    ? vacantUnits.estimate / totalUnits.estimate * 100 : null;
  const name = payload.geography?.[geographyId]?.name || `Census tract ${id}`;
  const year = Number(String(payload.release.id).match(/acs(\\d{4})/)?.[1]) || 2024;
  return {
    status: "available", geoid: id, geography: name, year,
    survey: "ACS 5-Year Estimates", source: SOURCE,
    sourceUrl: `https://censusreporter.org/profiles/14000US${id}/`,
    observedAt, providerRelease: payload.release.id,
    metrics: {
      population: { ...population, unit: "people" },
      medianHouseholdIncome: { ...income, unit: "USD/year" },
      housingUnits: { ...housingUnits, unit: "units" },
      vacantUnits: { ...vacantUnits, unit: "units" },
      vacancyRate: { estimate: vacancyRate, marginOfError: null, unit: "percent", derived: true },
      medianGrossRent: { ...medianGrossRent, unit: "USD/month" },
      population25Plus: { ...educationPopulation, unit: "people" },
      bachelorsOrHigherRate: { estimate: degreeRate, marginOfError: degreeRateMoe, unit: "percent", derived: true }
    },
    limitations: [
      "These are statistical estimates for the entire Census tract, not measurements of the property or its building.",
      "ACS 5-year estimates pool survey responses across five years; margins of error should be considered.",
      "Data is delivered by Census Reporter, an independent third-party API using Census Bureau ACS data; verify material decisions against the official Census source.",
      "A missing or suppressed estimate is shown as unavailable, never as zero."
    ]
  };
}

export async function fetchAcsTract({ geoid, proxyUrl, fetchImpl = fetch }) {
  let target;
  try { target = buildAcsTractUrl(geoid); }
  catch (error) { return unavailable(geoid, error.message); }
  const proxy = String(proxyUrl || "").trim();
  if (!proxy) return unavailable(geoid, "A Census Worker URL is required to retrieve neighborhood data.");
  try {
    const endpoint = new URL(proxy);
    if (!["https:", "http:"].includes(endpoint.protocol)) throw new Error("Census Worker URL must use HTTP or HTTPS.");
    endpoint.searchParams.set("target", target);
    const response = await fetchImpl(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(geoid, `Census Worker returned HTTP ${response.status}.`);
    return normalizeAcsTractResponse(await response.json(), geoid);
  } catch (error) { return unavailable(geoid, error?.message || "Neighborhood data request failed."); }
}

function unavailable(geoid, reason) {
  return { status: "unavailable", geoid: String(geoid || ""), source: SOURCE, year: 2024, metrics: null, limitations: [reason] };
}
