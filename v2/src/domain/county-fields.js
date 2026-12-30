/**
 * Miami-Dade renames its street field from time to time: TRUE_SITE_ADDR, which may end with the
 * unit, or TRUE_SITE_ADDR_NO_UNIT. An unknown name makes the whole request fail, so the other one
 * is then asked, and remembered. The rest of the site only knows TRUE_SITE_ADDR.
 */
const NAMES = ["TRUE_SITE_ADDR", "TRUE_SITE_ADDR_NO_UNIT"];
let known = NAMES[0];

const rename = (row) => {
  if (!row || !(NAMES[1] in row)) return row;
  const { [NAMES[1]]: street, ...others } = row;
  return { ...others, TRUE_SITE_ADDR: street };
};

/** Answers like fetch, for the pages that read response.ok and response.json(). */
export async function fetchCounty(url, fetchImpl = fetch) {
  if (!String(url).includes(NAMES[0])) return fetchImpl(url);
  let answer;
  for (const name of [known, NAMES.find((item) => item !== known)]) {
    const response = await fetchImpl(String(url).replace(/TRUE_SITE_ADDR(?:_NO_UNIT)?/g, name));
    const payload = response.ok ? await response.json() : null;
    answer = { ok: response.ok, status: response.status, json: async () => payload };
    if (Array.isArray(payload?.features)) {
      known = name;
      const features = payload.features.map((feature) => ({
        ...feature,
        ...(feature.attributes ? { attributes: rename(feature.attributes) } : {}),
        ...(feature.properties ? { properties: rename(feature.properties) } : {})
      }));
      return { ...answer, json: async () => ({ ...payload, features }) };
    }
    // Only a refused request can come from the name: an outage would repeat.
    if (payload?.error?.code !== 400 && response.status !== 400) return answer;
  }
  return answer;
}
