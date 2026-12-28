# CoastalScore V2 — modular pilot

This folder is the first executable V2 workspace. It is intentionally separate from the existing root prototype so the live experience is not overwritten.

## Run locally

Serve the repository root with any static HTTP server, then open `/v2/`. ES modules require HTTP(S), not a direct `file://` open.

## Current implementation

- Responsive V2 workspace shell with interactive OpenStreetMap pin placement and explicit coordinate confirmation.
- Address search through the official Census geocoder (JSONP, no Worker needed), moved to the property point published by Miami-Dade when available, then Nominatim and Photon (OpenStreetMap) as fallbacks. FEMA/NWS requests are blocked until the user confirms the pin.
- Deterministic financial operating scenario calculator.
- Explicit evidence states and validation rules.
- No fabricated climate or property scores.

## Module boundaries

- `src/domain/financial.js`: pure financial calculations from user-entered assumptions.
- `src/domain/quality.js`: evidence status, provenance requirements and coverage.
- `src/domain/fema.js`: FEMA NFHL point-lookup adapter; direct FEMA results, county fallback and unavailable results remain distinct.
- `src/domain/nws-alerts.js`: queries the NWS directly from the browser, or through the NWS Worker when its URL is configured; operational alerts are kept separate from long-term climate risk.
- `src/domain/listing-link.js`: reads the street address contained in a Zillow, Realtor or Redfin URL; the listing page is never fetched.
- `nws-alerts-worker.js`: optional server-side NOAA/NWS relay. To use it, deploy as a Cloudflare Worker and set the `CONTACT_EMAIL` environment variable to a real monitored project email; the Worker sends the required NWS User-Agent server-side.
- `src/domain/climate-catalog.js`: source and methodology registry for flood, active alerts, historical wind, heat and coastal indicators. Planned sources are explicitly marked as not connected.
- `src/domain/climate-assessment.js`: evidence coverage aggregator (`assessed`, `partial`, `not_assessed`); it never creates a composite hazard score.
- `src/domain/census-geocoder.js`: U.S. Census address geocoder adapter. Requires a controlled proxy because the Census API does not provide ordinary browser CORS access; returned coordinates are address-range interpolations, not rooftop coordinates.
- `src/domain/property-analysis.js`: property-location orchestration. It blocks FEMA/NWS lookups until a user explicitly confirms the returned map coordinates, then derives assessment readiness from evidence coverage without calculating a score.
- `../census-worker.js`: restricted Cloudflare relay for Census geocoding; configure `ALLOWED_ORIGIN` and deploy separately from `fema-worker.js`.
- `src/app.js`: browser UI wiring, Census geocoding, map-pin adjustment and confirmed hazard lookups. Leaflet and OpenStreetMap tiles are loaded at runtime.
- `index.html`: presentation shell.

## Next engineering steps

1. Connect the FEMA adapter to a deployed Worker URL after confirming the Worker is deployed and reachable.
2. Deploy `census-worker.js` as a separate Cloudflare Worker. Set its `ALLOWED_ORIGIN` variable to the exact V2 application origin (currently `https://frereilona-hub.github.io`) and enter that Worker URL in the V2 Data connections panel. The Worker only permits the official Census address-geocoder endpoint; it is not an open proxy. The V2 UI now supports map-pin adjustment and confirmation before FEMA/NWS lookups.
3. Optionally deploy `nws-alerts-worker.js` as a separate Cloudflare Worker. Set `CONTACT_EMAIL` to a real monitored project email, then enter the deployed Worker URL in the V2 Data connections panel. The browser does not attempt to set the restricted `User-Agent` header itself.
4. Add long-term NOAA wind, heat and coastal datasets; keep them separate from live NWS alerts.
5. Implement NOAA coastal and historical climate data adapters only after validating dataset coverage, licensing, spatial precision and update cadence.
6. Add parcel-aware geospatial processing and report modules after source quality is established.

## Tests

Run the V2 domain tests from this folder with `node --test tests/*.test.cjs`. The suite covers geocoding, FEMA evidence normalization, climate evidence coverage, NWS relay behavior, property confirmation and financial scenarios. GitHub Actions also checks both HTML shells, V2 DOM references and Worker syntax on pull requests. The legacy root-site validator has been updated to verify the current V2 modules instead of removed demo controls.

