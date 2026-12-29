// Reads the street address written in a listing URL. The listing page itself is never fetched.
export function addressFromListingUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { return null; }
  const parts = url.pathname.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  for (let i = 0; i < parts.length; i++) {
    const text = parts[i].replace(/[-_+]+/g, " ").trim();
    // Zillow / Realtor: the whole address sits in one segment, ending with "FL 33101".
    // At least a street and a city after the number: "400 Miami FL" only names a city.
    const full = text.match(/^(\d+ \S+ .+? FL \d{5})(?: M.*)?$/i);
    if (full) return full[1];
    // Redfin: /FL/City/123-Street-Name-33101/
    if (/^FL$/i.test(parts[i]) && parts[i + 2]) {
      const street = parts[i + 2].replace(/-+/g, " ").match(/^(\d+ .+) (\d{5})$/);
      const unit = (parts[i + 3] || "").match(/^(?:unit|apt)-(.+)$/i);
      if (street) return `${street[1]}${unit ? " Unit " + unit[1] : ""}, ${parts[i + 1].replace(/-+/g, " ")}, FL ${street[2]}`;
    }
  }
  return null;
}
