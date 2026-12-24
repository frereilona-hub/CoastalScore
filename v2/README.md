# CoastalScore V2 — modular pilot

This folder is the first executable V2 workspace. It is intentionally separate from the existing root prototype so the live experience is not overwritten.

## Run locally

From the `v2/` directory, run `npm test` to execute the domain regression tests. To open the application, serve the repository root with any static HTTP server, then open `/v2/`. ES modules require HTTP(S), not a direct `file://` open.

## Current implementation

- Responsive V2 workspace shell with interactive OpenStreetMap pin placement and explicit coordinate confirmation.
- Per-property investment brief showing the matched address, user-confirmed map coordinates, climate evidence status and live financial summary. The brief is a working snapshot, not a valuation or investment recommendation.
- Browser-printable property report with print-optimized A4 layout.
- Census address geocoding through the restricted Worker relay, including Census Tract identification.
- Neighborhood Intelligence retrieves 2020–2024 ACS 5-Year tract indicators through the Census Reporter API, without a personal Census API key. It includes population, median household income, educational attainment, housing units, vacancy and median gross rent, with available margins of error. Census Reporter is a third-party API republishing Census Bureau ACS data; the interface labels that provenance and links to the tract profile. These are neighborhood-level estimates, not property-level facts.
- The Census Worker is a restricted relay for two exact endpoints only: the U.S. Census geocoder and Census Reporter's fixed 2024 ACS data endpoint. It requires only the exact `ALLOWED_ORIGIN` variable; no Census API key or secret is required.
- Canonical deterministic financial engine with all-in acquisition basis, operating expenses, downside stress assumptions and optional debt-service analysis.
- Explicit evidence states and validation rules. No fabricated climate or property scores.

## Module boundaries

- `src/domain/financial.js`: canonical pure financial engine and compact-UI compatibility adapter.
- `src/domain/quality.js`: evidence status, provenance requirements and coverage.
- `src/domain/fema.js`: FEMA NFHL point-lookup adapter.
- `src/domain/nws-alerts.js`: NOAA/National Weather Service active-alert adapter.
- `src/domain/climate-catalog.js`: source and methodology registry for flood, active alerts, historical wind, heat and coastal indicators.
- `src/domain/climate-assessment.js`: evidence coverage aggregator; it never creates a composite hazard score.
- `src/domain/census-geocoder.js`: U.S. Census address geocoder adapter; returns a validated 11-digit Census Tract GEOID when available.
- `src/domain/acs.js`: Census Reporter adapter for 2020–2024 ACS 5-Year tract estimates and margins of error.
- `../census-worker.js`: restricted Cloudflare relay for Census geocoding and Census Reporter ACS data; configure `ALLOWED_ORIGIN` and deploy separately from `fema-worker.js`.
- `src/app.js`: browser UI wiring, Census geocoding, map-pin adjustment and confirmed hazard lookups.

## Automated tests

The test suite covers financial calculations, Census Reporter request construction and response normalization, tract matching, missing values, Worker allowlists, climate evidence provenance, FEMA/NWS adapters and map-confirmation requirements. Tests use mocked responses and do not prove external services or deployed Workers are currently reachable.

## Next engineering steps

1. Deploy `census-worker.js` as a Cloudflare Worker. Set `ALLOWED_ORIGIN` to the exact V2 application origin (currently `https://frereilona-hub.github.io`). No Census API key is needed.
2. Enter the deployed Census Worker URL in the V2 Data connections panel and test a real Miami address.
3. Deploy/configure the separate FEMA Worker and validate its live response.
4. Configure a real project contact in the NWS User-Agent before production use.
5. Add long-term NOAA wind, heat and coastal datasets only after validating coverage, licensing, spatial precision and update cadence.
6. Add parcel-aware geospatial processing and extend report modules after source quality is established.

## Safety and product rules

- Missing values remain unavailable or not assessed; they are never converted to zero risk.
- A point-based flood lookup is not a parcel or building determination.
- Insurance inputs are user assumptions, never insurer quotes.
- No aggregate score is shown until methodology, weights, data coverage and validation are defensible.
- Evidence coverage is not a measure of hazard severity.
- ACS tract estimates include margins of error and must not be presented as property-level measurements.
