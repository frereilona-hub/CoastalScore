# NOAA / National Weather Service active-alert adapter

## What it provides

`nws-alerts.js` resolves a coordinate through the NWS `/points` endpoint, obtains its forecast-zone identifier, then requests active alerts for that zone. The result is stored as a provenance-rich CoastalScore evidence record.

Official API documentation: https://www.weather.gov/documentation/services-web-api

## What it does not provide

This is an operational alert feed, not a long-term hurricane, wind, heat or flood climatology dataset. A zone-level alert is not a parcel-level determination. No active alerts must never be interpreted as no hazard or low climate risk.

## Configuration and operations

The NWS API is public and free for typical use, subject to rate limits. Use a descriptive User-Agent with a real project contact before production. Consider a server-side cache/proxy for production rather than sending repeated browser requests. Handle HTTP failures as unavailable evidence.

## Test

```sh
node --test v2/tests/nws-alerts.test.cjs
```
