const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "../src/domain", name), "utf8");
const dataUrl = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const load = () => import(dataUrl(read("miami-dade-address.js").replace('"./county-fields.js"', JSON.stringify(dataUrl(read("county-fields.js"))))));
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

test("still finds the property when the county renames its street field", async () => {
  const { fetchCounty } = await import(dataUrl(read("county-fields.js") + "// renamed"));
  const asked = [];
  const county = async (url) => {
    const fields = new URL(url).searchParams.get("outFields");
    asked.push(fields);
    return { ok: true, json: async () => fields === "TRUE_SITE_ADDR_NO_UNIT,TRUE_SITE_UNIT"
      ? { features: [{ attributes: { TRUE_SITE_ADDR_NO_UNIT: "1500 BAY RD", TRUE_SITE_UNIT: "10" } }] } : { error: { code: 400 } } };
  };
  const url = "https://county.test/query?outFields=TRUE_SITE_ADDR,TRUE_SITE_UNIT";
  for (let i = 0; i < 2; i++) {
    const { features } = await (await fetchCounty(url, county)).json();
    assert.deepEqual(features[0].attributes, { TRUE_SITE_UNIT: "10", TRUE_SITE_ADDR: "1500 BAY RD" });
  }
  assert.equal(asked.length, 3); // the name that works is remembered
});
