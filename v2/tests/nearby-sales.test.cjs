const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = () => import(pathToFileURL(path.join(__dirname, "../src/domain/nearby-sales.js")));
const pin = { latitude: 25.75452, longitude: -80.28415 }, now = new Date("2026-12-31T00:00:00Z");
const row = (id, price, more = {}, x = -80.2829) => ({ attributes: { PARCEL_ID: id, PHY_ADDR1: id + " OBISPO AVE", PHY_ADDR2: " ", TOT_LVG_AR: 2600, SALE_PRC1: price, SALE_YR1: 2025, SALE_MO1: "08", QUAL_CD1: "01", M_PAR_SAL1: " ", ...more }, centroid: { x, y: 25.7546 } });
const answer = (features) => ({ ok: true, json: async () => ({ features }) });
const house = { type: "Single-family home", livingArea: 2500, parcelId: "me", countyNumber: 23 };

test("keeps ordinary sales of other homes, closest first, five at most", async () => {
  const { loadNearbySales } = await load();
  let asked;
  const rows = [row("me", 1), row("far", 9, {}, -80.279), row("odd", 2, { QUAL_CD1: "11" }), row("lot", 3, { M_PAR_SAL1: "C" }), ...[1, 2, 3, 4, 5].map((n) => row("a" + n, n * 1e6, {}, -80.2829 + n / 1e5))];
  const result = await loadNearbySales(pin, house, async (url) => { asked = new URL(url); return answer(rows); }, now);
  assert.deepEqual(result.sales.map(({ price }) => price), [1e6, 2e6, 3e6, 4e6, 5e6]);
  assert.equal(result.sales[0].date, "2025-08");
  assert.match(asked.searchParams.get("where"), /DOR_UC='001' AND SALE_YR1>=2025 .*BETWEEN 1750 AND 3250/);
  assert.doesNotMatch(String(asked), /OWN|MAIL/i);
});

test("asks the county for Miami-Dade condos and leaves odd prices out", async () => {
  const { loadNearbySales } = await load();
  const condo = (id, price) => ({ properties: { FOLIO: id, TRUE_SITE_ADDR: "1400 LINCOLN RD", TRUE_SITE_UNIT: id, BUILDING_HEATED_AREA: 800, DOS_1: "20260804", PRICE_1: price }, geometry: { coordinates: [-80.284, 25.7545] } });
  const from = (prices) => loadNearbySales(pin, { type: "Condo", livingArea: 800, countyNumber: 23 }, async (url) => { assert.match(url, /PaGISView/); return answer(prices.map((price, n) => condo(String(n), price))); }, now);
  const result = await from([68300, 335000, 305000, 400000, 355000]);
  assert.deepEqual([result.county, result.sales.map(({ price }) => price).includes(68300), result.sales.length], [true, false, 4]);
  assert.equal((await from([68300, 335000])).sales.length, 0, "too few to tell an odd price");
});

test("compares nothing without a kind and a size, and says when the source fails", async () => {
  const { loadNearbySales } = await load(), never = async () => { throw new Error("asked"); };
  assert.equal(await loadNearbySales(pin, { ...house, livingArea: null }, never), null);
  assert.equal(await loadNearbySales(pin, { ...house, type: "Land" }, never), null);
  assert.deepEqual(await loadNearbySales(pin, house, never), { status: "unavailable", sales: [] });
  assert.equal((await loadNearbySales(pin, house, async () => ({ ok: true, json: async () => ({ error: {} }) }))).status, "unavailable");
});

test("looks close first, further only when too few sales are found, and keeps the close ones if that fails", async () => {
  const { loadNearbySales } = await load();
  const run = async (close, wide) => {
    const asked = [];
    const result = await loadNearbySales(pin, house, async (url) => { const distance = new URL(url).searchParams.get("distance"); asked.push(distance); if (distance === "400") return answer(close); if (!wide) throw new Error("slow"); return answer(wide); }, now);
    return [asked.join(), result.status, result.sales.length];
  };
  const some = (count) => Array.from({ length: count }, (_, n) => row("b" + n, 1e6 + n));
  assert.deepEqual(await run(some(5), null), ["400", "found", 5]);
  assert.deepEqual(await run(some(2), some(4)), ["400,800", "found", 4]);
  assert.deepEqual(await run(some(2), null), ["400,800", "found", 2]);
  assert.deepEqual(await run([], null), ["400,800", "unavailable", 0]);
  assert.deepEqual(await run([], []), ["400,800", "found", 0]);
});
