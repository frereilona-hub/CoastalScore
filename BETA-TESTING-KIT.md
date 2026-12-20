# CoastalScore — Private Beta Testing Kit

Version: 0.1  
Purpose: collect product feedback on the current prototype. This is **not** a commercial property-risk report or an investment recommendation.

## 1. What CoastalScore is today

CoastalScore is an early decision-support prototype for residential real-estate investors researching Florida properties. It brings together:
- address entry and location lookup;
- a point-based FEMA flood-hazard screening workflow;
- an editable rental-property cash-flow calculator;
- a downside scenario;
- local property saving/comparison in the current browser;
- a French/English interface.

The prototype does **not** currently provide a validated, comprehensive property-level climate score, an insurance quote, live AI advice, verified rent comps, or a connected investor account/portfolio database.

## 2. Important limitations to disclose

Please keep these points visible during every demonstration:
- A FEMA point lookup is only a screening result. The address point may not match the parcel or building footprint. A returned empty feature list does not prove that the property has no flood risk.
- Confirm flood information on the official FEMA map and, where appropriate, with the county, an elevation certificate, and qualified professionals.
- The calculator uses figures entered by the user. It does not retrieve verified rents, insurance premiums, taxes, HOA fees, or maintenance costs.
- The downside scenario is a simplified sensitivity test, not a forecast.
- Saved properties are stored in the browser's local storage. They are not synced to an account or shared across devices.
- The assistant uses predefined responses. It is not connected to a live AI model or live property-data feed.
- The print/export control opens the browser's print dialogue; users can choose “Save as PDF”.
- Do not use prototype outputs as the sole basis for an offer, purchase, insurance decision, lending decision, or other financial commitment.

## 3. Five-minute demo script

### Opening (30 seconds)
“CoastalScore is an early-stage research tool designed to help Florida residential investors bring climate exposure checks and rental-property assumptions into one review. We are testing the workflow with investors before deciding what to build next.”

### Step A — Explore the interface (45 seconds)
1. Open https://frereilona-hub.github.io/CoastalScore/
2. Switch to **EN**.
3. Point out the Overview, Property Analysis, Compare, Portfolio, Financial Simulations, Assistant, and Methodology sections.
4. Explain that this is a prototype and that demo values are labelled as illustrative.

### Step B — Try a Miami address (90 seconds)
1. On the overview page, choose **Load Miami example**.
2. The example address is 1200 Brickell Ave, Miami, FL 33131.
3. Open Property Analysis.
4. Run the FEMA screening and show the source, timestamp, status, and any returned attributes.
5. Explain that this is a coordinate-based screening only, not a parcel-level determination. Open the official FEMA map to verify independently.

If address lookup or FEMA screening fails, record the error and continue with the financial calculator. Do not invent or manually fill a FEMA result.

### Step C — Try the financial calculator (90 seconds)
1. Open Financial Simulations.
2. Load the illustrative scenario.
3. Explain that the example inputs are placeholders, not market data or an insurance quote.
4. Change one assumption (for example, annual insurance or vacancy) and show how the base and downside scenarios change.
5. Explain that financing outputs are simplified and do not include every acquisition, tax, or ownership cost.

### Step D — Save and compare (45 seconds)
1. Save the example property in the current browser.
2. Open Compare / Portfolio.
3. Explain that saved records live only in that browser and are not backed by a user account.

### Closing (30 seconds)
“We are not asking you to buy anything. We want to understand which parts of this workflow would actually help you evaluate a property, what evidence you would need to trust it, and what is missing.”

## 4. Questions for investor testers

Ask the tester to answer honestly; “I would not use this” is useful feedback.

1. How do you currently screen a Florida property before making an offer?
2. Which is most valuable to you: flood/climate screening, insurance-cost planning, rental cash-flow analysis, or comparing several properties?
3. What information is missing before you would trust a property report?
4. Which sources do you consider essential (FEMA, county GIS, NOAA, insurer quote, tax records, rent comparables, inspection, other)?
5. What level of geographic precision do you require: address point, parcel, building, or unit?
6. Would you want to compare multiple properties side by side? How many?
7. At what stage of your purchase process would you use CoastalScore?
8. What would make you return to the product more than once?
9. What would stop you from using it?
10. If the data were independently verified and the report clearly documented its sources and limitations, would you consider paying for it? What would you expect it to include?

## 5. Feedback capture template

For each tester, record:
- Date:
- Investor profile (only what they choose to share):
- Property type / Florida market:
- Current due-diligence workflow:
- Most useful feature:
- Biggest missing feature:
- Data sources they require:
- Trust concerns:
- Would they test again? Why / why not?
- Would they pay for a verified report? Under what conditions?
- Exact words or suggestions:
- Permission to follow up: Yes / No

Do not collect sensitive personal information, account credentials, or confidential property documents during prototype testing.

## 6. Beta success criteria

The first validation round is successful if we obtain:
- 5 investor conversations or completed feedback forms;
- at least 3 people who complete the demo workflow;
- a ranked list of the top 3 missing requirements;
- evidence of whether investors value the combined climate + insurance + rental-finance workflow;
- a clear decision on what belongs in the next MVP iteration.

Do not add payment or subscription features during this validation round.

## 7. Founder follow-up message

“Thanks for taking the time to test CoastalScore. Your feedback will help us decide what to improve before a wider beta release. If you're open to it, I may follow up with a short question once we've reviewed the feedback. There is no purchase or commitment involved.”

---
Internal note: update this guide whenever the live prototype changes. Verify the current deployed website and FEMA relay before each external demo; GitHub source code alone does not prove that external services are live.
