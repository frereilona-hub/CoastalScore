const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const workerSource = fs.readFileSync(path.join(__dirname, "../census-worker.js"), "utf8");
const workerModuleUrl = "data:text/javascript;base64," + Buffer.from(workerSource).toString("base64");
let worker;

test("load worker module", async () => { worker = (await import(workerModuleUrl)).default; });

const env = { ALLOWED_ORIGIN: "https://frereilona-hub.github.io" };
const origin = env.ALLOWED_ORIGIN;
const makeTarget = (overrides = {}) => {
  const url = new URL("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
  url.searchParams.set("address", "1200 Brickell Ave, Miami, FL 33131");
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(overrides)) url.searchParams.set(key, value);
  return url.toString();
};
const request = (target, headers = {}) => new Request(
  "https://census-proxy.example.workers.dev/?target=" + encodeURIComponent(target),
  { headers: { Origin: origin, ...headers } }
);

test("rejects a target outside the official Census geocoder endpoint", async () => {
  const response = await worker.fetch(request("https://example.com/?address=hello"), env);
  assert.equal(response.status, 400);
});

test("rejects nonstandard ports and duplicate query parameters", async () => {
  const portTarget = makeTarget().replace("geocoding.geo.census.gov/", "geocoding.geo.census.gov:8443/");
  const duplicateTarget = makeTarget() + "&address=another-address";
  assert.equal((await worker.fetch(request(portTarget), env)).status, 400);
  assert.equal((await worker.fetch(request(duplicateTarget), env)).status, 400);
});

test("rejects unexpected upstream query parameters", async () => {
  const response = await worker.fetch(request(makeTarget({ redirect: "https://example.com" })), env);
  assert.equal(response.status, 400);
});

test("rejects browser requests from an unapproved origin", async () => {
  const response = await worker.fetch(request(makeTarget(), { Origin: "https://attacker.example" }), env);
  assert.equal(response.status, 403);
});

test("proxies a valid Census response and returns restrictive CORS headers", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(new URL(url).hostname, "geocoding.geo.census.gov");
    assert.equal(options.headers.Accept, "application/json");
    return new Response(JSON.stringify({
      result: { addressMatches: [{ matchedAddress: "1200 BRICKELL AVE", coordinates: { x: -80.19, y: 25.76 } }] }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await worker.fetch(request(makeTarget()), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    const payload = await response.json();
    assert.equal(payload.result.addressMatches.length, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("preflight succeeds only for the configured application origin", async () => {
  const response = await worker.fetch(new Request("https://census-proxy.example.workers.dev/", {
    method: "OPTIONS", headers: { Origin: origin }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
});

const makeGeographyTarget = (overrides = {}) => {
  const url = new URL("https://geocoding.geo.census.gov/geocoder/geographies/coordinates");
  url.searchParams.set("x", "-80.1918");
  url.searchParams.set("y", "25.7617");
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(overrides)) url.searchParams.set(key, value);
  return url.toString();
};

test("proxies only the official Census reverse-geography endpoint", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.pathname, "/geocoder/geographies/coordinates");
    return new Response(JSON.stringify({ result: { geographies: { "Census Tracts": [{ STATE: "12", COUNTY: "086", TRACT: "009801" }] } } }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request(makeGeographyTarget()), env);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.result.geographies["Census Tracts"][0].TRACT, "009801");
  } finally { global.fetch = originalFetch; }
});

test("rejects malformed or unexpected reverse-geography parameters", async () => {
  assert.equal((await worker.fetch(request(makeGeographyTarget({ vintage: "Census2010_Current" })), env)).status, 400);
  assert.equal((await worker.fetch(request(makeGeographyTarget({ url: "https://attacker.example" })), env)).status, 400);
});
