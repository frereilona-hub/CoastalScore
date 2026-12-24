# CoastalScore V2 — modular pilot

This folder is the first executable V2 workspace. It is intentionally separate from the existing root prototype so the live experience is not overwritten.

## Run locally

From the `v2/` directory, run `npm test` to execute the climate-domain regression tests. To open the application, serve the repository root with any static HTTP server, then open `/v2/`. ES modules require HTTP(S), not a direct `file://` open.

## Current implementation

- Responsive V2 workspace shell with interactive OpenStreetMap pin placement and explicit coordinate confirmation.
- Per-property investment brief showing the matched address, user-confirmed map coordinates, climate evidence status and live financial summary (all-in project cost, NOI, NOI yield and cash flow after debt when available). The brief is a working snapshot, not a valuation or investment recommendation.
- Browser-printable property report with a print-optimized A4 layout; users can choose “Save as PDF” in the browser print dialog. The report includes address, coordinates, key entered financial assumptions, calculated outputs, available climate evidence and limitations. No third-party PDF service is required.
- Census address geocoding through the restricted Worker relay, including Census Tract identification. After a match, the app requests 2024 ACS 5-Year tract indicators (population, median household income, educational attainment, housing units, vacancy and median gross rent). These are neighborhood-level estimates, include margins of error and are never presented as property-level facts. The relay allowlists the exact geocoder and ACS endpoints and injects the `CENSUS_API_KEY` Worker secret for ACS requests; Census API keys are free to request, but the secret must be configured before ACS data can load. Downstream FEMA/NWS requests remain blocked until the user confirms the pin.
- Canonical deterministic financial engine (`financial.js`) with all-in acquisition basis, operating expenses, downside stress assumptions and optional debt-service analysis. The financing panel estimates amortizing debt service, leveraged cash flow, downside leveraged cash flow, cash-on-cash return and DSCR when all loan assumptions are entered. Loan principal is currently based on purchase price only; acquisition costs and renovation are not financed in this model.
- The compact V2 calculator remains supported through a compatibility adapter that delegates to the canonical engine; it no longer has a separate calculation implementation.
- Explicit evidence states and validation rules.
- No fabricated climate or property scores.

## Module boundaries

- `src/domain/financial.js`: canonical pure financial engine and compact-UI compatibility adapter; all outputs are based on user-entered assumptions.
- `src/domain/quality.js`: evidence status, provenance requirements and coverage.
- `src/domain/fema.js`: FEMA NFHL point-lookup adapter; direct FEMA results, county fallback and unavailable results remain distinct.
- `src/domain/nws-alerts.js`: NOAA/National Weather Service active-alert adapter; operational alerts are kept separate from long-term climate risk.
- `src/domain/climate-catalog.js`: source and methodology registry for flood, active alerts, historical wind, heat and coastal indicators. Planned sources are explicitly marked as not connected.
- `src/domain/climate-assessment.js`: evidence coverage aggregator (`assessed`, `partial`, `not_assessed`); it never creates a composite hazard score.
- `src/domain/census-geocoder.js`: U.S. Census address geocoder adapter; returns a validated 11-digit Census Tract GEOID when available.
- `src/domain/acs.js`: strict 2024 ACS 5-Year tract adapter with estimates, margins of error, missing-value handling and vacancy-rate derivation. Requires a controlled proxy because the Census API does not provide ordinary browser CORS access; returned coordinates are address-range interpolations, not rooftop coordinates.
- `src/domain/property-analysis.js`: property-location orchestration. It blocks FEMA/NWS lookups until a user explicitly confirms the returned map coordinates, then derives assessment readiness from evidence coverage without calculating a score.
- `../census-worker.js`: restricted Cloudflare relay for Census geocoding; configure `ALLOWED_ORIGIN` and deploy separately from `fema-worker.js`.
- `src/app.js`: browser UI wiring, Census geocoding, map-pin adjustment and confirmed hazard lookups. Leaflet and OpenStreetMap tiles are loaded at runtime.
- `index.html`: presentation shell.

## Automated tests

The `tests/financial-engine.test.js` suite covers canonical NOI/cash-flow calculations, all-in project cost, stress assumptions, validation, debt service, incomplete loan inputs and the compact UI adapter. The `tests/census-worker.test.js` suite verifies the restricted relay rejects arbitrary hosts, datasets, variables and malformed tract requests. The `tests/acs.test.js` suite covers tract lookup, estimate parsing, vacancy-rate calculation and missing values. The `tests/climate-domain.test.js` suite covers evidence provenance, FEMA direct and county-fallback responses, empty FEMA intersections, malformed responses, NWS active alerts, climate evidence coverage, duplicate records and the explicit map-confirmation gate. These tests use mocked responses and do not prove that the external services or deployed Workers are currently reachable.

## Next engineering steps

1. Connect the FEMA adapter to a deployed Worker URL after confirming the Worker is deployed and reachable.
2. Deploy `census-worker.js` as a separate Cloudflare Worker. Set its `ALLOWED_ORIGIN` variable to the exact V2 application origin (currently `https://frereilona-hub.github.io`) and enter that Worker URL in the V2 Data connections panel. The Worker only permits the official Census address-geocoder endpoint; it is not an open proxy. The V2 UI now supports map-pin adjustment and confirmation before FEMA/NWS lookups.
3. Request a free Census API key and configure it as the `CENSUS_API_KEY` secret on the Census Worker; without it, the neighborhood panel remains unavailable.
4. Configure a real project contact in the NWS User-Agent before production use.
5. Add long-term NOAA wind, heat and coastal datasets; keep them separate from live NWS alerts.
6. Implement NOAA coastal and historical climate data adapters only after validating dataset coverage, licensing, spatial precision and update cadence.
7. Add parcel-aware geospatial processing and extend report modules after source quality is established. The first browser-printable report is implemented. As of December 24, 2026, 2020–2024 ACS 5-Year is the latest published tract-level 5-year release; the Census Bureau says 2021–2025 ACS 5-Year is planned for January 2027.

## Safety and product rules

- Missing values remain unavailable or not assessed; they are never converted to zero risk.
- A point-based flood lookup is not a parcel or building determination.
- Insurance inputs are user assumptions, never insurer quotes.
- No aggregate score is shown until methodology, weights, data coverage and validation are defensible.
- Evidence coverage is not a measure of hazard severity; an `assessed` status means required evidence records exist, not that the property is safe.


### Local property portfolio
- Users can save up to 20 validated financial scenarios in browser `localStorage` and remove individual entries or clear the portfolio.
- The portfolio map displays markers only for properties whose map pin was explicitly confirmed before hazard lookup. Properties without confirmed coordinates remain in the table but are not placed on the map.
- Saved entries are recalculated and revalidated when the app loads. Only the user-entered label and financial assumptions are stored; calculated results are recomputed.
- Data remains on the current browser/device, is not synced to an account and has no cloud backup. Clearing browser data or switching browsers/devices may remove it.
- JSON backup export and import are available. Imports check the CoastalScore backup type/version, cap files at 1 MB, validate each financial scenario through the canonical engine and merge up to the 20-entry limit. Users should keep backup files in a secure location.

### Session property comparison
- The V2 workspace can keep up to five manually entered financial scenarios in a temporary in-memory comparison table.
- The table compares all-in project cost, annual NOI, NOI yield on all-in cost, leveraged cash flow (when financing inputs are complete) and DSCR.
- This is a financial-only comparison; climate evidence is not yet linked to each saved scenario.
- Scenarios are not persisted to an account or database and are cleared when the page session is reset.
