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
- `src/app.js`: browser UI wiring only.
- `index.html`: presentation shell.

## Next engineering steps

1. Add automated tests for financial formulas and evidence validation.
2. Extract FEMA access into a source adapter using the existing worker, then validate responses against official references.
3. Add geocoding with coordinate confirmation and clear provider attribution.
4. Add property/climate observation schemas and persistent storage only when required.
5. Build map, comparison and report modules after source quality is established.

## Safety and product rules

- Missing values remain unavailable or not assessed; they are never converted to zero risk.
- A point-based flood lookup is not a parcel or building determination.
- Insurance inputs are user assumptions, never insurer quotes.
- No aggregate score is shown until methodology, weights, data coverage and validation are defensible.
