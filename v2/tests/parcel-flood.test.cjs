const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../src/domain", file)).href);

const geometry = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] };
const outline = { features: [{ geometry }] };
const zone = (floodZone, sfha) => ({ metric: "fema_nfhl_point_lookup", status: "verified", value: { floodZone, sfha, zoneSubtype: "" } });

test("a parcel drawn in several pieces is taken as a whole", async () => {
  const { samplePoints } = await load("parcel-flood.js");
  const { joinPieces, pointInside } = await load("parcel-pin.js");
  const square = (x, side) => ({ geometry: { type: "Polygon", coordinates: [[[x, 0], [x + side, 0], [x + side, side], [x, side], [x, 0]]] } });
  const lot = joinPieces([square(0, 1), square(50, 10), square(50, 10)]);
  assert.equal(lot.coordinates.length, 2, "the same piece is not counted twice");
  assert.equal(pointInside(lot).longitude, 55, "the pin goes to the largest piece");
  const points = samplePoints(lot);
  assert.equal(points.length, 8);
  assert.equal(points.filter(({ longitude }) => longitude < 2).length, 1, "the small piece is checked too");
  assert.equal(joinPieces([]), null);
});

test("points are inside the parcel and limited in number", async () => {
  const { samplePoints } = await load("parcel-flood.js");
  const points = samplePoints(geometry);
  assert.equal(points.length, 8);
  assert.ok(points.every(({ latitude, longitude }) => latitude > 0 && latitude < 10 && longitude > 0 && longitude < 10));
  assert.deepEqual(samplePoints(null), []);
});

test("a high-risk zone elsewhere on the parcel is reported", async () => {
  const { addParcelZones } = await load("parcel-flood.js");
  const { assessFloodScreening } = await load("scores.js");
  const { buildClimateDashboard } = await load("climate-dashboard.js");
  const record = await addParcelZones(zone("X", "F"), outline, async ({ longitude }) => longitude > 8 ? zone("VE", "T") : zone("AE", "T"));
  assert.deepEqual(record.value.parcelZones, ["VE", "AE", "X"]);
  assert.equal(record.value.floodZone, "X");
  assert.equal(assessFloodScreening(record).score, 80);
  assert.match(buildClimateDashboard([record]).flood.detail, /Zones found on the parcel: VE, AE, X/);
});

test("one single zone changes nothing, and silence is stated", async () => {
  const { addParcelZones } = await load("parcel-flood.js");
  const { buildClimateDashboard } = await load("climate-dashboard.js");
  const same = await addParcelZones(zone("X", "F"), outline, async () => zone("X", "F"));
  assert.equal(same.value.higherOnParcel, false);
  assert.doesNotMatch(buildClimateDashboard([same]).flood.detail, /parcel:/);
  const silent = await addParcelZones(zone("X", "F"), outline, async () => { throw new Error("down"); });
  assert.match(buildClimateDashboard([silent]).flood.detail, /Only the pin could be checked/);
});

test("a unit drawn as a tiny square uses the parcel of its building", async () => {
  const { loadPropertyRecord } = await load("property-record.js");
  const { addParcelZones } = await load("parcel-flood.js");
  const square = (half) => ({ type: "Polygon", coordinates: [[[-82 - half, 28 - half], [-82 + half, 28 - half], [-82 + half, 28 + half], [-82 - half, 28 + half], [-82 - half, 28 - half]]] });
  const parcel = (id, address, half) => ({ geometry: square(half), properties: { PARCEL_ID: id, PHY_ADDR1: address, DOR_UC: "004", CO_NO: 39 } });
  const unit = parcel("U507", "345 BAYSHORE BLVD 507", 0.000004);
  const building = parcel("C", "345 BAYSHORE BLVD", 0.0006);
  const other = parcel("X", "34 BAYSHORE BLVD", 0.002);
  const fetchImpl = async (url) => ({ ok: true, json: async () => ({ features: /Envelope/.test(url) ? [unit, other, building] : /Point/.test(url) ? [unit] : [] }) });
  const record = await loadPropertyRecord({ latitude: 28, longitude: -82 }, fetchImpl);
  assert.equal(record.outline.features[0].properties.PARCEL_ID, "C");
  const alone = await addParcelZones(zone("X", "F"), { features: [unit] }, async () => zone("X", "F"));
  assert.equal(alone.value.parcelPoints, 0);
});
