# CoastalScore V2 — modular pilot

This folder is the first executable V2 workspace. It is intentionally separate from the existing root prototype so the live experience is not overwritten.

## Run locally

Serve the repository root with any static HTTP server, then open `/v2/`. ES modules require HTTP(S), not a direct `file://` open.

## Current implementation

- Responsive V2 workspace shell.
- Property-address draft entry (not yet geocoded).
- Deterministic financial operating scenario calculator.
- Explicit evidence states and validation rules.
- No fabricated climate or property scores.

## Module boundaries

- `src/domain/financial.js`: pure financial calculations from user-entered assumptions.
- `src/domain/quality.js`: evidence status, provenance requirements and coverage.
- `src/domain/fema.js`: FEMA NFHL point-lookup adapter; direct FEMA results, county fallback and unavailable results remain distinct.
- `src/domain/nws-alerts.js`: NOAA/National Weather Service active-alert adapter; operational alerts are kept separate from long-term climate risk.
- `src/domain/climate-catalog.js`: source and methodology registry for flood, active alerts, historical wind, heat and coastal indicators. Planned sources are explicitly marked as not connected.
- `src/domain/climate-assessment.js`: evidence coverage aggregator (`assessed`, `partial`, `not_assessed`); it never creates a composite hazard score.
- `src/domain/census-geocoder.js`: U.S. Census address geocoder adapter. Requires a controlled proxy because the Census API does not provide ordinary browser CORS access; returned coordinates are address-range interpolations, not rooftop coordinates.
- `src/domain/property-analysis.js`: property-location orchestration. It blocks FEMA/NWS lookups until a user explicitly confirms the returned map coordinates.
- `src/app.js`: browser UI wiring only.
- `index.html`: presentation shell.

## Next engineering steps

1. Connect the FEMA adapter to a deployed Worker URL after confirming the Worker is deployed and reachable.
2. Deploy a restricted same-origin/Worker proxy for the Census geocoder and configure the existing FEMA Worker URL. The orchestration now requires explicit coordinate confirmation before FEMA/NWS lookups; the UI map-pin confirmation still needs to be built.
3. Configure a real project contact in the NWS User-Agent before production use.
4. Add long-term NOAA wind, heat and coastal datasets; keep them separate from live NWS alerts.
5. Implement NOAA coastal and historical climate data adapters only after validating dataset coverage, licensing, spatial precision and update cadence.
6. Add parcel-aware geospatial processing and report modules after source quality is established.

## Safety and product rules

- Missing values remain unavailable or not assessed; they are never converted to zero risk.
- A point-based flood lookup is not a parcel or building determination.
- Insurance inputs are user assumptions, never insurer quotes.
- No aggregate score is shown until methodology, weights, data coverage and validation are defensible.
- Evidence coverage is not a measure of hazard severity; an `assessed` status means required evidence records exist, not that the property is safe.
