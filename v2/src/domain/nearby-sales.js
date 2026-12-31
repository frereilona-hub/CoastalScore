/**
 * Recent sales of similar homes around the pin, from public records: at most five, closest first.
 * The state file covers Florida and keeps only the sales its appraisers count as ordinary.
 * It has no Miami-Dade condo units, so those come from the county, which does not say if a sale was ordinary.
 */
import { COUNTY_LAYER, STATE_LAYER } from "./property-record.js";
import { fetchCounty } from "./county-fields.js";

const NEAR_M = 400, RADIUS_M = 800, SHOWN = 5, SIZE_GAP = 0.3, MINIMUM_PRICE = 10_000, MIAMI_DADE = 23;
const USE_CODES = { "Single-family home": "001", Condo: "004" };
const ORDINARY = ["01", "02"]; // qualification codes of the Department of Revenue
const TIMEOUT = 20_000;

function metres(a, b) {
  const rad = Math.PI / 180;
  return Math.hypot((b.longitude - a.longitude) * rad * Math.cos((a.latitude + b.latitude) / 2 * rad), (b.latitude - a.latitude) * rad) * 6_371_000;
}

const month = (year, number) => year + "-" + String(number).trim().padStart(2, "0");

function fromState({ attributes: a, centroid }) {
  if (!centroid || !ORDINARY.includes(a.QUAL_CD1) || a.M_PAR_SAL1 === "C") return null; // "C": one price for several parcels
  return { id: a.PARCEL_ID, address: [a.PHY_ADDR1, a.PHY_ADDR2].map((part) => String(part || "").trim()).filter(Boolean).join(" "), street: String(a.PHY_ADDR1 || "").trim(),
    price: Number(a.SALE_PRC1), area: Number(a.TOT_LVG_AR), date: month(a.SALE_YR1, a.SALE_MO1), latitude: centroid.y, longitude: centroid.x };
}

function fromCounty({ properties: a, geometry }) {
  const [longitude, latitude] = geometry?.coordinates || [], street = String(a.TRUE_SITE_ADDR || "").trim(), unit = String(a.TRUE_SITE_UNIT || "").trim();
  return { id: a.FOLIO, address: street + (unit ? " #" + unit : ""), street, price: Number(a.PRICE_1), area: Number(a.BUILDING_HEATED_AREA), date: month(a.DOS_1.slice(0, 4), a.DOS_1.slice(4, 6)), latitude, longitude };
}

/** Shares between relatives and grouped sales give odd prices: far from the usual price per square foot, they are left out. */
function withoutOddPrices(sales) {
  if (sales.length < 5) return [];
  const rates = sales.map((sale) => sale.price / sale.area).sort((a, b) => a - b), middle = rates[Math.floor(rates.length / 2)];
  return sales.filter((sale) => sale.price / sale.area > middle / 2 && sale.price / sale.area < middle * 2);
}

/** Null when there is nothing to compare with: another kind of property, or an unknown size. */
export async function loadNearbySales(coordinates, record, fetchImpl = fetch, now = new Date()) {
  const use = USE_CODES[record?.type], area = record?.livingArea;
  if (!use || !area) return null;
  const since = now.getUTCFullYear() - 1, low = Math.round(area * (1 - SIZE_GAP)), high = Math.round(area * (1 + SIZE_GAP));
  const county = use === "004" && record.countyNumber === MIAMI_DADE;
  const patient = (address) => fetchImpl(address, { timeout: TIMEOUT });

  /** The closest sales within that distance, or null when the source does not answer. */
  async function within(distance) {
    const url = new URL(county ? COUNTY_LAYER : STATE_LAYER);
    url.search = new URLSearchParams({
      geometry: `${coordinates.longitude},${coordinates.latitude}`, geometryType: "esriGeometryPoint", inSR: "4326", outSR: "4326",
      spatialRel: "esriSpatialRelIntersects", distance: String(distance), units: "esriSRUnit_Meter",
      ...(county ? {
        f: "geojson", returnGeometry: "true", outFields: "FOLIO,TRUE_SITE_ADDR,TRUE_SITE_UNIT,BUILDING_HEATED_AREA,DOS_1,PRICE_1",
        where: `CONDO_FLAG='Y' AND DOS_1>='${since}0101' AND PRICE_1>=${MINIMUM_PRICE} AND BUILDING_HEATED_AREA BETWEEN ${low} AND ${high}`
      } : {
        f: "json", returnGeometry: "false", returnCentroid: "true", outFields: "PARCEL_ID,PHY_ADDR1,PHY_ADDR2,TOT_LVG_AR,SALE_PRC1,SALE_YR1,SALE_MO1,QUAL_CD1,M_PAR_SAL1",
        where: `DOR_UC='${use}' AND SALE_YR1>=${since} AND SALE_PRC1>=${MINIMUM_PRICE} AND QUAL_CD1 IN ('01','02') AND TOT_LVG_AR BETWEEN ${low} AND ${high}`
      })
    });
    try {
      const response = await (county ? fetchCounty(url.toString(), patient) : patient(url.toString()));
      const payload = response.ok ? await response.json() : null;
      if (!Array.isArray(payload?.features)) return null;
      const all = payload.features.map(county ? fromCounty : fromState)
        .filter((sale) => sale && sale.id !== record.parcelId && sale.address && sale.price > 0 && sale.area > 0 && Number.isFinite(sale.latitude))
        .map((sale) => ({ ...sale, metres: metres(coordinates, sale) }));
      return (county ? withoutOddPrices(all) : all).sort((a, b) => a.metres - b.metres || b.date.localeCompare(a.date)).slice(0, SHOWN)
        .map(({ address, price, area: size, date, metres: away }) => ({ address, price, area: size, date, metres: Math.round(away) }));
    } catch { return null; }
  }

  // Among towers the state file takes more than 50 s at 800 m and 3 s at 400 m: look close first, further only if needed.
  // The county file is quick, and needs many sales to tell which prices are odd.
  const near = county ? null : await within(NEAR_M);
  const sales = near?.length === SHOWN ? near : await within(RADIUS_M) || near;
  return sales?.length || sales && sales !== near ? { status: "found", since, county, sales } : { status: "unavailable", sales: [] };
}
