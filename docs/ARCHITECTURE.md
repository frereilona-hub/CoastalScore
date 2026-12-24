# CoastalScore — Modular architecture

This branch establishes the first modular foundation without replacing the current published prototype.

## Product rule
Keep four concepts separate: climate hazard, building vulnerability, insurance/operating cost, and investment return. Never turn missing evidence into a zero-risk result.

## Front-end structure
- assets/js/domain/: pure business rules and calculations.
- assets/js/services/: external data adapters (geocoding, FEMA).
- assets/js/i18n/: French and English dictionaries.
- docs/: architecture, data dictionary and source limitations.

## Evidence statuses
- verified: supported by a source and property-level match.
- estimated: modelled or proxy value; methodology must be shown.
- user_input: entered by the user, not independently verified.
- demo: illustrative placeholder only.
- missing: no usable evidence.
- stale: evidence exists but is outside its freshness window.

Each evidence item should include source name, source URL, retrieval date, geographic resolution, confidence, and limitations.

## Current milestone
The modules in this branch are standalone and do not yet replace the inline JavaScript in index.html. This prevents an untested refactor from breaking the live GitHub Pages site. Integration follows after browser testing.

## Next milestones
1. Wire translations into the interface and add a persistent FR/EN selector.
2. Connect address resolution to the property workflow with match-quality labels.
3. Display FEMA responses as preliminary evidence with source/date metadata.
4. Expand the financial model to management, capital expenditure and financing scenarios.
5. Add persistence and a secure backend only after the core workflow is validated.
