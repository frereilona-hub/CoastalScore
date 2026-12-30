const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../src/domain/miami-dade-address.js"), "utf8");
const load = () => import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const geocode = { matchedAddress: "111 NW 1ST ST, MIAMI, FL, 33128", coordinates: { latitude: 25.77508, longitude: -80.19633 } };
const reply = (...sites) => async (url) => ({ ok: true, json: async () => ({
  features: sites.map((site, i) => ({ site, attributes: { TRUE_SITE_ADDR: site }, geometry: { x: -80.19 - i, y: 25.77 } }))
    .filter(({ site }) => new URL(url).searchParams.get("where") === "TRUE_SITE_ADDR LIKE '111 NW 1 ST%'")
}) });

test("moves the pin from the street to the county's property point", async () => {
  const { refineMiamiDadeLocation, toCountyAddress } = await load();
  assert.equal(toCountyAddress(geocode.matchedAddress), "111 NW 1 ST");
  const refined = await refineMiamiDadeLocation(geocode, reply("111 NW 1 ST RD", "111 NW 1 ST"));
  assert.equal(refined.coordinates.longitude, -81.19);
  assert.equal(refined.matchType, "county_property_point");
});

test("ignores other streets and addresses outside the county", async () => {
  const { refineMiamiDadeLocation } = await load();
  assert.equal(await refineMiamiDadeLocation(geocode, reply("111 NW 1 ST RD")), null);
  assert.equal(await refineMiamiDadeLocation(geocode, reply()), null);
  const tampa = { ...geocode, coordinates: { latitude: 27.95, longitude: -82.45 } };
  assert.equal(await refineMiamiDadeLocation(tampa, async () => { throw new Error("should not run"); }), null);
});
