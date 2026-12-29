/**
 * CoastalScore FEMA proxy — deploy as a Cloudflare Worker.
 * Endpoint: https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/?lat=25.7617&lon=-80.1918
 * This worker only relays public FEMA NFHL layer 28 data; it does not calculate risk.
 */
const ALLOWED_ORIGINS = new Set([
  "https://frereilona-hub.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);
const FEMA_QUERIES = [
  "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query",
  "https://hazards.fema.gov/gis/nfhl/rest/services/public/NFHL/MapServer/28/query"
];

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "https://frereilona-hub.github.io";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", ...corsHeaders(origin) }
  });
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, origin);
    const lat = Number(url.searchParams.get("lat"));
    const lon = Number(url.searchParams.get("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return json({ error: "Provide valid decimal lat and lon query parameters." }, 400, origin);
    }
    const params = new URLSearchParams({
      f: "json",
      where: "1=1",
      geometry: JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "FLD_ZONE,SFHA_TF,ZONE_SUBTY,DFIRM_ID",
      returnGeometry: "false",
      resultRecordCount: "10"
    });
    const upstreamErrors = [];
    for (const endpoint of FEMA_QUERIES) {
      try {
        const upstream = await fetch(endpoint + "?" + params.toString(), {
          headers: { "Accept": "application/json", "User-Agent": "CoastalScore/1.0 (FEMA NFHL screening)" },
          signal: AbortSignal.timeout(endpoint === FEMA_QUERIES[0] ? 4000 : 2000)
        });
        if (!upstream.ok) {
          upstreamErrors.push(new URL(endpoint).pathname + " returned HTTP " + upstream.status);
          continue;
        }
        const data = await upstream.json();
        if (data.error) {
          upstreamErrors.push(data.error.message || "FEMA service returned an error");
          continue;
        }
        return json({
          source: "FEMA National Flood Hazard Layer",
          layer: 28,
          queriedAt: new Date().toISOString(),
          coordinates: { lat, lon },
          features: Array.isArray(data.features) ? data.features : [],
          exceededTransferLimit: Boolean(data.exceededTransferLimit)
        }, 200, origin);
      } catch (error) {
        upstreamErrors.push((error && error.message) ? error.message : "upstream request failed");
      }
    }
    // Miami-Dade County publishes a local FEMA-derived flood-zone layer.
    // Use it only inside the county's approximate geographic envelope and label its source clearly.
    const inMiamiDade = lon >= -80.95 && lon <= -80.05 && lat >= 25.10 && lat <= 26.05;
    if (inMiamiDade) {
      try {
        const countyParams = new URLSearchParams({
          f: "json",
          where: "1=1",
          geometry: JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }),
          geometryType: "esriGeometryPoint",
          inSR: "4326",
          spatialRel: "esriSpatialRelIntersects",
          outFields: "FZONE,ELEV,ZONESUBTY",
          returnGeometry: "false",
          resultRecordCount: "10"
        });
        const countyUrl = "https://gisweb.miamidade.gov/arcgis/rest/services/EnerGov/MD_LandMgtViewer/MapServer/63/query";
        const countyResponse = await fetch(countyUrl + "?" + countyParams.toString(), {
          headers: { "Accept": "application/json" },
          signal: AbortSignal.timeout(4000)
        });
        if (!countyResponse.ok) throw new Error("Miami-Dade GIS HTTP " + countyResponse.status);
        const countyData = await countyResponse.json();
        if (countyData.error) throw new Error(countyData.error.message || "Miami-Dade GIS query failed");
        const countyFeatures = Array.isArray(countyData.features) ? countyData.features : [];
        // The box above also covers part of Broward: an empty county answer is not an answer.
        if (!countyFeatures.length) throw new Error("no mapped zone at this point");
        return json({
          source: "Miami-Dade County GIS — FEMA-derived flood-zone layer",
          sourceNote: "County-hosted FEMA flood-zone data; verify the current designation with FEMA or Miami-Dade County.",
          layer: 63,
          queriedAt: new Date().toISOString(),
          coordinates: { lat, lon },
          features: countyFeatures.map(feature => {
            const a = feature.attributes || {};
            const zone = a.FZONE || null;
            return { attributes: {
              FLD_ZONE: zone,
              SFHA_TF: zone ? (/^(A|V)/i.test(String(zone).trim()) ? "T" : "F") : null,
              ZONE_SUBTY: a.ZONESUBTY || null,
              DFIRM_ID: null,
              ELEV: a.ELEV ?? null
            }};
          }),
          exceededTransferLimit: false,
          fallback: true
        }, 200, origin);
      } catch (countyError) {
        upstreamErrors.push("Miami-Dade County GIS fallback: " + (countyError && countyError.message ? countyError.message : "request failed"));
      }
    }
    // Outside Miami-Dade, or if the county is silent: the FEMA map published by the
    // South Florida Water Management District. It only covers part of Florida, so an
    // empty answer here proves nothing and is reported as a failure.
    try {
      const districtUrl = "https://geoweb.sfwmd.gov/agsext2/rest/services/EmergencyManagement/FEMA_FloodZones/FeatureServer/1/query";
      const districtResponse = await fetch(districtUrl + "?" + params.toString(), {
        headers: { "Accept": "application/json" },
        signal: AbortSignal.timeout(5000)
      });
      if (!districtResponse.ok) throw new Error("HTTP " + districtResponse.status);
      const districtData = await districtResponse.json();
      if (districtData.error) throw new Error(districtData.error.message || "query failed");
      if (!Array.isArray(districtData.features) || !districtData.features.length) throw new Error("no mapped zone at this point");
      return json({
        source: "South Florida Water Management District — FEMA flood-zone layer",
        sourceNote: "District-hosted FEMA flood-zone data; verify the current designation with FEMA.",
        layer: 1,
        queriedAt: new Date().toISOString(),
        coordinates: { lat, lon },
        features: districtData.features,
        exceededTransferLimit: Boolean(districtData.exceededTransferLimit),
        fallback: true
      }, 200, origin);
    } catch (districtError) {
      upstreamErrors.push("Water Management District fallback: " + (districtError && districtError.message ? districtError.message : "request failed"));
    }
    return json({ error: "FEMA NFHL endpoints failed: " + upstreamErrors.join(" | ") }, 502, origin);
  }
};
