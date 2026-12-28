// Saves the compared properties to a file and reads them back on another device.
import { SAVED_ANALYSES_KEY, readSavedAnalyses } from "./saved-property.js";

const FORMAT = "coastalscore-properties";
export const MAX_FILE_BYTES = 5_000_000;
const MAX_ITEMS = 500;

export function buildBackup(items, now = new Date()) {
  return JSON.stringify({ format: FORMAT, version: 1, exportedAt: now.toISOString(), items }, null, 1);
}

export function backupFileName(now = new Date()) {
  const two = (value) => String(value).padStart(2, "0");
  return `coastalscore-biens-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value, length = 120) => typeof value === "string" ? value.slice(0, length) : null;
const number = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
const words = (value) => Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 40)) : [];
const simple = (value) => Object.fromEntries(Object.entries(isObject(value) ? value : {}).slice(0, 40)
  .filter(([, item]) => item === null || ["string", "number", "boolean"].includes(typeof item)).map(([key, item]) => [key, typeof item === "string" ? item.slice(0, 120) : item]));

/** Keeps only the expected fields, so that a damaged file can never break the pages that show them. */
function cleanItem(item) {
  if (!isObject(item) || !text(item.id) || !text(item.address) || !isObject(item.inputs) || !Number.isFinite(Date.parse(item.savedAt))) return null;
  const flood = isObject(item.flood) ? {
    zone: text(item.flood.zone, 20), high: item.flood.high === true, partOfParcel: item.flood.partOfParcel === true,
    ...(typeof item.flood.moderate === "boolean" ? { moderate: item.flood.moderate } : {})
  } : null;
  const sea = isObject(item.seaLevel) && text(item.seaLevel.result, 20) ? { result: text(item.seaLevel.result, 20), feet: number(item.seaLevel.feet) } : null;
  const complete = Array.isArray(item.missing);
  return {
    id: text(item.id, 300), address: text(item.address, 300), savedAt: new Date(item.savedAt).toISOString(), flood,
    // A result without its height would read as "null ft".
    seaLevel: sea && ["water", "dry"].includes(sea.result) && sea.feet === null ? null : sea,
    stormLossPer100k: number(item.stormLossPer100k), elevationFt: number(item.elevationFt),
    price: number(item.price), monthlyRent: number(item.monthlyRent), tax: number(item.tax),
    noiYieldPct: complete ? number(item.noiYieldPct) : null, cashFlow: complete ? number(item.cashFlow) : null, stressCashFlow: complete ? number(item.stressCashFlow) : null,
    missing: complete ? words(item.missing) : ["inputs"],
    sources: { usable: number(item.sources?.usable) ?? 0, total: number(item.sources?.total) ?? 0 },
    inputs: simple(item.inputs), examples: words(item.examples), estimated: words(item.estimated),
    ...(isObject(item.facts) ? { facts: simple(item.facts) } : {})
  };
}

/** The properties of a backup file. Throws when the file is something else. */
export function readBackup(content) {
  const data = JSON.parse(content);
  if (data?.format !== FORMAT || data.version !== 1 || !Array.isArray(data.items)) throw new Error("Not a CoastalScore backup");
  const items = data.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
  if (data.items.length && !items.length) throw new Error("No readable property");
  return items;
}

/** Adds the properties to this browser. For the same property, the most recent record is kept. */
export function mergeBackup(storage, incoming) {
  const items = readSavedAnalyses(storage);
  const result = { added: 0, updated: 0, kept: 0 };
  for (const item of incoming) {
    const index = items.findIndex((saved) => saved.id === item.id);
    if (index < 0) { items.push(item); result.added += 1; }
    else if (Date.parse(item.savedAt) > (Date.parse(items[index].savedAt) || 0)) { items[index] = item; result.updated += 1; }
    else result.kept += 1;
  }
  storage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(items));
  return result;
}
