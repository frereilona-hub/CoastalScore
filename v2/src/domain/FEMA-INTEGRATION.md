# FEMA point-lookup integration

## Current boundary

`fema.js` is a source adapter. It does not calculate a flood-risk score. It converts the existing Cloudflare Worker response into a CoastalScore evidence record with source, query time, coordinates, layer and limitations.

## Configuration

The app must be given the deployed Worker URL as configuration (for example through a deployment-time setting). Do not put a made-up Worker hostname in the source code. Until a real Worker URL is configured and deployed, the lookup remains unavailable.

## Evidence interpretation

- Direct FEMA NFHL response: `verified` evidence about the mapped point intersection.
- Miami-Dade County FEMA-derived fallback: `estimated`, clearly labelled as a county fallback.
- Empty feature array: verified observation that no mapped feature intersected the queried point; it is not evidence of zero flood risk.
- Network, HTTP or response-contract failure: `unavailable`.

## Important limitations

A point intersection is not a parcel/building determination. It does not account for finished-floor elevation, drainage, local protection, storm surge beyond the mapped layer, future conditions, or insurer underwriting. Do not convert this record directly into a 0–100 score.

## Tests

From the repository root, run:

```sh
node --test v2/tests/fema-adapter.test.cjs
```
