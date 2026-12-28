/**
 * Long-term hazard evidence for a confirmed pin.
 *  - FEMA National Risk Index: hurricane, heat and coastal flooding, by Census tract.
 *    Its ratings are not used: they mix in social factors and tract size, so a
 *    waterfront tract can rate "Very Low". Frequencies and building loss rates do not.
 *  - USGS 3D Elevation Program: ground elevation at the pin.
 *  - NOAA Sea Level Rise Viewer: whether the pin is under water at a given rise.
 */
import { createEvidenceRecord, EvidenceStatus } from "./quality.js";

const RISK_INDEX = "https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/National_Risk_Index_Census_Tracts/FeatureServer/0/query";
const ELEVATION = "https://epqs.nationalmap.gov/v1/json";
const ELEVATION_IMAGE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/identify";
const SEA_LEVEL = "https://coast.noaa.gov/arcgis/rest/services/dc_slr/";
export const SEA_LEVEL_STEPS_FT = [1, 2, 3, 4, 5, 6];

const HAZARDS = { hurricane: "HRCN", heat: "HWAV", coastal: "CFLD" };
const measured = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

export async function loadHazardIndex({ latitude, longitude }, fetchImpl = fetch) {
  const base = { metric: "fema_national_risk_index", source: "FEMA National Risk Index", sourceUrl: "https://hazards.fema.gov/nri/map" };
  try {
    const url = new URL(RISK_INDEX);
    url.search = new URLSearchParams({
      geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", returnGeometry: "false", f: "json",
      outFields: "TRACTFIPS,NRI_VER,HRCN_AFREQ,HRCN_ALRB,HWAV_AFREQ,HWAV_ALRB,CFLD_AFREQ,CFLD_ALRB"
    });
    const response = await fetchImpl(url.toString());
    if (!response.ok) throw new Error();
    const row = (await response.json())?.features?.[0]?.attributes;
    if (!row) throw new Error();
    const value = { tract: row.TRACTFIPS, version: row.NRI_VER };
    for (const [name, code] of Object.entries(HAZARDS)) {
      const eventsPerYear = measured(row[code + "_AFREQ"]);
      const lossRate = measured(row[code + "_ALRB"]);
      value[name] = eventsPerYear === null && lossRate === null ? null
        : { eventsPerYear, lossPer100k: lossRate === null ? null : lossRate * 100000 };
    }
    return createEvidenceRecord({
      ...base, value, status: EvidenceStatus.ESTIMATED, observedAt: row.NRI_VER || null,
      geography: "census_tract", method: "Tract containing the confirmed pin",
      limitations: ["Long-term average for the whole Census tract, not for this building. It is not an insurance quote."]
    });
  } catch {
    return createEvidenceRecord({ ...base, status: EvidenceStatus.UNAVAILABLE, limitations: ["The FEMA National Risk Index could not be read for this pin."] });
  }
}

const TILE_ZOOM = 16; // the finest cached level, about 2 m per pixel in Florida

export function tilePosition({ latitude, longitude }) {
  const tiles = 2 ** TILE_ZOOM;
  const x = (longitude + 180) / 360 * tiles;
  const y = (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * tiles;
  return { column: Math.floor(x), row: Math.floor(y), px: Math.floor(x % 1 * 256), py: Math.floor(y % 1 * 256) };
}

/**
 * NOAA draws water depth in blue. Green marks low ground that is not connected
 * to the sea, which is neither flooded nor safe, so it gives no answer.
 */
export function readDepthColor([red, green, blue, alpha]) {
  if (alpha === 0) return false;
  return blue > green && blue > red ? true : null;
}

/** true = water, false = nothing drawn, null = no answer. */
async function isUnderWater(coordinates, feet, fetchImpl) {
  const { column, row, px, py } = tilePosition(coordinates);
  try {
    const response = await fetchImpl(`${SEA_LEVEL}slr_${feet}ft/MapServer/tile/${TILE_ZOOM}/${row}/${column}`);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    return readDepthColor(context.getImageData(px, py, 1, 1).data);
  } catch {
    return null;
  }
}

/**
 * NOAA sometimes returns a blank image even over open water, so a blank only
 * counts as "no water" when every level answered and the ground is high enough.
 */
export function interpretSeaLevel(elevationFt, readings) {
  const wet = readings.filter((reading) => reading.water === true).map((reading) => reading.feet);
  if (wet.length) return { result: "water", feet: Math.min(...wet) };
  const highest = Math.max(...readings.map((reading) => reading.feet));
  const allAnswered = readings.every((reading) => reading.water === false);
  if (allAnswered && elevationFt !== null && elevationFt > highest + 1) return { result: "dry", feet: highest };
  return { result: "inconclusive", feet: null };
}

const FEET_PER_METER = 3.28084;

/**
 * Two USGS servers give the same ground elevation, and each is slow at times. The next one is asked
 * after a while, or at once when the last one fails. The first valid answer is kept.
 */
function readElevation({ latitude, longitude }, fetchImpl, askNextAfterMs) {
  const ask = async (address, parameters, feetPerUnit) => {
    const response = await fetchImpl(`${address}?${new URLSearchParams(parameters)}`);
    const raw = response.ok ? (await response.json())?.value : null;
    const value = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(value) || value <= -1000) throw new Error("No elevation");
    return value * feetPerUnit;
  };
  const point = () => ask(ELEVATION, { x: longitude, y: latitude, units: "Feet", wkid: "4326", includeDate: "false" }, 1);
  const image = () => ask(ELEVATION_IMAGE, {
    geometry: JSON.stringify({ x: longitude, y: latitude, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPoint",
    returnGeometry: "false", returnCatalogItems: "false", f: "json"
  }, FEET_PER_METER);
  const requests = [point, image, point];

  return new Promise((resolve) => {
    let next = 0, failed = 0, timer;
    const finish = (feet) => { clearTimeout(timer); next = requests.length; resolve(feet); };
    const askNext = () => {
      clearTimeout(timer);
      if (next >= requests.length) return;
      requests[next++]().then(finish, () => { if (++failed === requests.length) finish(null); else askNext(); });
      timer = setTimeout(askNext, askNextAfterMs);
    };
    askNext();
  });
}

export async function loadCoastalEvidence(coordinates, { fetchImpl = fetch, readWater = isUnderWater, askNextAfterMs = 4000 } = {}) {
  const elevation = readElevation(coordinates, fetchImpl, askNextAfterMs);
  const readings = Promise.all(SEA_LEVEL_STEPS_FT.map(async (feet) => ({ feet, water: await readWater(coordinates, feet, fetchImpl) })));
  const elevationFt = await elevation;
  const seaLevel = interpretSeaLevel(elevationFt, await readings);
  const base = { metric: "coastal_elevation_sea_level", source: "NOAA Sea Level Rise Viewer · USGS elevation", sourceUrl: "https://coast.noaa.gov/slr/" };
  if (elevationFt === null && seaLevel.result === "inconclusive") {
    return createEvidenceRecord({ ...base, status: EvidenceStatus.UNAVAILABLE, limitations: ["NOAA and USGS could not be read for this pin."] });
  }
  return createEvidenceRecord({
    ...base, value: { elevationFt, seaLevel }, status: EvidenceStatus.ESTIMATED, collectedAt: new Date().toISOString(),
    geography: "point", method: "Ground elevation (NAVD88) and NOAA water-depth map at the pin",
    limitations: ["Screening at one point. It is not an elevation certificate and does not include storm surge."]
  });
}
