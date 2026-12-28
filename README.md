# CoastalScore

**Early-stage prototype for Florida residential real-estate investors.**

CoastalScore explores a workflow that brings together property-location research, a FEMA flood-hazard screening, and editable rental-investment scenarios.

Live prototype: https://frereilona-hub.github.io/CoastalScore/

## Current prototype scope

- French / English interface (home page texts in `index.html` and `en.js`, shared style in `site.css`).
- Florida property address entry and geocoding workflow.
- Point-based FEMA flood-hazard screening through a Cloudflare Worker relay.
- Editable rental cash-flow assumptions and a simplified downside scenario.
- Optional simplified debt-service scenario.
- Local property saving and side-by-side comparison in the current browser, from the V2 analysis (`compare.js`).
- Methodology and source transparency section.

## Important: prototype limitations

CoastalScore is not yet a production-grade risk platform and must not be used as the sole basis for an investment decision.

- No validated comprehensive property-level Climate Risk Score is currently calculated.
- FEMA screening is a point-based lookup, not a parcel/building determination. An empty result does not establish that a property is outside a flood hazard area.
- Insurance, taxes, rent, HOA and maintenance values are user-entered assumptions; the platform does not provide insurer quotes or verified market estimates.
- The downside scenario is a simplified sensitivity test, not a forecast.
- Saved properties are stored in browser local storage and are not synchronized to a user account.
- The assistant uses predefined responses and is not connected to a live AI model or live property-data feed.
- No payment, subscription, or commercial customer-account system is implemented.

Always verify information with official sources and qualified professionals.

## CoastalScore V2 — modular workspace

The first executable V2 workspace is available in **[v2/](./v2/)**. It is developed separately from the root prototype to protect the current live experience.

- [Open the V2 application source](./v2/index.html)
- [Read the V2 engineering notes](./v2/README.md)
- [Read the product architecture](./PRODUCT-ARCHITECTURE-V2.md)

The current V2 shell includes a property draft, a deterministic financial scenario calculator, and evidence-quality rules. It does not yet geocode addresses, retrieve new climate datasets, or calculate a validated risk score.

## Prototype audit

See **[AUDIT-AND-STAGE-1-CHECKLIST.md](./AUDIT-AND-STAGE-1-CHECKLIST.md)** for the source-code audit, known limitations, live-test requirements, risk priorities, and Stage 1 exit criteria.

## Beta testing

The current goal is product discovery, not monetization. We are seeking feedback from a small group of Florida residential investors to learn which parts of the workflow are useful, which data sources they require, and what would make them trust the results.

See **[BETA-TESTING-KIT.md](./BETA-TESTING-KIT.md)** for:
- a five-minute demo script;
- the current product limitations to disclose;
- investor interview questions;
- a feedback capture template;
- initial beta success criteria.

See **[INVESTOR-INTERVIEW-TRACKER.md](./INVESTOR-INTERVIEW-TRACKER.md)** for outreach messages, follow-up cadence, a five-prospect tracker, and rules for deciding what to build from interview evidence.

## FEMA relay setup

The browser calls the Cloudflare Worker configured in `index.html`. The worker source is in `fema-worker.js`.

See **[FEMA-WORKER-SETUP.md](./FEMA-WORKER-SETUP.md)** for deployment and testing instructions. Updating the worker source file in GitHub does not automatically deploy the worker to Cloudflare.

## Development validation

The repository includes `scripts/validate-site.mjs`, a lightweight static validation script that checks inline JavaScript syntax, duplicate HTML IDs, and literal DOM references.

Run it in an environment with Node.js:

```bash
node scripts/validate-site.mjs
```

This check does not replace browser testing or live verification of external services.

## Current stage

**Stage 1 — Prototype demonstration and user validation.**

No payment feature or subscription should be added until the product's data coverage, reliability, and user demand have been validated.

## Presentation, plans, terms and account

- `index.html` presents the tools and the three planned plans. Its screenshots are in `images/`, one per language.
- `offer.js` is the only file to change for the prices and the company details. Empty fields are shown as still to be completed.
- `legal.html` holds the seven documents in French and English. They are drafts and need a lawyer's review before any sale.
- `account.html` shows what this browser keeps. On GitHub Pages there is no sign-in. On Cloudflare, `server/` adds sign-in by emailed code and Stripe subscriptions once they are switched on: see `server/README.md`. Once sales are open, `server/access.js` decides which files each plan opens; until then, and on GitHub Pages, every tool is open.
- `footer.js` writes the links at the bottom of every page.
