# CoastalScore V2 — application architecture

This branch is the isolated V2 implementation. The current public/default branch is not changed.

## Principles
- Evidence before scores: missing, stale, coarse or unverified inputs remain visibly unavailable.
- Separate hazard exposure from financial consequences and investment assumptions.
- Every observation carries provenance, timestamp, geographic scope/resolution and quality status.
- Keep calculations deterministic and independently testable.
- Never present illustrative/demo values as verified property facts, insurance quotes or forecasts.

## Module boundaries
- `core/`: shared types, validation and deterministic domain calculations.
- `property/`: address, parcel, building and property identity resolution.
- `climate/`: hazard-specific observations (flood, wind/storm, heat, coastal change); no composite score until methodology and evidence gates are met.
- `finance/`: operating assumptions, insurance inputs, scenarios, debt service and return metrics.
- `location/`: neighbourhood context, schools and safety with clear geography and period.
- `data-sources/`: source adapters, licensing notes, freshness and provenance.
- `reports/`: reproducible report snapshots and citations.
- `ui/`: presentation only; must not own business calculations.

## Initial delivery
The first extracted domain module is `core/financial-engine.js`. It is pure JavaScript and exposes `window.CoastalScoreCore.calculateFinancials(input)` for the existing prototype. Tests are in `tests/financial-engine.test.cjs` and run with Node's built-in test runner: `node --test`.

## Next implementation gates
1. Add typed contracts and source registry.
2. Resolve address to parcel/building identity, recording match confidence.
3. Implement independent hazard adapters with explicit coverage/limitations.
4. Add property-specific insurance quote capture (manual evidence first).
5. Build report snapshots and audit trail.
6. Only then consider a composite score with published methodology and validation.