## Safety and product rules

- Missing values remain unavailable or not assessed; they are never converted to zero risk.
- A point-based flood lookup is not a parcel or building determination.
- Insurance inputs are user assumptions, never insurer quotes.
- No aggregate score is shown until methodology, weights, data coverage and validation are defensible.
- Evidence coverage is not a measure of hazard severity; an `assessed` status means required evidence records exist, not that the property is safe.


## Neighborhood Intelligence (pilot)
- Added a Census tract lookup from the confirmed map coordinates through the restricted Census Worker.
- Added a live request for 2024 ACS 5-year tables (population, median age, household income, home value, gross rent, tenure). The Census data API now requires a key, so the same tables are read from Census Reporter.
- The UI labels these as 2020–2024 tract-level estimates and includes margins of error when supplied. These are not property-level valuations, live comparable rents, crime scores, school ratings or insurance costs.
- `census-worker.js` is optional: without a Worker URL the browser queries the Census geocoder through JSONP. If you deploy it, keep `ALLOWED_ORIGIN` restricted to the exact GitHub Pages origin.
- When a source does not answer, the neighborhood panel reports that the data are unavailable; it does not fabricate or substitute zero values.


## Climate Intelligence dashboard
- The property workspace now presents FEMA point-screening results and current NWS alert results separately, with explicit source status and limitations.
- NWS active alerts are operational notices for a forecast zone, not historical hurricane/wind climatology or a long-term climate score. The NWS recommends no more than one alerts-service request every 30 seconds.
- Historical wind, extreme heat and automated coastal inundation remain visibly not assessed until appropriate datasets, geographic coverage and methodology are integrated and validated.
- NOAA's Sea Level Rise Viewer is linked as a manual screening resource. NOAA explicitly cautions that its maps show the scale of potential flooding, not exact locations, and omit some local factors.
- The printable property report now includes the FEMA and NWS evidence summaries when available.
- NWS alerts work without a relay. To use the optional one, deploy `v2/nws-alerts-worker.js` as a separate Cloudflare Worker and set a monitored `CONTACT_EMAIL` secret/variable before configuring its URL in Data connections. Do not query the NWS alerts service more frequently than its published guidance.


## Real property and hazard data
- `src/domain/property-record.js`: outline, official market value, last sale, year, living area and lot size from the Florida Department of Revenue statewide cadastre; bedrooms and bathrooms from the Miami-Dade Property Appraiser, the Broward County tax roll and, in Palm Beach County, the Property Appraiser's building page (`palm-beach.js`). Owner names are never requested from the map services. The Palm Beach page contains the owner name: it is received by the browser with the page, and only the room counts are kept. In condo buildings the user picks a unit, or it is read from the address or listing link. Units come from the parcels stacked under the pin, or, in Miami-Dade, Broward, Palm Beach, Hillsborough and Orange counties, from their shared parcel-number prefix. One deed covering several units is flagged and never used as a price.
- `../parcels.html` and `src/domain/parcel-map.js`: map of the lots; a click gives the official street address, then opens the analysis with that exact spot (`?address=…&pin=lat,lon`). Miami-Dade, Broward and Palm Beach use the county maps, the rest of Florida the statewide one, which is slower. The satellite view, also on the analysis map, (`src/domain/satellite.js`) uses the 2025-2026 aerial photos of the same three counties, and USGS photos, blurry up close, elsewhere.
- `src/domain/climate-hazards.js`: FEMA National Risk Index event frequencies and building loss rates (hurricane, heat, coastal flooding) for the Census tract, USGS ground elevation and NOAA sea-level-rise depth maps at the pin.
- NOAA's "low-lying areas" layer returns the same polygon everywhere, and the depth map is sometimes blank over water. Only the depth map is used, and a blank counts as dry only when every level answered and the elevation agrees.
- The calculator starts from the official market value and the tract median rent. No public source gives insurance, tax or maintenance, so no financial score is shown until insurance and tax are entered.
