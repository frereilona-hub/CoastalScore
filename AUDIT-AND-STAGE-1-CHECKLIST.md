# CoastalScore — Prototype audit and Stage 1 exit checklist

Audit date: 20 December 2026  
Scope: static source review of the default `main` branch, plus GitHub Actions results.  
Important: this is a code review, not a live browser test, penetration test, legal review, or validation of data accuracy.

## Executive summary

CoastalScore is a useful interactive prototype for product discovery. It already has a bilingual interface, a property-address workflow, a point-based flood-hazard lookup flow, editable rental assumptions, a downside scenario, and browser-local saved properties.

It is **not yet a production-ready property-risk product**. It should be demonstrated as an early prototype and used to learn what investors need. Do not charge for or represent its outputs as a verified property assessment.

## What is present in the code

| Area | Current implementation | Stage 1 status |
|---|---|---|
| Interface | Single-page HTML application; French/English language switching | Demonstrable |
| Address lookup | Esri geocoder, with OpenStreetMap Nominatim fallback; Florida confirmation checks | Must be tested live |
| Flood screening | Browser geocodes an address, then calls the configured Cloudflare Worker | Must be tested live |
| FEMA source | Worker queries FEMA NFHL layer 28; Miami-Dade GIS fallback is coded | Source/endpoint and live response need validation |
| Climate score | UI currently says “Not assessed” / awaiting verified sources; no comprehensive score calculation found in the reviewed flow | Correctly not claimed as complete |
| Financial calculator | User-entered purchase price, rent, insurance, tax, upkeep, vacancy, management, HOA and capex | Demonstrable as a calculator |
| Downside scenario | Simplified assumptions: rent reduction, higher vacancy, insurance, tax and upkeep | Must be labelled illustrative |
| Financing | Optional down-payment, interest-rate and term inputs calculate debt service and cash-on-cash output | Simplified; validate formulas and assumptions before MVP |
| Saved properties | Browser `localStorage`; saved records do not sync across browsers/devices | Prototype only |
| Assistant | Rule-based, predefined response branches; no live AI model connection found | Rename/describe as guided FAQ, not AI |
| Neighborhood data | Schools and crime are described as not integrated; methodology page points to source candidates | Not integrated |
| Payments/accounts | No connected account, subscription or payment workflow found | Not present; do not add in Stage 1 |
| PDF/export | Print stylesheet supports browser printing; no dedicated PDF generation pipeline found | Browser print-to-PDF only |

## Important findings and risks

### P0 — Must disclose during every demo

1. **Point-level flood screening is not a parcel or building determination.** The geocoder returns a coordinate, and the worker queries map features intersecting that point. A point may not represent the building footprint or parcel.
2. **No match is not a zero-risk result.** The UI already contains wording that a blank result does not mean no flood risk. Keep this warning visible.
3. **Financial outputs are based on user inputs.** The demo scenario values (including $650,000 purchase price, $4,200 monthly rent and $6,000 annual insurance) are illustrative placeholders, not market evidence or an insurance quote.
4. **No comprehensive climate score is calculated.** The current interface appropriately shows “Not assessed”; do not market a numerical climate score as available.
5. **No insurance estimator or insurer integration is present.** The calculator accepts an insurance amount entered by the user.
6. **No live AI is connected.** The assistant has predefined keyword-based answers.
7. **Saved properties are browser-local.** They are not an account-backed portfolio and can disappear if browser storage is cleared.

### P1 — Validate before inviting external testers

- Confirm the deployed GitHub Pages site is serving the current `main` branch version.
- Test the public Cloudflare Worker endpoint from an actual browser and record its response, latency, source and timestamp.
- Test Esri address matching for the demo address and at least two other Miami addresses; confirm that returned coordinates correspond to the intended location.
- Test FEMA responses for different zone types and a no-feature response. Check that the wording never overstates the meaning of the point lookup.
- Confirm that the Miami-Dade fallback layer and its field mapping are still valid and clearly labelled as a county-hosted FEMA-derived source.
- Check browser console/network errors in desktop Chrome and mobile Safari.
- Test the full financial calculator with hand-calculated examples, including zero interest, missing values, negative cash flow and debt-service inputs.
- Test local save, reload, edit, compare, and browser-storage failure behaviour.
- Test language switching through every major screen, including error and loading states.
- Test the print-to-PDF experience; ensure the output clearly labels demo inputs and limitations.

### P2 — Defer until investor feedback

- Parcel/building-level climate data and a transparent multi-hazard methodology.
- Verified insurance estimates or quote-provider integrations.
- Verified rent comparables and local operating-cost datasets.
- Schools, crime and neighborhood data integrations.
- Real user accounts and cloud-synced portfolios.
- Dedicated PDF report generation.
- Payments and subscriptions.
- Live AI assistant.

Do not build P2 features simply because they are technically possible. Rank them using investor feedback and evidence of willingness to use the workflow.

## Stage 1 demo rules

- Use the existing 1200 Brickell Ave demo address only as a demonstration address.
- Say explicitly that the prototype is not a verified property assessment.
- Never fill in missing FEMA data manually or infer “low risk” from an empty response.
- Label all financial assumptions as illustrative unless the tester supplies and verifies their own figures.
- Invite the investor to critique the workflow; do not ask for payment.
- Do not ask testers to share passwords, sensitive financial documents, or confidential property records.

## Recommended Stage 1 test matrix

| Test | Expected outcome | Evidence to record |
|---|---|---|
| Load the Miami demo address | Address is inserted and analysis opens | Screen and matched address |
| Geocode demo address | Florida candidate and coordinates returned | Provider, coordinates, match quality |
| Run flood screening | Worker returns a structured response or a clear unavailable state | HTTP result, source, timestamp, feature count |
| No flood feature | UI says risk is undetermined, not “safe” | Exact status text |
| Load financial demo | Inputs populate and calculations update | Input values and outputs |
| Change insurance cost | Cash flow and downside outputs update | Before/after calculation |
| Save and reload a property | Data persists in the same browser | Browser/device used |
| Switch FR/EN | Main workflow and errors remain understandable | Missing/untranslated strings |
| Print report | Browser print view is readable and includes limitations | PDF/print preview |

## Stage 1 exit criteria

Stage 1 is complete when:
- the live demo flow has been tested on desktop and mobile;
- the address and FEMA workflows have known, documented success/failure states;
- all example values and prototype limitations are disclosed;
- at least 5 target investors have been invited to test or interview;
- at least 3 substantive investor feedback records have been collected;
- the top 3 product requirements are ranked from evidence, not guesses.

The first user conversations are the gate to Stage 2. No payment system or commercial claims are required for Stage 1.

## Files for the current phase

- [README — product scope and limitations](./README.md)
- [Beta testing kit — demo script and interview questions](./BETA-TESTING-KIT.md)
- [FEMA Worker setup notes](./FEMA-WORKER-SETUP.md)

## Open questions for the founder / live test

1. Can the deployed Worker still reach FEMA and the Miami-Dade fallback?
2. Do the geocoded coordinates land on the correct property for the demo and test addresses?
3. Which part of the combined workflow do Miami investors value most?
4. What evidence and precision would make them trust a property report?
5. Would they use this before every offer, only for coastal properties, or not at all?
