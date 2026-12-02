# CoastalScore FEMA proxy setup

The FEMA NFHL service is currently failing when the browser tries to load it directly. GitHub Pages is static hosting and cannot securely proxy that request itself. This Worker relays the public FEMA response and adds CORS headers for the CoastalScore site.

## Deploy once (free Cloudflare Workers plan)

1. Sign in to Cloudflare and open **Workers & Pages**.
2. Choose **Create application → Create Worker**.
3. Name it `coastalscore-fema`, then choose **Deploy**.
4. Open **Edit code**, replace the sample code with the full contents of `fema-worker.js` from this repository, and choose **Deploy**.
5. Copy the Worker URL. It will look like `https://coastalscore-fema.<your-subdomain>.workers.dev`.

## Test the Worker

Open this URL in a browser, replacing the host with your Worker URL:

```
https://YOUR-WORKER.workers.dev/?lat=25.7617&lon=-80.1918
```

A successful response is JSON containing `source`, `queriedAt`, and `features`. An empty `features` array is not proof of no flood risk.

## Connect it to CoastalScore

Send the deployed Worker URL to the project maintainer so the frontend can be switched from direct FEMA access to this proxy. Do not paste Cloudflare passwords, API tokens, or account secrets into chat or GitHub.
