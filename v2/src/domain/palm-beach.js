/**
 * Palm Beach County. The county map gives the parcel and its last sale, but no public
 * table lists bedrooms: they are only on the Property Appraiser's page of each building.
 * That page also names the owner. Only the room counts are read from it, one property
 * at a time, and nothing else is kept, shown or stored.
 */
import { refineParcelAddress } from "./parcel-address.js";

export const PALM_BEACH = 60;
export const PALM_BEACH_LAYER = "https://services1.arcgis.com/ZWOoUZbtaYePLlPw/arcgis/rest/services/Parcels_and_Property_Details_WebMercator/FeatureServer/0/query";
export const PALM_BEACH_FIELDS = "PARCEL_NUMBER,CONDO,PRICE,SALE_DATE,INSTRUMENT";
export const PALM_BEACH_PARCEL = /^\d{17}$/;
const BUILDING_PAGE = "https://pbcpao.gov/Property/printBD";
const MAX_BUILDINGS = 4;
const MINIMUM_MARKET_SALE = 1000;

/** A box around the county: its edges also hold a few places next to it. */
export const nearPalmBeach = ({ latitude, longitude }) => latitude > 26.31 && latitude < 26.98 && longitude > -80.89 && longitude < -80.02;

export const refinePalmBeachLocation = (geocode, fetchImpl = fetch) => refineParcelAddress(geocode, {
  near: nearPalmBeach, layers: [PALM_BEACH_LAYER], id: "PARCEL_NUMBER", pattern: PALM_BEACH_PARCEL,
  fields: ["STREET_NUMBER", "PRE_DIR", "STREET_NAME", "STREET_SUFFIX_ABBR", "POST_DIR"],
  source: "Palm Beach County", sourceUrl: "https://pbcpao.gov/"
}, fetchImpl);

/** The county gives one price per parcel, without saying if the sale was ordinary: only warranty deeds are kept. */
export function palmBeachSale(row) {
  const price = Number(row?.PRICE);
  if (!(price >= MINIMUM_MARKET_SALE) || row.INSTRUMENT !== "WD") return null;
  return { price, date: typeof row.SALE_DATE === "number" ? new Date(row.SALE_DATE).toISOString().slice(0, 7) : null };
}

/** Number written next to a label; null when the label or the number is missing. */
function readCount(html, label) {
  const match = html.match(new RegExp(`>\\s*${label}\\s*</td>\\s*<td[^>]*>\\s*(\\d+)\\s*</td>`, "i"));
  return match ? Number(match[1]) : null;
}

/** Null: no such building. A county 0 or a blank means "not recorded", never "none". */
export function readRooms(html) {
  const text = String(html || "");
  if (!/>\s*(?:Bldg Type|No of Bedroom\(s\))\s*</i.test(text)) return null;
  const full = readCount(text, "(?:Full Baths|No of Bath\\(s\\))");
  return {
    beds: readCount(text, "(?:Bed Rooms|No of Bedroom\\(s\\))") || null,
    baths: full ? full + (readCount(text, "(?:Half Baths|No of Half Bath\\(s\\))") || 0) / 2 : null
  };
}

/** Fills the bedrooms and bathrooms of a Palm Beach record. True when something was added. */
export async function addPalmBeachRooms(record, fetchImpl = fetch) {
  if (record?.countyNumber !== PALM_BEACH || record.beds || record.baths || !record.yearBuilt || !PALM_BEACH_PARCEL.test(record.parcelId || "")) return false;
  const building = async (number) => {
    const response = await fetchImpl(`${BUILDING_PAGE}?parcelId=${record.parcelId}&buildingNumber=${number}`);
    if (!response.ok) throw new Error("Building page returned HTTP " + response.status + ".");
    return readRooms(await response.text());
  };
  try {
    // A guest house is a second building of the same home, so its rooms are added.
    const buildings = record.unit || record.type === "Condo" ? [await building(1)] : await Promise.all([building(1), building(2)]);
    while (buildings.length > 1 && buildings.at(-1)) {
      if (buildings.length === MAX_BUILDINGS) return false;
      buildings.push(await building(buildings.length + 1));
    }
    const found = buildings.filter(Boolean);
    const total = (key) => found.reduce((sum, item) => sum + (item[key] || 0), 0) || null;
    record.beds = total("beds");
    record.baths = total("baths");
    return Boolean(record.beds || record.baths);
  } catch { return false; }
}
