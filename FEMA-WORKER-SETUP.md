# CoastalScore FEMA proxy setup

The FEMA NFHL service is currently failing when the browser tries to load it directly. GitHub Pages is static hosting and cannot securely proxy that request itself. This Worker relays the public FEMA response and adds CORS headers for the CoastalScore site.

## Deploy once (free Cloudflare Workers plan)

1. Sign in to Cloudflare and open **Workers & Pages**.
2. Choose **Create application → Create Worker**.
3. Name it `coastalscore-fema`, then choose **Deploy**.
4. Open **Edit code**, replace the sample code with the full contents of `fema-worker.js` from this repository, and choose **Deploy**.
5. Copy the Worker URL. It will look like `https://coastalscore-fema.<your-subdomain>.workers.dev`.

## Update the deployed Worker after changing its source

Updating `fema-worker.js` in GitHub does **not** automatically update the Worker hosted by Cloudflare. If the Worker has already been deployed, open Cloudflare **Workers & Pages → coastalscore-fema → Edit code**, replace the deployed code with the latest complete contents of `fema-worker.js`, then click **Deploy**.

The CoastalScore front end is configured to call:

```
https://coastalscore-fema.frereilona.workers.dev/
```

## Test the Worker

Open this URL in a browser, replacing the host with your Worker URL:

```
https://YOUR-WORKER.workers.dev/?lat=25.7617&lon=-80.1918
```

A successful response is JSON containing `source`, `queriedAt`, and `features`. An empty `features` array is not proof of no flood risk.

## Connect it to CoastalScore

The front end is already configured for the Worker URL shown above. If you use a different Worker hostname, update `FEMA_WORKER_URL` in `index.html` and publish the site again. Do not paste Cloudflare passwords, API tokens, or account secrets into chat or GitHub.
