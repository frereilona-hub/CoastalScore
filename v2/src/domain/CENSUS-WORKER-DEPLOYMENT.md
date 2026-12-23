# Census Geocoder Cloudflare Worker

This worker is a restricted relay for the U.S. Census Bureau Geocoder used by CoastalScore V2. It is separate from the existing FEMA worker.

## Deploy

1. Create a new Cloudflare Worker named, for example, coastalscore-census.
2. Paste the contents of v2/census-geocoder-worker.js into the Worker editor.
3. Deploy it. Do not replace or edit the FEMA Worker.
4. Copy the Worker URL and set it as censusProxyUrl when calling geocodeUsAddress().

The V2 adapter sends the official Census request as the target query parameter. This Worker validates the target host, exact path, protocol, benchmark, format and address length before forwarding it. It is not an open proxy.

## Browser origins

The allowlist includes the CoastalScore GitHub Pages origin and localhost development origins. If the V2 app is hosted elsewhere, update ALLOWED_ORIGINS to the exact trusted origin and redeploy. Requests with no Origin header are permitted for server-side testing; browser requests from unknown origins are rejected.

## Important limitations

- Census coordinates are address-range interpolations, not rooftop surveys or legal parcel centroids.
- A match must be reviewed and its map pin explicitly confirmed before FEMA/NWS screening.
- This Worker relays public geocoding data only. It does not assess climate risk.
- This source change does not deploy or configure the Worker; the URL remains a deployment setting.
