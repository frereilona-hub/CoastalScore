// Links that open the homes for sale in one Florida ZIP code. The listing sites are never read by CoastalScore.

/** The ZIP code that ends an address, or null. A house number is never taken for a ZIP code. */
export function floridaZip(address) {
  const text = String(address || "").trim();
  return text.match(/(?:^|\bFL,?\s+|\bFlorida,?\s+|,\s*)(3[2-4]\d{3})(?:-\d{4})?(?:,?\s*(?:USA|United States))?$/i)?.[1] || null;
}

export function listingLinks(zip) {
  if (!/^3[2-4]\d{3}$/.test(String(zip))) return [];
  return [
    ["Zillow", `https://www.zillow.com/homes/for_sale/${zip}_rb/`],
    ["Redfin", `https://www.redfin.com/zipcode/${zip}`],
    ["Realtor.com", `https://www.realtor.com/realestateandhomes-search/${zip}`]
  ];
}
