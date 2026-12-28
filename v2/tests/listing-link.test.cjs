const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../src/domain/listing-link.js"), "utf8");
const load = () => import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

test("reads the address from Zillow, Realtor and Redfin links", async () => {
  const { addressFromListingUrl } = await load();
  for (const [url, expected] of [
    ["https://www.zillow.com/homedetails/123-Main-St-Miami-FL-33101/12345_zpid/", "123 Main St Miami FL 33101"],
    ["https://www.realtor.com/realestateandhomes-detail/123-Main-St_Miami_FL_33101_M12345-67890", "123 Main St Miami FL 33101"],
    ["https://www.redfin.com/FL/Miami/1000-Venetian-Way-33139/unit-1001/home/1", "1000 Venetian Way Unit 1001, Miami, FL 33139"],
    ["https://www.redfin.com/FL/Miami-Beach/123-Main-St-33139/home/12345", "123 Main St, Miami Beach, FL 33139"]
  ]) assert.equal(addressFromListingUrl(url), expected);
});

test("returns null when the link holds no Florida street address", async () => {
  const { addressFromListingUrl } = await load();
  for (const url of ["https://www.zillow.com/miami-fl/", "https://www.zillow.com/homedetails/1-Main-St-Austin-TX-78701/1_zpid/", "not a url", ""])
    assert.equal(addressFromListingUrl(url), null);
});
