/**
 * The Census Geocoder sends no CORS headers, but officially supports JSONP,
 * so a browser can query it without a relay. Only that host is ever loaded.
 */
const CENSUS_ORIGIN = "https://geocoding.geo.census.gov";
let sequence = 0;

export function fetchCensusJsonp(target, { timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(target);
    if (url.origin !== CENSUS_ORIGIN) throw new Error("Only the official Census Geocoder is allowed.");
    const callback = "coastalscoreCensus" + (++sequence);
    url.searchParams.set("format", "jsonp");
    url.searchParams.set("callback", callback);
    const script = document.createElement("script");
    const finish = (settle, value) => {
      clearTimeout(timer);
      script.remove();
      // A late reply must still find a function to call.
      window[callback] = () => {};
      settle(value);
    };
    const timer = setTimeout(() => finish(reject, new Error("The Census Geocoder did not answer in time.")), timeoutMs);
    window[callback] = (payload) => finish(resolve, payload);
    script.onerror = () => finish(reject, new Error("The Census Geocoder could not be reached."));
    script.src = url.toString();
    document.head.append(script);
  });
}
