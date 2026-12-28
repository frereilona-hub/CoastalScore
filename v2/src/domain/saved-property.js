// Analyses saved for the Compare page. They stay in this browser.
import { splitUnit } from "./property-record.js";
import { buildClimateDashboard } from "./climate-dashboard.js";

export const SAVED_ANALYSES_KEY = "coastalscore.savedAnalyses.v1";

const plain = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The same home gives the same key, however its unit is written. */
export function propertyKey(address, unit = null) {
  const parts = splitUnit(address);
  return [plain(parts.address), plain(unit || parts.unit)].filter(Boolean).join(" #");
}

/** Names the unit chosen in the list when it is not the one typed. */
export function propertyTitle(address, unit = null) {
  if (!unit || propertyKey(address) === propertyKey(address, unit)) return address;
  const [street, ...rest] = splitUnit(address).address.split(",").map((part) => part.trim());
  return [`${street} #${unit}`, ...rest].join(", ");
}

/** Costs without which a return would look better than it is, and example values. */
export function missingFigures({ inputs, record, examples = [] }) {
  const missing = ["price", "rent"].filter((name) => examples.includes(name));
  if (!Number(inputs.insurance)) missing.push("insurance");
  if (!Number(inputs.tax)) missing.push("tax");
  if (record?.type === "Condo" && !Number(inputs.hoaMonthly)) missing.push("hoa");
  return missing;
}

export function buildSavedAnalysis({ address, record, evidence, scenario, inputs, examples = [], estimated = [], facts = null, pending = 0, now = new Date() }) {
  const find = (metric) => evidence.find((item) => item?.metric === metric && ["verified", "estimated"].includes(item.status))?.value || null;
  const flood = find("fema_nfhl_point_lookup");
  const coast = find("coastal_elevation_sea_level");
  const missing = missingFigures({ inputs, record, examples });
  const shown = scenario.ok && !missing.length;
  return {
    id: propertyKey(address, record?.unit),
    address: propertyTitle(address, record?.unit),
    savedAt: now.toISOString(),
    flood: flood ? {
      zone: (flood.higherOnParcel ? flood.parcelZones[0] : flood.floodZone) || null,
      high: flood.sfha === "T" || Boolean(flood.higherOnParcel), partOfParcel: Boolean(flood.higherOnParcel),
      moderate: /0\.2|shaded/i.test(flood.zoneSubtype || "")
    } : null,
    stormLossPer100k: buildClimateDashboard(evidence).annualLossPer100k,
    elevationFt: coast?.elevationFt ?? null,
    seaLevel: coast?.seaLevel ?? null,
    price: examples.includes("price") ? null : Number(inputs.price) || null,
    monthlyRent: examples.includes("rent") ? null : Number(inputs.monthlyRent) || null,
    tax: Number(inputs.tax) || null,
    noiYieldPct: shown ? scenario.noiYieldPct : null,
    cashFlow: shown ? scenario.cashFlowAfterDebtService : null,
    stressCashFlow: shown ? scenario.stress.cashFlowAfterDebtService : null,
    missing: scenario.ok ? missing : ["inputs"],
    sources: { usable: evidence.filter((item) => ["verified", "estimated"].includes(item?.status)).length, total: evidence.length + pending },
    inputs, examples, estimated, facts,
    // Saved while a source was still loading: a figure may be absent only for that reason.
    ...(pending ? { incomplete: true } : {})
  };
}

export function readSavedAnalyses(storage) {
  try {
    const items = JSON.parse(storage.getItem(SAVED_ANALYSES_KEY) || "[]");
    return Array.isArray(items) ? items.filter((item) => item && typeof item.id === "string" && typeof item.address === "string" && item.inputs) : [];
  } catch { return []; }
}

export const FOLLOW_UP_STATUSES = ["toVisit", "visited", "offer", "bought", "dropped"];
export const NOTE_LENGTH = 1000;

/** The user's own status and private remarks on a property. They must never reach a client page. */
export function saveFollowUp(storage, id, changes, now = new Date()) {
  const items = readSavedAnalyses(storage);
  const item = items.find((saved) => saved.id === id);
  if (!item) return;
  const { status = "", note = "" } = { ...item.followUp, ...changes };
  item.followUp = { status: FOLLOW_UP_STATUSES.includes(status) ? status : "", note: note.slice(0, NOTE_LENGTH), updatedAt: now.toISOString() };
  storage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(items));
}

/** Replaces the record of the same property, but keeps the user's remarks. Throws when the browser refuses to store. */
export function saveAnalysis(storage, item) {
  const items = readSavedAnalyses(storage);
  const index = items.findIndex((saved) => saved.id === item.id);
  if (index < 0) items.push(item);
  else items[index] = items[index].followUp ? { ...item, followUp: items[index].followUp } : item;
  storage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(items));
}

export function removeAnalysis(storage, id) {
  storage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(readSavedAnalyses(storage).filter((item) => item.id !== id)));
}
