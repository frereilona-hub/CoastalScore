const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../src/domain", file)).href);

test("Miami-Dade uses the taxing area, then the folio", async () => {
  const { taxRate, estimatePropertyTax } = await load("property-tax.js");
  assert.equal(taxRate({ countyNumber: 23, taxCode: "0101" }).millage, 20.3344);
  const beach = taxRate({ countyNumber: 23, parcelId: "0232331234560" });
  assert.deepEqual([beach.place, beach.millage, beach.exact], ["Miami Beach", 18.6681, true]);
  assert.equal(estimatePropertyTax(400000, beach), 7467);
});

test("other counties use the state average, matched by county number", async () => {
  const { taxRate } = await load("property-tax.js");
  for (const [number, name, millage] of [[11, "Alachua", 20.5267], [39, "Hillsborough", 18.8088], [58, "Orange"], [65, "St. Johns", 13.961], [68, "Sarasota", 12.5875], [77, "Washington", 15.0005]]) {
    const rate = taxRate({ countyNumber: number });
    assert.equal(rate.place, name);
    assert.equal(rate.exact, false);
    if (millage) assert.equal(rate.millage, millage);
  }
});

test("no estimate without a county or a price", async () => {
  const { taxRate, estimatePropertyTax } = await load("property-tax.js");
  assert.equal(taxRate({ countyNumber: null }), null);
  assert.equal(taxRate({ countyNumber: 78 }), null);
  assert.equal(taxRate(), null);
  assert.equal(estimatePropertyTax(0, { millage: 18 }), null);
  assert.equal(estimatePropertyTax(400000, null), null);
});

test("listing links need a real Florida ZIP code", async () => {
  const { floridaZip, listingLinks } = await load("listing-search.js");
  assert.equal(floridaZip("1500 Bay Rd #1004S, Miami Beach, FL 33139"), "33139");
  assert.equal(floridaZip("345 BAYSHORE BLVD, TAMPA, FL, 33606"), "33606");
  assert.equal(floridaZip("345, Bayshore Boulevard, Tampa, Florida, 33606, United States"), "33606");
  assert.equal(floridaZip("33139 SW 187th Ave, Homestead, FL"), null);
  assert.equal(floridaZip(""), null);
  assert.equal(listingLinks("10001").length, 0);
  assert.equal(listingLinks("33139")[1][1], "https://www.redfin.com/zipcode/33139");
});
