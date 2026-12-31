import { addressFromListingUrl } from "./domain/listing-link.js";
import { floridaZip, listingLinks } from "./domain/listing-search.js";
import { createEvidenceRecord, EvidenceStatus } from "./domain/quality.js";
import { lookupFemaPoint } from "./domain/fema.js";
import { addParcelZones } from "./domain/parcel-flood.js";
import { findParcelPin } from "./domain/parcel-pin.js";
import { preparePropertyLocation, pinnedLocation, assessConfirmedPropertyLocation } from "./domain/property-analysis.js";
import { calculateFinancialRiskScore, assessFloodScreening } from "./domain/scores.js";
import { loadNeighborhoodSnapshot } from "./domain/neighborhood.js";
import { loadPropertyRecord, officialRecordUrl, splitUnit, findUnit } from "./domain/property-record.js";
import { loadHazardIndex, loadCoastalEvidence } from "./domain/climate-hazards.js";
import { fetchCensusJsonp } from "./domain/census-jsonp.js";
import { refineMiamiDadeLocation } from "./domain/miami-dade-address.js";
import { refineBrowardLocation } from "./domain/broward-address.js";
import { mapBackgrounds, hasSharpPhotos } from "./domain/satellite.js";
import { refinePalmBeachLocation, addPalmBeachRooms } from "./domain/palm-beach.js";
import { buildSavedAnalysis, propertyKey, readSavedAnalyses, saveAnalysis } from "./domain/saved-property.js";
import { buildClimateDashboard } from "./domain/climate-dashboard.js";
import { calculateOverallScore } from "./domain/overall-score.js";
import { renovationPayback } from "./domain/renovation.js";
import { loadNearbySchools } from "./domain/schools.js";
import { loadNearbySales } from "./domain/nearby-sales.js";
import { PRO, loadAccess, lock, lockNotice } from "../../access.js";

// Tools of a plan are loaded only when it opens them: the server refuses these files otherwise.
const accessLevel = await loadAccess();
const loadTool = (level, path) => accessLevel >= level ? import(path).catch(() => null) : null;
const [finance, propertyTax, clientPage] = await Promise.all([
  loadTool(PRO, "./domain/financial.js"), loadTool(PRO, "./domain/property-tax.js"), loadTool(PRO, "./domain/client-page.js")
]);
const investorTools = Boolean(finance && propertyTax);
const { calculateOperatingScenario } = finance || { calculateOperatingScenario: () => ({ ok: false, errors: ["locked"] }) };
const { TAX_YEAR, estimatePropertyTax, taxRate } = propertyTax || { TAX_YEAR: null, estimatePropertyTax: () => null, taxRate: () => null };

const byId = (id) => document.getElementById(id);
const money = (value) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
}).format(value);

const initialEvidence = [
  createEvidenceRecord({ metric: "flood", status: EvidenceStatus.NOT_ASSESSED }),
  createEvidenceRecord({ metric: "wind", status: EvidenceStatus.NOT_ASSESSED }),
  createEvidenceRecord({ metric: "heat", status: EvidenceStatus.NOT_ASSESSED }),
  createEvidenceRecord({ metric: "coastal", status: EvidenceStatus.NOT_ASSESSED })
];

let preparedLocation = null;
let map = null;
let marker = null;
let selectedCoordinates = null;
let neighborhoodSnapshot = null;
let climateEvidenceRecords = [];

// The legacy CoastalScore workspace already used this FEMA relay. Keep it as a
// prefilled pilot endpoint, but always show the real lookup result as authoritative.
// The first relay only answers GitHub Pages and local tests; on Cloudflare, the site has its own.
const DEFAULT_FEMA_WORKER_URL = /(^localhost|^127\.0\.0\.1|\.github\.io)$/.test(location.hostname)
  ? "https://coastalscore-fema.frereilona.workers.dev/" : new URL("/api/fema", location.origin).href;
const CONNECTION_SETTINGS_KEY = "coastalscore-v2-data-connections";

function initializeDataConnections() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CONNECTION_SETTINGS_KEY) || "{}");
  } catch {
    saved = {};
  }
  byId("censusProxyUrl").value = typeof saved.censusProxyUrl === "string" ? saved.censusProxyUrl : "";
  // An old empty saved value must never override the known FEMA pilot endpoint.
  const savedFemaUrl = typeof saved.femaWorkerUrl === "string" ? saved.femaWorkerUrl.trim() : "";
  byId("femaWorkerUrl").value = savedFemaUrl || DEFAULT_FEMA_WORKER_URL;
  byId("nwsWorkerUrl").value = typeof saved.nwsWorkerUrl === "string" ? saved.nwsWorkerUrl : "";

  ["censusProxyUrl", "femaWorkerUrl", "nwsWorkerUrl"].forEach((id) => {
    byId(id).addEventListener("change", saveDataConnections);
    byId(id).addEventListener("blur", saveDataConnections);
  });
}

function saveDataConnections() {
  const settings = {
    censusProxyUrl: byId("censusProxyUrl").value.trim(),
    femaWorkerUrl: byId("femaWorkerUrl").value.trim(),
    nwsWorkerUrl: byId("nwsWorkerUrl").value.trim()
  };
  try {
    localStorage.setItem(CONNECTION_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The app remains usable for the current session when browser storage is blocked.
  }
}

function currentFinancialInputs() {
  return {
    price: byId("price").value,
    monthlyRent: byId("rent").value,
    insurance: byId("insurance").value,
    tax: byId("tax").value,
    maintenance: byId("maintenance").value,
    vacancyPct: byId("vacancy").value,
    hoaMonthly: byId("hoa").value,
    managementFeePct: byId("management").value,
    downPaymentPct: byId("downPayment").value,
    interestRatePct: byId("interestRate").value,
    loanTermYears: byId("loanTerm").value,
    closingCostsPct: byId("closingCosts").value
  };
}

const levelOf = (points) => points === null ? "" : points >= 70 ? "lower" : points >= 45 ? "moderate" : "high";
const LEVELS = { "": "Not available", lower: "Lower risk", moderate: "Moderate risk", high: "High risk" };

const floodOf = (records) => records.find((item) => item?.metric === "fema_nfhl_point_lookup");
function climateInputs(records, climate) {
  const flood = floodOf(records);
  return {
    floodRisk: assessFloodScreening(flood?.status === "estimated" ? { ...flood, status: "verified" } : flood).score,
    annualLossPer100k: climate.annualLossPer100k,
    seaLevel: records.find((item) => item?.metric === "coastal_elevation_sea_level")?.value?.seaLevel
  };
}

/**
 * Shows each risk as soon as its source answers, before the property record is known.
 * The rest of the lot can only make the flood zone worse: unless it is already high, neither
 * its level nor a score is shown before that check.
 */
function renderPreview(records) {
  const climate = buildClimateDashboard(records);
  const result = calculateOverallScore(climateInputs(records, climate));
  renderQuick(result, climate, records);
  const has = (metric) => records.some((item) => item.metric === metric);
  const wait = (id, text = "") => { byId(id).dataset.level = ""; byId(id).textContent = "Loading…"; byId(id + "Text").textContent = text; };
  const highFlood = levelOf(result.points.flood) === "high";
  if (!has("fema_nfhl_point_lookup")) wait("quickFlood");
  else if (!highFlood && result.points.flood !== null) wait("quickFlood", "The rest of the lot is being checked.");
  if (!has("fema_national_risk_index")) wait("quickStorm");
  if (!has("coastal_elevation_sea_level")) wait("quickSea");
  wait("quickSale");
  const early = highFlood && result.score !== null;
  if (!early) byId("quickScore").textContent = "…";
  byId("quickLabel").textContent = early ? result.label : "Score being worked out";
  byId("quickNote").textContent = early ? "First score: it may still move a little while the property record loads." : "Each result appears as soon as its official source answers.";
  document.body.classList.add("preview");
}

/** The last sale in the official record. It informs, and does not count in the score. */
function renderQuickSale() {
  const sale = propertyRecord?.status === "found" ? propertyRecord.lastSale : null;
  const chooseFirst = buildingUnits.length && propertyRecord?.status !== "found";
  byId("quickSale").textContent = sale ? money(sale.price) : "Not available";
  const [year, month] = String(sale?.date || "").split("-");
  setText(byId("quickSaleText"), chooseFirst ? "Choose your apartment in the details to see its last sale."
    : !sale ? "The official record gives no usable sale price."
      : [...(year ? ["Date of the sale:", ` ${month ? month + "/" : ""}${year}. `] : []),
        ...(sale.severalUnits ? ["This sale covered several units: the price is the total.", " "] : []),
        ...(sale.unusual ? ["The county does not count it as an ordinary market sale.", " "] : []),
        "This is not today’s value."]);
}

/** The short answer: the score and what weighs on it, in plain words. */
function renderQuick(result, climate, records) {
  const seaLoading = coastalPending && result.points.sea === null;
  const flood = records.find((item) => item?.metric === "fema_nfhl_point_lookup")?.value;
  const zone = flood?.higherOnParcel ? flood.parcelZones[0] : flood?.floodZone;
  const sea = records.find((item) => item?.metric === "coastal_elevation_sea_level")?.value?.seaLevel;
  byId("quickTitle").textContent = analyzedAddress;
  byId("quickScore").textContent = result.score === null ? "—" : String(result.score);
  byId("quickLabel").textContent = result.label;
  setText(byId("quickNote"), result.score === null ? "One of the main sources did not answer, so no score is shown. Try again in a moment."
    : seaLoading ? "Sea-level data is still loading: the score may change."
      : ["The higher the score, the better.", ...(result.points.finance === null ? [] : [" ", "It includes your financial figures."]),
        ...(result.points.sea === null ? [" ", "Sea level is not counted: no reliable answer here."] : [])]);
  for (const [id, points] of [["quickFlood", result.points.flood], ["quickStorm", result.points.storm], ["quickSea", result.points.sea]]) {
    byId(id).dataset.level = levelOf(points);
    byId(id).textContent = id === "quickSea" && seaLoading ? "Loading…" : LEVELS[levelOf(points)];
  }
  setText(byId("quickFloodText"), result.points.flood === null ? "FEMA gives no usable answer at this spot. That does not mean no risk."
    : [levelOf(result.points.flood) === "high" ? "Official high-risk flood area" : "Outside the official high-risk flood area", ` (FEMA ${zone})`, ...(flood.higherOnParcel ? [", ", "on part of the lot"] : []), ". ",
      levelOf(result.points.flood) === "high" ? "Lenders often require flood insurance here." : "This does not mean zero risk."]);
  setText(byId("quickStormText"), climate.annualLossPer100k === null ? "FEMA has no figure for this hazard in this area."
    : ["Average damage in the area:", ` ${money(climate.annualLossPer100k)} `, "per year, per $100,000 of building", ". ", ...(result.period === "older" ? ["Built before 1995: more exposed to wind."] : [])]);
  setText(byId("quickSeaText"), seaLoading ? "" : sea?.result === "water" ? ["Water would reach this spot if the sea rose by", ` ${sea.feet} ft (${(sea.feet * 0.3048).toFixed(1)} m).`]
    : sea?.result === "dry" ? ["No water at this spot, even if the sea rose by", ` ${sea.feet} ft (${(sea.feet * 0.3048).toFixed(1)} m).`] : "The NOAA map is inconclusive here: check the official viewer.");
  renderQuickSale();
  const land = propertyRecord?.status === "found" && propertyRecord.noBuilding;
  byId("quickLand").classList.toggle("hidden", !land);
  byId("quickSaleRow").hidden = Boolean(land && !propertyRecord.lastSale); // nothing sold, nothing to say
  byId("quickUnit").classList.toggle("hidden", !(buildingUnits.length && propertyRecord?.status !== "found"));
}

/** One stage at a time: "placing" the pin, "loading", then "located" with the results. */
function setStage(stage) {
  document.body.classList.remove("preview");
  for (const name of ["placing", "loading", "located"]) document.body.classList.toggle(name, name === stage);
  if (stage === "placing") window.setTimeout(() => map?.invalidateSize(), 0);
}

function showDetails(open) {
  document.body.classList.toggle("details", open);
  byId("toggleDetails").setAttribute("aria-expanded", String(open));
  byId("toggleDetails").textContent = open ? "Hide the details" : "See the details";
  if (!open || !map) return;
  map.invalidateSize();
  if (selectedCoordinates) map.setView([selectedCoordinates.latitude, selectedCoordinates.longitude], map.getZoom());
}

const YEAR_NOTES = {
  recent: "Built in 2002 or later, under the statewide building code: storm part raised.",
  middle: "Built between 1995 and 2001: storm part unchanged.",
  older: "Built before 1995: storm part lowered. Ask for the age of the roof and the wind mitigation report."
};

function renderOverall() {
  const records = climateEvidenceRecords;
  const climate = buildClimateDashboard(records);
  const financial = byId("financialRiskScore");
  const copy = floodOf(records)?.status === "estimated"; // the county or ArcGIS copy of the FEMA map
  const result = calculateOverallScore({
    ...climateInputs(records, climate),
    financialRisk: financial.closest(".figure").hidden || !/^\d+$/.test(financial.textContent) ? null : Number(financial.textContent),
    yearBuilt: currentProfile().year
  });
  byId("overallScore").textContent = result.score === null ? "—" : String(result.score);
  renderQuick(result, climate, records);
  const year = currentProfile().year;
  byId("overallYear").hidden = !records.length;
  setText(byId("overallYear"), ["Year built", ": ", year || (buildingUnits.length && propertyRecord?.status !== "found" ? "choose your apartment to see it" : "Not available")]);
  byId("overallLabel").textContent = !records.length ? "Confirm a property to get its score" : result.label;
  if (result.score === null) return setText(byId("overallDetail"), "Out of 100, higher is better. Our own method, not an official rating.");
  const names = { flood: "Flood zone", storm: "Storm damage", sea: "Sea level", finance: "Returns" };
  setText(byId("overallDetail"), Object.entries(names).flatMap(([key, name]) =>
    result.points[key] === null ? [name, ": ", "not counted", ". "] : [name, ": " + result.points[key] + ". "])
    .concat(YEAR_NOTES[result.period] || "Year built unknown: not counted.", " ")
    .concat(copy ? "Flood zone read from a copy of the FEMA map: check the official map." : []));
}

function refreshFinancials() {
  calculateRenovation();
  showFinancials();
  renderOverall();
}

function showFinancials() {
  const scenario = calculateOperatingScenario(currentFinancialInputs());
  if (!scenario.ok) {
    byId("gross").textContent = "Not assessed";
    byId("noi").textContent = "Check assumptions";
    byId("yield").textContent = "—";
    byId("stressNoi").textContent = "—";
    byId("stressYield").textContent = "—";
    byId("resilience").textContent = "—";
    byId("monthlyMortgage").textContent = "—";
    byId("debtService").textContent = "—";
    byId("cashInvested").textContent = "—";
    byId("cashFlow").textContent = "—";
    byId("cashOnCash").textContent = "—";
    byId("breakEvenRent").textContent = "—";
    byId("breakEvenOperatingRent").textContent = "—";
    byId("rentAboveBreakEven").textContent = "—";
    byId("stressCashFlow").textContent = "—";
    byId("financialRiskScore").textContent = "—";
    byId("financialRiskLabel").textContent = "Complete assumptions to calculate";
    byId("financialRiskDrivers").textContent = "No score until the financial inputs are valid.";
    return;
  }
  byId("gross").textContent = money(scenario.grossAnnualRent);
  byId("noi").textContent = money(scenario.netOperatingIncome);
  byId("yield").textContent = `${scenario.noiYieldPct.toFixed(2)}%`;
  renderReport();
  byId("monthlyMortgage").textContent = money(scenario.monthlyMortgagePayment);
  byId("debtService").textContent = money(scenario.annualDebtService);
  byId("cashInvested").textContent = money(scenario.cashInvested);
  byId("cashFlow").textContent = money(scenario.cashFlowAfterDebtService);
  byId("cashOnCash").textContent = scenario.cashOnCashPct === null ? "—" : `${scenario.cashOnCashPct.toFixed(2)}%`;
  byId("breakEvenRent").textContent = scenario.breakEvenRentMonthly === null ? "—" : money(scenario.breakEvenRentMonthly);
  byId("breakEvenOperatingRent").textContent = scenario.breakEvenOperatingRentMonthly === null ? "—" : money(scenario.breakEvenOperatingRentMonthly);
  byId("rentAboveBreakEven").textContent = scenario.rentAboveBreakEvenMonthly === null ? "—" : money(scenario.rentAboveBreakEvenMonthly);
  byId("stressNoi").textContent = money(scenario.stress.netOperatingIncome);
  byId("stressYield").textContent = `${scenario.stress.noiYieldPct.toFixed(2)}%`;
  byId("stressCashFlow").textContent = money(scenario.stress.cashFlowAfterDebtService);
  byId("resilience").textContent = scenario.resilience === "resilient"
    ? "Positive under downside scenario"
    : scenario.resilience === "sensitive"
      ? "Sensitive to downside scenario"
      : "Negative under base scenario";
  if (!Number(byId("insurance").value) && Number(byId("tax").value)) {
    byId("financialRiskScore").textContent = "—";
    byId("financialRiskLabel").textContent = "Add your insurance quote";
    byId("financialRiskDrivers").textContent = "Without this cost the result would look better than it really is.";
    return;
  }
  if (!Number(byId("insurance").value) || !Number(byId("tax").value)) {
    // At $0 for insurance and tax, any score would look better than reality.
    byId("financialRiskScore").textContent = "—";
    byId("financialRiskLabel").textContent = "Add insurance and property tax";
    byId("financialRiskDrivers").textContent = "Without these two costs the result would look better than it really is.";
    return;
  }
  if (propertyRecord?.type === "Condo" && !Number(byId("hoa").value)) {
    byId("financialRiskScore").textContent = "—";
    byId("financialRiskLabel").textContent = "Add the monthly HOA fee";
    byId("financialRiskDrivers").textContent = "Condo: also enter the monthly HOA fee.";
    return;
  }
  const financialRisk = calculateFinancialRiskScore(scenario);
  byId("financialRiskScore").textContent = String(financialRisk.score);
  byId("financialRiskLabel").textContent = financialRisk.label;
  byId("financialRiskDrivers").textContent = financialRisk.drivers.join(" · ");
}

function showLocationError(message) {
  byId("addressStatus").textContent = message;
  byId("locationPanel").classList.remove("hidden");
  byId("confirmLocation").disabled = true;
}

function updateCoordinateReadout() {
  if (!selectedCoordinates) return;
  byId("coordinateReadout").textContent =
    `Selected pin: ${selectedCoordinates.latitude.toFixed(6)}, ${selectedCoordinates.longitude.toFixed(6)}. Drag the marker or click the map to adjust it.`;
}

let backgrounds = null;
let satellite = false;
// Dark photos need a light outline.
const outlineStyle = () => ({ color: satellite ? "#ffe066" : "#3388ff" });

function setMapView(next) {
  satellite = next;
  for (const [id, active] of [["planView", !satellite], ["satelliteView", satellite]]) {
    byId(id).classList.toggle("active", active);
    byId(id).setAttribute("aria-pressed", String(active));
  }
  if (map) {
    map.removeLayer(backgrounds[satellite ? "plan" : "photos"]);
    map.addLayer(backgrounds[satellite ? "photos" : "plan"]);
    parcelLayer?.setStyle(outlineStyle());
  }
  showPhotoNote();
}

function showPhotoNote() {
  const center = map?.getCenter();
  byId("photoNote").classList.toggle("hidden", !satellite || !center || hasSharpPhotos({ latitude: center.lat, longitude: center.lng }));
}

function initializeMap() {
  if (!window.L || map) return;
  map = window.L.map("propertyMap", { scrollWheelZoom: false }).setView([25.7617, -80.1918], 11);
  backgrounds = mapBackgrounds(window.L);
  backgrounds[satellite ? "photos" : "plan"].addTo(map);
  map.on("moveend", showPhotoNote);
  map.on("click", (event) => {
    if (preparedLocation) moveMarker(event.latlng.lat, event.latlng.lng);
  });
}

// Public data services drop connections now and then: retry before giving up.
/** Address services normally answer within a second: a silent one is asked again soon. */
async function fetchQuickly(url) {
  const ask = () => fetch(url, { signal: AbortSignal.timeout(4000) });
  try {
    const response = await ask();
    if (response.status < 500) return response;
  } catch { /* asked again below */ }
  return ask();
}
const lookUpCensus = (target) => fetchCensusJsonp(target, { timeoutMs: 4000 }).catch(() => fetchCensusJsonp(target, { timeoutMs: 8000 }));

async function fetchWithRetry(url, options = {}) {
  const attempts = 4;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(options.timeout || 15000) });
      if (response.status < 500 || attempt === attempts) return response;
    } catch (error) {
      if (attempt === attempts || error?.name === "TimeoutError") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
  }
}

// Text may come in pieces so that each one can be translated.
function setText(element, content) {
  element.replaceChildren(...[].concat(content).map((part) => document.createTextNode(part)));
}

const PROFILE_FIELDS = ["profileType", "profileBeds", "profileBaths", "profileArea", "profileYear", "profileLot"];
let parcelLayer = null;
let propertyRecord = null;
let nearbySales = null;
let requestedUnit = null;
let buildingUnits = [];
let lookupNumber = 0;
let taxEstimated = false;
let priceSource = null; // where the starting price comes from: market, sale or assessed
let confirmedPlace = null; // coordinates and parcel outline of the results on screen
// Fields the user typed in are never overwritten by public data.
const editedByUser = new Set();
let analyzedAddress = "";
let knownPin = null; // spot clicked on the parcel map, for that address only
let savedLookup = null;
let coastalPending = false;
let pendingSources = 0; // slow sources still expected for the results on screen
let figuresChanged = false; // since the last save
const exampleInputs = new Set(); // price or rent still at the example value
const EXAMPLE_PRICE = byId("price").defaultValue;
const EXAMPLE_RENT = byId("rent").defaultValue;

function clearParcel() {
  // Also invalidates requests in flight, so a late reply cannot show another property.
  lookupNumber += 1;
  if (parcelLayer) { parcelLayer.remove(); parcelLayer = null; }
  buildingUnits = [];
  byId("unitPicker").classList.add("hidden");
  byId("unitStatus").textContent = "";
  if (propertyRecord?.status === "found") {
    PROFILE_FIELDS.forEach((id) => { byId(id).value = ""; });
    byId("profileStatus").textContent = "";
  }
  propertyRecord = null;
  nearbySales = null;
  renderNearbySales();
  byId("parcelStatus").textContent = "";
  byId("publicRecord").replaceChildren();
}

function publicRecordRows(record) {
  if (record?.status !== "found") return [];
  return [
    ...(record.useName ? [["Recorded use", record.useName]] : []),
    ...(record.publicLand ? [["Owner", "Public body, according to the state file"]] : []),
    ...(record.siteAddress && !record.unit ? [["Official address", record.siteAddress]] : []),
    ...(record.unit ? [["Unit", record.unit]] : []),
    record.unit && !record.marketValue
      ? ["Assessed value (tax)", record.assessedValue ? money(record.assessedValue) + (record.assessedValueYear ? ` (${record.assessedValueYear})` : "") : "Not available"]
      : ["Official market value", record.marketValue ? money(record.marketValue) + (record.marketValueYear ? ` (${record.marketValueYear})` : "") : "Not available"],
    ["Last recorded sale", record.lastSale ? [money(record.lastSale.price) + (record.lastSale.date ? ` (${record.lastSale.date})` : ""),
      ...(record.lastSale.severalUnits ? [" ", "This sale covered several units: the price is the total."] : []),
      ...(record.lastSale.unusual ? [" ", "The county does not count it as an ordinary market sale."] : [])] : "No usable sale price in the record"],
    ["Parcel number", record.parcelId || "Not available"],
    ["Source", record.source]
  ];
}

function showPropertyRecord(record) {
  if (record.outline && map) parcelLayer = window.L.geoJSON(record.outline, { interactive: false, style: outlineStyle() }).addTo(map);
  if (record.status === "units") {
    showUnitPicker(record);
    return;
  }
  propertyRecord = record;
  if (record.status !== "found") {
    byId("parcelStatus").textContent = record.reason;
    return;
  }
  fillProperty(record);
  if (requestedUnit) byId("unitStatus").textContent = "This record covers the whole parcel, not your unit. Move the pin onto the building and confirm again.";
}

function showUnitPicker({ units, reason }) {
  buildingUnits = units;
  const select = byId("unitSelect");
  select.replaceChildren(new Option("Choose a unit…", ""), ...units.map((unit, index) => new Option(unit.label, String(index))));
  byId("unitPicker").classList.remove("hidden");
  byId("unitHelp").hidden = false;
  // Nothing is known about the unit yet: no leftover or default details on screen.
  PROFILE_FIELDS.forEach((id) => { byId(id).value = ""; });
  byId("parcelStatus").textContent = reason;
  if (!requestedUnit) return;
  const match = findUnit(units, requestedUnit, byId("address").value);
  if (match) {
    select.value = String(units.indexOf(match));
    fillProperty(match.record);
  } else {
    byId("unitStatus").textContent = "This unit is not in the county list. Choose one from the list.";
  }
}

function chooseUnit() {
  const unit = buildingUnits[Number(byId("unitSelect").value || -1)];
  if (!unit) return;
  byId("unitStatus").textContent = "";
  editedByUser.delete("price");
  if (propertyRecord?.unit && propertyRecord !== unit.record) resetPropertyCosts();
  fillProperty(unit.record);
  prefillFinancials();
  restoreSavedInputs();
  if (!byId("saveProperty").disabled) { savedLookup = null; setSaveState(true); }
  renderReport();
  addUnitRooms(unit.record);
}

/** In Palm Beach, rooms are read once the unit is chosen: they arrive a moment later. */
async function addUnitRooms(record) {
  const lookup = lookupNumber;
  if (!await addPalmBeachRooms(record, fetchWithRetry) || lookup !== lookupNumber || propertyRecord !== record) return;
  for (const [id, value] of [["profileBeds", record.beds], ["profileBaths", record.baths]]) {
    if (value && !byId(id).value) byId(id).value = value;
  }
  renderReport();
  if (savedLookup === lookup && !figuresChanged) saveForComparison();
}

function fillProperty(record) {
  byId("unitHelp").hidden = true;
  propertyRecord = record;
  setText(byId("parcelStatus"), ["Parcel outline shown. Folio:", " " + (record.parcelId || "—")]);
  byId("publicRecord").replaceChildren(...[["Year built", record.yearBuilt ? String(record.yearBuilt) : record.noBuilding ? "No building recorded" : "Not available"], ...publicRecordRows(record)].map(([label, value]) => {
    const item = document.createElement("div");
    item.className = "evidence-item";
    const strong = document.createElement("strong");
    strong.textContent = label;
    const small = document.createElement("small");
    setText(small, value);
    item.append(strong, small);
    return item;
  }));
  const official = officialRecordUrl(record);
  if (official) {
    const link = document.createElement("a");
    Object.assign(link, { className: "btn secondary parcel-link", href: official, target: "_blank", rel: "noopener", textContent: "Open the official parcel record" });
    byId("publicRecord").append(link);
  }
  const values = {
    profileType: record.type, profileBeds: record.beds, profileBaths: record.baths,
    profileArea: record.livingArea, profileYear: record.yearBuilt, profileLot: record.lotSize
  };
  for (const id of PROFILE_FIELDS) byId(id).value = values[id] ?? "";
  byId("profileStatus").textContent = "Loaded from public records";
  showNearbySales(record);
}

/** Arrives after the score: nobody waits for it. */
async function showNearbySales(record) {
  const lookup = lookupNumber;
  nearbySales = { status: "loading", sales: [] };
  renderNearbySales();
  const found = selectedCoordinates && await loadNearbySales(selectedCoordinates, record, fetchWithRetry);
  if (lookup !== lookupNumber || propertyRecord !== record) return;
  nearbySales = found;
  renderNearbySales();
}

/** One line in the short answer, and at most five sales in the details. */
function renderNearbySales() {
  const sales = nearbySales?.sales || [], line = byId("quickNearby");
  const loading = nearbySales?.status === "loading";
  line.hidden = !nearbySales && propertyRecord?.status !== "found";
  byId("nearbySales").classList.toggle("hidden", !nearbySales || loading);
  if (!sales.length) setText(line, loading ? "Looking for nearby sales…" : !nearbySales ? "Nearby sales: shown for houses and apartments whose size is known."
    : nearbySales.status === "found" ? "No comparable recent sale found within half a mile." : "The sales could not be loaded. Try again in a moment.");
  if (!nearbySales || loading) return;
  if (sales.length) {
    const prices = sales.map((sale) => sale.price), low = money(Math.min(...prices)), high = money(Math.max(...prices));
    setText(line, ["Sold nearby, similar size:", ` ${low === high ? low : low + " – " + high} (${sales.length}). `, "See the details."]);
  }
  setText(byId("nearbySalesNote"), nearbySales.status !== "found" ? "The sales could not be loaded. Try again in a moment."
    : !sales.length ? "No comparable recent sale found within half a mile."
      : ["Similar size, within half a mile, since", ` ${nearbySales.since}. `, nearbySales.county ? "County record: very unusual prices are left out, but it does not say if a sale was ordinary." : "State record: only sales counted as ordinary.",
        " ", "Condition and view can change a price a lot. This is not an appraisal."]);
  byId("nearbySalesList").replaceChildren(...sales.map((sale) => {
    const item = document.createElement("div"), price = document.createElement("strong"), detail = document.createElement("small"), [year, month] = sale.date.split("-");
    item.className = "evidence-item";
    price.textContent = money(sale.price);
    detail.textContent = `${sale.address} · ${month}/${year} · ${Math.round(sale.area * 0.092903)} m² (${sale.area.toLocaleString("en-US")} sq ft)`;
    item.append(price, detail);
    return item;
  }));
}

// These costs belong to one property: they must not follow the user to the next one.
function resetPropertyCosts() {
  for (const id of ["insurance", "tax", "maintenance", "hoa", "renoBudget", "renoContingency"]) {
    byId(id).value = byId(id).defaultValue;
    editedByUser.delete(id);
  }
  showTaxEstimate(null);
}

/** Follows the price until the user types a tax. An example price gives no estimate. */
function refreshTaxEstimate() {
  if (editedByUser.has("tax")) { showTaxEstimate(null); return; }
  const rate = propertyRecord?.status === "found" ? taxRate(propertyRecord) : null;
  const tax = exampleInputs.has("price") ? null : estimatePropertyTax(byId("price").value, rate);
  if (tax || taxEstimated) byId("tax").value = tax ?? byId("tax").defaultValue;
  showTaxEstimate(tax ? rate : null);
}

function showTaxEstimate(rate) {
  taxEstimated = Boolean(rate);
  const note = byId("taxNote");
  note.replaceChildren();
  note.classList.toggle("hidden", !rate);
  if (!rate) return;
  setText(note, ["Property tax: estimate for a buyer without homestead exemption, price ×", ` ${(rate.millage / 10).toFixed(2)}% `,
    rate.exact ? "(official rate" : "(official county average", ` ${TAX_YEAR}, ${rate.place}). `,
    ...(rate.exact ? [] : ["The exact rate depends on the city.", " "]),
    "Waste fees and special assessments are not included.", " "]);
  const link = document.createElement("a");
  Object.assign(link, { href: rate.sourceUrl, target: "_blank", rel: "noopener", textContent: "Official rates" });
  note.append(link);
}

/** Homes for sale in the ZIP code of the property on screen. */
function showListingLinks(address) {
  const zip = floridaZip(address);
  byId("listingLinks").replaceChildren(...listingLinks(zip).map(([name, href]) => {
    const link = document.createElement("a");
    Object.assign(link, { className: "btn secondary", href, target: "_blank", rel: "noopener", textContent: name });
    return link;
  }));
  byId("listingZip").textContent = zip || "";
  byId("nearbyListings").classList.toggle("hidden", !zip);
}

const INPUT_IDS = {
  price: "price", monthlyRent: "rent", insurance: "insurance", tax: "tax", maintenance: "maintenance", vacancyPct: "vacancy",
  hoaMonthly: "hoa", managementFeePct: "management", downPaymentPct: "downPayment", interestRatePct: "interestRate",
  loanTermYears: "loanTerm", closingCostsPct: "closingCosts"
};

/** Brings back the figures entered for a property saved earlier. */
function restoreSavedInputs() {
  const saved = readSavedAnalyses(localStorage).find((item) => item.id === propertyKey(analyzedAddress, propertyRecord?.unit));
  if (!saved) return;
  for (const [name, id] of Object.entries(INPUT_IDS)) {
    if (saved.inputs[name] === undefined || saved.examples?.includes(id) || saved.estimated?.includes(id)) continue;
    byId(id).value = saved.inputs[name];
    editedByUser.add(id);
    exampleInputs.delete(id);
  }
  refreshTaxEstimate();
  setText(byId("financialSources"), "Your saved figures for this property are back.");
  refreshFinancials();
}

function setSaveState(enabled, message = "", link = false) {
  for (const id of ["saveProperty", "savePropertyFinances"]) byId(id).disabled = !enabled;
  for (const id of ["savePropertyStatus", "savePropertyFinancesStatus"]) {
    byId(id).textContent = message;
    if (!link) continue;
    const open = document.createElement("a");
    open.href = "../#compare";
    open.textContent = "See it in Compare and add my remarks";
    open.className = "saved-link";
    byId(id).append(" ", open);
  }
}

function saveForComparison() {
  try {
    saveAnalysis(localStorage, buildSavedAnalysis({
      address: analyzedAddress, record: propertyRecord, evidence: climateEvidenceRecords,
      scenario: calculateOperatingScenario(currentFinancialInputs()), inputs: currentFinancialInputs(), examples: [...exampleInputs], estimated: taxEstimated ? ["tax"] : [],
      facts: { ...currentProfile(), priceSource: editedByUser.has("price") ? "entered" : priceSource, rentSource: editedByUser.has("rent") ? "entered" : "area" },
      pending: pendingSources
    }));
    savedLookup = lookupNumber;
    figuresChanged = false;
    setSaveState(true, pendingSources ? "Saved. Some data is still loading: stay on this page a moment." : "Saved in this browser.", !pendingSources);
  } catch {
    setSaveState(true, "Browser storage is unavailable. Check your browser settings.");
  }
}

function setClientPage(enabled) {
  for (const id of ["clientPage", "clientPageReport"]) byId(id).disabled = !enabled;
}

/** Property details on screen, corrections included; empty without an official record. */
function currentProfile() {
  if (propertyRecord?.status !== "found") return {};
  const value = (id) => byId(id).value.trim();
  return { type: value("profileType"), beds: value("profileBeds"), baths: value("profileBaths"), area: value("profileArea"), year: value("profileYear"), lot: value("profileLot") };
}

/** Opens the printable page in its own tab, from the figures on screen. */
function openClientPage() {
  const inputs = currentFinancialInputs();
  try {
    localStorage.setItem(clientPage.CLIENT_PAGE_KEY, JSON.stringify(clientPage.buildClientSnapshot({
      address: analyzedAddress, record: propertyRecord?.status === "found" ? propertyRecord : null, ...confirmedPlace,
      profile: currentProfile(), score: /^\d+$/.test(byId("overallScore").textContent) ? Number(byId("overallScore").textContent) : null,
      evidence: climateEvidenceRecords, inputs, scenario: calculateOperatingScenario(inputs),
      examples: [...exampleInputs], estimated: taxEstimated ? ["tax"] : [], edited: [...editedByUser], priceSource
    })));
    window.open("./client.html", "_blank");
  } catch {
    byId("savePropertyStatus").textContent = "Browser storage is unavailable. Check your browser settings.";
  }
}

// Starts the calculator from real figures; insurance and upkeep have no public source.
function prefillFinancials() {
  const sale = propertyRecord?.lastSale;
  const recentSale = sale?.date && !sale.severalUnits && !sale.unusual && new Date().getFullYear() - Number(sale.date.slice(0, 4)) <= 5 ? sale.price : null;
  // A whole building or a street parcel says nothing about the price of one unit.
  const wrongScope = requestedUnit && !propertyRecord?.unit;
  const [value, valueNote, source] = propertyRecord?.marketValue && !wrongScope
    ? [propertyRecord.marketValue, "Price: official market value of this property.", "market"]
    : propertyRecord?.unit && recentSale ? [recentSale, "Price: last recorded sale of this unit.", "sale"]
      : propertyRecord?.unit && propertyRecord.assessedValue
        ? [propertyRecord.assessedValue, "Price: assessed tax value, which can be well below the market price.", "assessed"] : [null, null];
  const rent = neighborhoodSnapshot?.metrics?.medianGrossRent?.value;
  const notes = [];
  if (!editedByUser.has("price")) {
    priceSource = source || null;
    byId("price").value = value ? Math.round(value) : EXAMPLE_PRICE;
    exampleInputs[value ? "delete" : "add"]("price");
    notes.push(value ? valueNote : "Price: example value, no official value found.", " ");
  }
  if (!editedByUser.has("rent")) {
    byId("rent").value = rent ? Math.round(rent) : EXAMPLE_RENT;
    exampleInputs[rent ? "delete" : "add"]("rent");
    notes.push(rent ? "Rent: median rent of the Census tract, not of this property." : "Rent: example value, no local figure found.", " ");
  }
  refreshTaxEstimate();
  notes.push(taxEstimated ? "Enter your own insurance and maintenance figures: no public source gives them."
    : "Enter your own insurance, tax and maintenance figures.");
  if (propertyRecord?.type === "Condo") notes.push(" ", "Condo: also enter the monthly HOA fee.");
  setText(byId("financialSources"), notes);
  refreshFinancials();
}

function showMap(coordinates) {
  if (!window.L) {
    showLocationError("The map library did not load. Check the network connection and reload the page.");
    return;
  }
  byId("locationPanel").classList.remove("hidden");
  byId("locationState").textContent = "Confirm pin";
  selectedCoordinates = { ...coordinates };

  if (!map) initializeMap();
  map.setView([coordinates.latitude, coordinates.longitude], 18);

  if (!marker) {
    marker = window.L.marker([coordinates.latitude, coordinates.longitude], {
      draggable: true, title: "Confirmed property location"
    }).addTo(map);
    marker.on("dragend", () => {
      const point = marker.getLatLng();
      selectedCoordinates = { latitude: point.lat, longitude: point.lng };
      updateCoordinateReadout();
    });
  } else {
    marker.setLatLng([coordinates.latitude, coordinates.longitude]);
  }
  window.setTimeout(() => map.invalidateSize(), 100);
  byId("confirmLocation").disabled = false;
  updateCoordinateReadout();
}

function moveMarker(latitude, longitude) {
  selectedCoordinates = { latitude, longitude };
  if (marker) marker.setLatLng([latitude, longitude]);
  updateCoordinateReadout();
}

async function createPropertyDraft() {
  let address = byId("address").value.trim();
  if (/^https?:\/\//i.test(address)) {
    const found = addressFromListingUrl(address);
    if (!found) {
      byId("addressStatus").textContent = "This listing link does not contain a street address. Type the address instead.";
      return;
    }
    address = found;
    byId("address").value = found;
  }
  if (!address) {
    byId("addressStatus").textContent = "Enter an address to start.";
    byId("address").focus();
    return;
  }
  const proxyUrl = byId("censusProxyUrl").value.trim();
  byId("propertyTitle").textContent = address;
  byId("propertyState").textContent = "Geocoding…";
  byId("addressStatus").textContent = "Looking up the address…";
  byId("analyze").disabled = true;
  setStage("loading");
  byId("quickTitle").textContent = address;
  byId("confirmLocation").disabled = true;
  byId("evidencePanel").classList.add("hidden");
  clearParcel();
  // Until this address is placed, nothing can be confirmed with the previous one's position.
  const lookup = lookupNumber;
  preparedLocation = null;
  selectedCoordinates = null;
  showListingLinks("");
  setClientPage(false);
  setSaveState(false);
  if (analyzedAddress && propertyKey(analyzedAddress) !== propertyKey(address)) resetPropertyCosts();
  analyzedAddress = address;
  editedByUser.clear();
  neighborhoodSnapshot = null;
  climateEvidenceRecords = [];
  renderClimateDashboard([]);
  refreshSummary();
  renderNeighborhood({ status: "unavailable", reason: "Confirm the property pin to load Census neighborhood estimates." });
  renderSchools(null);
  renderOverall();

  try {
    const parts = splitUnit(address);
    requestedUnit = parts.unit;
    const located = knownPin?.address === address ? pinnedLocation(knownPin) : await preparePropertyLocation({
      address: parts.address, censusProxyUrl: proxyUrl, censusLookup: lookUpCensus,
      refineLocation: async (geocode) => await refineBrowardLocation(geocode, fetchQuickly) || await refinePalmBeachLocation(geocode, fetchQuickly) || refineMiamiDadeLocation(geocode, fetchQuickly),
      parcelLookup: (geocode) => findParcelPin(geocode, fetchWithRetry)
    });
    if (lookup !== lookupNumber) return;
    preparedLocation = located;
    if (preparedLocation.geocode.status !== "matched") {
      setStage("");
      byId("propertyState").textContent = "Not geocoded";
      showLocationError(
        preparedLocation.geocode.limitations?.[0] ||
        "Address not found. Enter the full street address, city, state and ZIP code, then try again."
      );
      return;
    }
    const { latitude, longitude } = preparedLocation.geocode.coordinates;
    if (latitude < 24.3 || latitude > 31.1 || longitude < -87.7 || longitude > -79.8) {
      setStage("");
      byId("propertyState").textContent = "Not assessed";
      showLocationError("CoastalScore only covers Florida for now. Enter a Florida address.");
      return;
    }
    byId("propertyState").textContent = "Address matched";
    showListingLinks(floridaZip(preparedLocation.geocode.matchedAddress) ? preparedLocation.geocode.matchedAddress : address);
    const onProperty = ["county_property_point", "state_parcel_point"].includes(preparedLocation.geocode.matchType);
    byId("addressStatus").textContent = onProperty
      ? `Property found: ${preparedLocation.geocode.matchedAddress}`
      : `Approximate position: ${preparedLocation.geocode.matchedAddress || address}`;
    byId("parcelStatus").textContent = onProperty
      ? "Check that the pin is on the property, then confirm."
      : "Move the pin onto the building before confirming: the flood zone on the street can differ.";
    // The official record names the lot: the answer can come at once. On the street, the flood zone
    // may differ from the building's, so the visitor places the pin first.
    if (!onProperty) setStage("placing");
    showMap(preparedLocation.geocode.coordinates);
    if (onProperty && selectedCoordinates) {
      byId("analyze").disabled = false; // the next step has its own lookup number
      confirmPropertyLocation();
    }
    else {
      setStage("placing");
      byId("locationPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch (error) {
    if (lookup !== lookupNumber) return;
    setStage("");
    byId("propertyState").textContent = "Not assessed";
    showLocationError(error?.message || "Address geocoding failed.");
  } finally {
    if (lookup === lookupNumber || !preparedLocation) byId("analyze").disabled = false;
  }
}


function renderNeighborhood(snapshot) {
  const host = byId("neighborhoodList");
  const status = byId("neighborhoodState");
  if (!host || !status) return;
  host.replaceChildren();
  status.textContent = snapshot?.status === "estimated" ? "ACS estimate · 2020–2024" : "Not available";
  if (snapshot?.status !== "estimated" || !snapshot.metrics) {
    const message = document.createElement("p");
    message.className = "sub";
    message.textContent = snapshot?.reason || "Confirm a property location to request neighborhood statistics.";
    host.append(message);
    return;
  }
  const number = (value, style = "decimal") => value === null
    ? "Not available"
    : new Intl.NumberFormat("en-US", { style, ...(style === "currency" ? { currency: "USD", maximumFractionDigits: 0 } : { maximumFractionDigits: 1 }) }).format(value);
  const rows = [
    ["Census tract", null, snapshot.geographyName, "decimal"],
    ["Population", "population", null, "decimal"],
    ["Median age", "medianAge", " years", "decimal"],
    ["Median household income", "medianHouseholdIncome", null, "currency"],
    ["Median owner-occupied home value", "medianHomeValue", null, "currency"],
    ["Median gross rent", "medianGrossRent", " / month", "currency"],
    ["Owner-occupied households", "ownerOccupiedPct", "%", "decimal"],
    ["Renter-occupied households", "renterOccupiedPct", "%", "decimal"]
  ];
  for (const [label, key, suffix, style] of rows) {
    const item = document.createElement("article");
    item.className = "evidence-item";
    const strong = document.createElement("strong");
    strong.textContent = label;
    const detail = document.createElement("small");
    if (!key) detail.textContent = suffix;
    else {
      const metric = snapshot.metrics[key];
      const value = number(metric.value, style);
      const margin = metric.marginOfError === null ? "" : " · Margin of error: ±" + number(metric.marginOfError, style);
      detail.textContent = value + (metric.value === null ? "" : (suffix || "")) + margin;
    }
    item.append(strong, detail);
    host.append(item);
  }
  const source = document.createElement("a");
  source.href = snapshot.sourceUrl;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  source.textContent = snapshot.source + " · " + snapshot.dataPeriod;
  host.append(source);
  const note = document.createElement("p");
  note.className = "sub";
  note.textContent = snapshot.limitations.join(" ");
  host.append(note);
}


function renderSchools(result) {
  const list = byId("schoolList");
  list.replaceChildren();
  byId("schoolsState").textContent = !result ? "Confirm a property pin to list the public schools within 2 miles."
    : result.status !== "found" ? "The school list could not be loaded. Confirm the location again."
    : result.schools.length ? "Public schools within 2 miles, closest first." : "No public school found within 2 miles.";
  for (const school of result?.schools || []) {
    const item = document.createElement("article");
    item.className = "evidence-item";
    const name = document.createElement("strong");
    name.textContent = school.name;
    const detail = document.createElement("small");
    detail.textContent = school.miles.toFixed(1) + " mi · " + school.address;
    item.append(name, detail);
    list.append(item);
  }
}

function renderClimateDashboard(records = []) {
  byId("climateStart").classList.toggle("hidden", records.length > 0);
  const dashboard = buildClimateDashboard(records);
  const items = [
    ["flood", "Flood"], ["alerts", "Alerts"], ["wind", "Wind"],
    ["heat", "Heat"], ["coastal", "Coastal"]
  ];
  for (const [key, prefix] of items) {
    const item = dashboard[key];
    const state = byId("climate" + prefix + "State");
    const detail = byId("climate" + prefix + "Detail");
    if (state) state.textContent = item.status === "verified" ? "Verified source" :
      item.status === "estimated" ? "Estimated source" :
      item.status === "unavailable" ? "Unavailable" : "Not assessed";
    if (detail) setText(detail, item.detail);
  }
  const notice = byId("climateScoreNotice");
  if (notice) notice.textContent = dashboard.explanation;
  const loss = dashboard.annualLossPer100k;
  byId("climateRiskScore").textContent = loss !== null ? money(loss) : records.length ? "—" : "Pending";
  byId("climateRiskLabel").textContent = loss !== null ? "per year, per $100,000 of building"
    : records.length ? "Unavailable" : "Confirm a property to load FEMA data";
  const alertsHost = byId("climateAlertList");
  if (alertsHost) {
    alertsHost.replaceChildren();
    for (const alert of dashboard.alerts.items) {
      const card = document.createElement("article");
      card.className = "evidence-item";
      const title = document.createElement("strong");
      title.textContent = alert.event || "NWS alert";
      const severity = document.createElement("div");
      severity.textContent = "Severity: " + (alert.severity || "Not specified") +
        " · Certainty: " + (alert.certainty || "Not specified") +
        " · Urgency: " + (alert.urgency || "Not specified");
      const headline = document.createElement("small");
      headline.textContent = alert.headline || alert.description || "Open the official NWS alert feed for full details.";
      card.append(title, severity, headline);
      if (alert.effective || alert.expires) {
        const dates = document.createElement("small");
        // Local time at the property, as NWS writes it.
        const local = (value) => value ? String(value).slice(0, 16).replace("T", " ") : "not supplied";
        dates.textContent = "Effective: " + local(alert.effective) + " · Expires: " + local(alert.expires);
        card.append(dates);
      }
      if (alert.id) {
        const link = document.createElement("a");
        link.href = "https://api.weather.gov/alerts/" + encodeURIComponent(alert.id.split("/").pop());
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Open official NWS alert";
        card.append(link);
      }
      alertsHost.append(card);
    }
  }
  return dashboard;
}

function renderEvidence(records) {
  const list = byId("evidenceList");
  list.replaceChildren();
  renderClimateDashboard(records);
  for (const record of records) {
    const item = document.createElement("article");
    item.className = "evidence-item";
    const title = document.createElement("strong");
    title.textContent = record.metric === "fema_nfhl_point_lookup"
      ? "FEMA flood-zone point lookup"
      : record.metric === "nws_active_hazard_alerts"
        ? "NWS active hazard alerts"
        : record.metric === "fema_national_risk_index" ? "FEMA National Risk Index"
        : record.metric === "coastal_elevation_sea_level" ? "Elevation and sea-level rise" : record.metric;
    const status = document.createElement("div");
    status.textContent = `Status: ${record.status}`;
    const detail = document.createElement("small");
    if (record.metric === "fema_nfhl_point_lookup" && record.value) {
      detail.textContent = record.value.floodZone
        ? "Mapped flood zone: " + record.value.floodZone + (record.value.sfha ? " · SFHA flag: " + record.value.sfha : "")
        : "No mapped feature intersected this point. This is not proof of no flood risk.";
    } else if (record.metric === "nws_active_hazard_alerts" && record.value) {
      detail.textContent = record.value.count + " active alert(s) in forecast zone " + record.value.zoneId + ".";
    } else {
      if (record.metric === "coastal_elevation_sea_level" && record.value) setText(detail, buildClimateDashboard([record]).coastal.detail);
      else detail.textContent = (record.limitations || []).join(" ");
    }
    item.append(title, status, detail);
    if (record.sourceUrl) {
      const link = document.createElement("a");
      link.href = record.sourceUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open source";
      item.append(document.createElement("br"), link);
    }
    if (record.observedAt) {
      const date = document.createElement("small");
      date.textContent = `Observed: ${record.observedAt}`;
      item.append(document.createElement("br"), date);
    }
    list.append(item);
  }
}

const usableCount = (records) => records.filter((item) => ["verified", "estimated"].includes(item.status)).length;

// Keeps the summary cards and the printable report in step with the latest lookup.
function refreshSummary() {
  const total = climateEvidenceRecords.length;
  const usable = climateEvidenceRecords.filter((item) => ["verified", "estimated"].includes(item.status)).length;
  byId("climateState").textContent = !total ? "Not assessed"
    : usable === total ? "Evidence retrieved" : usable ? "Partial evidence" : "No source answered";
  byId("climateNote").textContent = usable ? "Official sources" : "No verified hazard result";
  byId("sourceCoverage").textContent = total ? `${usable} / ${total}` : "Not yet evaluated";
  byId("geoPrecision").textContent = !total ? "Address not geocoded" : "Confirmed map pin";
  byId("dataFreshness").textContent = usable ? new Date().toLocaleString() : "Not available";
  renderReport();
}

function showEvidence(evidence) {
  climateEvidenceRecords = evidence;
  renderOverall();
  renderEvidence(evidence);
  refreshSummary();
  const coverage = usableCount(evidence) + " / " + evidence.length;
  byId("evidenceState").textContent = coverage;
  byId("dataConfidence").textContent = coverage;
  byId("dataConfidenceDetail").textContent = "Usable source results for this screening; not a statistical confidence percentage.";
}

async function confirmPropertyLocation() {
  if (!preparedLocation || !selectedCoordinates) return;
  byId("confirmLocation").disabled = true;
  setStage("loading");
  byId("quickTitle").textContent = analyzedAddress;
  byId("locationState").textContent = "Checking sources…";
  setClientPage(false);
  setSaveState(false);
  byId("addressStatus").textContent =
    "Location confirmed. Loading official data…";
  const confirmedLocation = {
    ...preparedLocation,
    geocode: {
      ...preparedLocation.geocode,
      coordinates: { ...selectedCoordinates },
      matchType: "user_confirmed_map_pin"
    }
  };
  clearParcel();
  neighborhoodSnapshot = null; // the rent of the previous pin
  const lookup = lookupNumber;
  const coordinates = { ...selectedCoordinates };
  try {
    const coastalLookup = loadCoastalEvidence(coordinates, { fetchImpl: fetchWithRetry });
    renderSchools(null);
    loadNearbySchools(coordinates, fetchWithRetry).then((found) => { if (lookup === lookupNumber) renderSchools(found); });
    const early = [];
    let showEarly = true, femaArrived;
    const femaLookup = new Promise((resolve) => { femaArrived = resolve; });
    const preview = (record) => {
      if (!showEarly || lookup !== lookupNumber) return;
      early.push(record);
      renderPreview(early);
      if (early.length === 1) byId("quick").scrollIntoView({ block: "start" });
    };
    coastalLookup.then(preview, () => {});
    const hazardLookup = loadHazardIndex(coordinates, fetchWithRetry);
    hazardLookup.then(preview);
    // Alerts and area statistics are not part of the score: nobody waits for them.
    const assessment = assessConfirmedPropertyLocation({
      preparedLocation: confirmedLocation,
      confirmed: true,
      femaWorkerUrl: byId("femaWorkerUrl").value.trim(),
      nwsWorkerUrl: byId("nwsWorkerUrl").value.trim(),
      onEvidence: (record) => {
        if (record.metric !== "fema_nfhl_point_lookup") return;
        femaArrived(record);
        preview(record);
      },
      fetchImpl: fetchWithRetry
    });
    const neighborhoodLookup = loadNeighborhoodSnapshot({
      coordinates,
      censusWorkerUrl: byId("censusProxyUrl").value.trim(),
      censusLookup: fetchCensusJsonp,
      fetchImpl: fetchWithRetry
    });
    const [fema, record, hazardIndex] = await Promise.all([
      Promise.race([femaLookup, assessment.then(() => femaLookup)]), // a refused lookup must not wait forever
      loadPropertyRecord(coordinates, fetchWithRetry), hazardLookup]);
    const flood = await addParcelZones(fema, record.outline,
      (point) => lookupFemaPoint({
        workerUrl: byId("femaWorkerUrl").value.trim(), ...point,
        fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
      }));
    const wanted = record.status === "units" && requestedUnit ? findUnit(record.units, requestedUnit, byId("address").value) : null;
    if (wanted) await addPalmBeachRooms(wanted.record, fetchWithRetry);
    if (lookup !== lookupNumber) return;
    byId("evidencePanel").classList.remove("hidden");
    showEarly = false;
    const evidence = [flood, hazardIndex];
    // What already arrived is shown at once, so that the score does not lose the sea level for a moment.
    const seaKnown = early.find((item) => item.metric === "coastal_elevation_sea_level");
    confirmedPlace = { coordinates, outline: record.outline || null };
    showPropertyRecord(record);
    coastalPending = !seaKnown;
    pendingSources = 3;
    prefillFinancials();
    restoreSavedInputs();
    showEvidence(seaKnown ? [...evidence, seaKnown] : evidence);
    const floodScreen = assessFloodScreening(flood?.status === "estimated" ? { ...flood, status: "verified" } : flood);
    byId("floodScreenScore").textContent = floodScreen.score === null ? "—" : String(floodScreen.score);
    byId("floodScreenLabel").textContent = floodScreen.label;
    setText(byId("floodScreenDetail"), flood?.status === "estimated" && floodScreen.score !== null
      ? [floodScreen.explanation, " ", "Flood zone read from a copy of the FEMA map: check the official map."] : floodScreen.explanation);
    byId("floodFigure").dataset.level = floodScreen.score >= 70 ? "high" : "";
    setStage("located");
    if (!early.length) byId("quick").scrollIntoView({ block: "start" });
    byId("locationState").textContent = "Location confirmed";
    byId("addressStatus").textContent =
      "Location confirmed. Results are below, each with its source.";
    setSaveState(true);
    // NOAA is the slowest source: show everything else first.
    if (!seaKnown) byId("climateCoastalState").textContent = "Loading…";
    byId("climateAlertsState").textContent = "Loading…";
    const coastal = await coastalLookup;
    if (lookup !== lookupNumber) return;
    coastalPending = false;
    if (!seaKnown) {
      showEvidence([...evidence, coastal]);
      byId("climateAlertsState").textContent = "Loading…";
    }
    const [result, neighborhood] = await Promise.all([assessment, neighborhoodLookup]);
    if (lookup !== lookupNumber) return;
    pendingSources = 0;
    neighborhoodSnapshot = neighborhood;
    renderNeighborhood(neighborhood);
    prefillFinancials(); // brings the local rent; figures typed meanwhile are kept
    showEvidence([flood, ...result.climateEvidence.filter((item) => item.metric !== flood.metric), hazardIndex, coastal]);
    setClientPage(true); // only once every source has answered
    // Completes a record saved early, unless the user has changed the figures since.
    if (savedLookup === lookup && !figuresChanged) saveForComparison();
  } catch (error) {
    if (lookup !== lookupNumber) return;
    setStage("placing");
    byId("locationState").textContent = "Lookup incomplete";
    byId("addressStatus").textContent = error?.message || "Hazard lookup could not be completed.";
  } finally {
    // A late reply must not unlock the button while another address is being placed.
    if (lookup === lookupNumber) byId("confirmLocation").disabled = false;
  }
}

function cancelLocation() {
  preparedLocation = null;
  selectedCoordinates = null;
  clearParcel();
  setStage("");
  setSaveState(false);
  byId("confirmLocation").disabled = true;
  byId("locationState").textContent = "Miami map · awaiting address";
  byId("addressStatus").textContent = "Location confirmation cancelled. No hazard lookup was run.";
}


const SAVED_SCENARIOS_KEY = "coastalscore-v2-saved-scenarios";

function readSavedScenarios() {
  try {
    const value = JSON.parse(localStorage.getItem(SAVED_SCENARIOS_KEY) || "[]");
    return Array.isArray(value) ? value.filter(item =>
      item && typeof item.id === "string" &&
      typeof item.title === "string" &&
      Number.isFinite(item.noi) &&
      Number.isFinite(item.yieldPct) &&
      Number.isFinite(item.stressNoi) &&
      Number.isFinite(item.stressYieldPct)
    ) : [];
  } catch {
    return [];
  }
}

function renderSavedScenarios() {
  const list = byId("savedScenarios");
  list.replaceChildren();
  const scenarios = readSavedScenarios();
  byId("savedCount").textContent = String(scenarios.length);
  if (!scenarios.length) {
    const empty = document.createElement("p");
    empty.className = "sub";
    empty.textContent = "No saved scenarios yet.";
    list.append(empty);
    return;
  }
  for (const item of scenarios) {
    const card = document.createElement("article");
    card.className = "evidence-item";
    const heading = document.createElement("strong");
    heading.textContent = item.title;
    const details = document.createElement("small");
    details.textContent = `NOI: ${money(item.noi)} · Cash flow after debt: ${money(item.cashFlow ?? item.noi)} · Cash-on-cash: ${item.cashOnCashPct == null ? "n/a" : item.cashOnCashPct.toFixed(2) + "%"} · Downside NOI: ${money(item.stressNoi)}`;
    const date = document.createElement("small");
    date.textContent = `Saved: ${new Date(item.savedAt).toLocaleString()}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn secondary";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      const remaining = readSavedScenarios().filter(saved => saved.id !== item.id);
      try {
        localStorage.setItem(SAVED_SCENARIOS_KEY, JSON.stringify(remaining));
        renderSavedScenarios();
      } catch {
        byId("saveStatus").textContent = "Could not update browser storage.";
      }
    });
    card.append(heading, details, document.createElement("br"), date, document.createElement("br"), remove);
    list.append(card);
  }
}

function saveFinancialScenario() {
  const scenario = calculateOperatingScenario(currentFinancialInputs());
  if (!scenario.ok) {
    byId("saveStatus").textContent = "Check the financial assumptions before saving.";
    return;
  }
  const scenarios = readSavedScenarios();
  scenarios.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: byId("address").value.trim() || "Untitled property",
    noi: scenario.netOperatingIncome,
    yieldPct: scenario.noiYieldPct,
    stressNoi: scenario.stress.netOperatingIncome,
    stressYieldPct: scenario.stress.noiYieldPct,
    cashFlow: scenario.cashFlowAfterDebtService,
    cashOnCashPct: scenario.cashOnCashPct,
    annualDebtService: scenario.annualDebtService,
    monthlyMortgagePayment: scenario.monthlyMortgagePayment,
    cashInvested: scenario.cashInvested,
    savedAt: new Date().toISOString()
  });
  try {
    localStorage.setItem(SAVED_SCENARIOS_KEY, JSON.stringify(scenarios.slice(0, 10)));
    byId("saveStatus").textContent = "Scenario saved on this device.";
    renderSavedScenarios();
    renderComparison();
    renderReport();
  } catch {
    byId("saveStatus").textContent = "Browser storage is unavailable. Check your browser settings.";
  }
}


const PROFILE_KEY = "coastalscore-v2-property-profile";
function loadProfile(){
  try{
    const p=JSON.parse(localStorage.getItem(PROFILE_KEY)||"{}");
    for(const id of ["profileType","profileBeds","profileBaths","profileArea","profileYear","profileLot"])
      if(p[id]!==undefined) byId(id).value=p[id];
    byId("profileStatus").textContent=Object.keys(p).length?"Loaded from this browser":"Not saved";
  }catch{}
}
function saveProfile(){
  const p={};for(const id of ["profileType","profileBeds","profileBaths","profileArea","profileYear","profileLot"])p[id]=byId(id).value;
  try{localStorage.setItem(PROFILE_KEY,JSON.stringify(p));byId("profileStatus").textContent="Saved on this device";}
  catch{byId("profileStatus").textContent="Browser storage unavailable";}
  renderReport();
}
const RENOVATION_FIELDS = ["renoCurrentRent", "renoRent", "renoBudget", "renoContingency"];
const EXAMPLE_RENT_INCREASE = 300; // a month, until the user enters the rent expected after the works
const renovationInputs = () => ({
  budget: byId("renoBudget").value, contingencyPct: byId("renoContingency").value, currentRent: byId("renoCurrentRent").value, rentAfter: byId("renoRent").value
});
const PAYBACK_MISSING = {
  missing_rent: "Enter the current rent", missing_budget: "Enter the renovation budget", no_increase: "The rent does not go up: it does not repay the works"
};

/** Starts from the rent of the calculator above; anything the user typed is kept. */
function calculateRenovation() {
  if (!editedByUser.has("renoCurrentRent")) byId("renoCurrentRent").value = byId("rent").value;
  if (!editedByUser.has("renoRent")) byId("renoRent").value = Number(byId("renoCurrentRent").value) ? Number(byId("renoCurrentRent").value) + EXAMPLE_RENT_INCREASE : "";
  const result = renovationPayback(renovationInputs());
  byId("renoTotal").textContent = money(result.total);
  byId("renoExtraRent").textContent = result.extraPerYear > 0 && result.reason !== "missing_rent" ? money(result.extraPerYear) : "—";
  byId("renoPayback").textContent = result.reason ? PAYBACK_MISSING[result.reason] : result.years.toFixed(1) + " years";
  byId("renoExample").classList.toggle("hidden", editedByUser.has("renoBudget") && editedByUser.has("renoRent"));
}
function renderComparison(){
 const host=byId("comparisonPanel");host.replaceChildren();
 const items=readSavedScenarios();
 if(!items.length){host.textContent="Save at least one financial scenario to compare results.";return;}
 const table=document.createElement("table");table.style.width="100%";table.style.borderCollapse="collapse";
 const head=document.createElement("tr");
 ["Property / scenario","NOI","Annual cash flow","Cash-on-cash","Downside NOI"].forEach(t=>{const th=document.createElement("th");th.textContent=t;th.style.textAlign="left";th.style.padding="9px";head.append(th);});table.append(head);
 for(const x of items){const tr=document.createElement("tr");[x.title,money(x.noi),money(x.cashFlow??x.noi),x.cashOnCashPct==null?"n/a":x.cashOnCashPct.toFixed(2)+"%",money(x.stressNoi)].forEach(v=>{const td=document.createElement("td");td.textContent=v;td.style.padding="9px";td.style.borderTop="1px solid #d9e2e8";tr.append(td);});table.append(tr);}
 host.append(table);
}
function renderReport(){
 const host=byId("reportSummary");if(!host)return;host.replaceChildren();
 const address=byId("address").value.trim()||"Address not entered";
 const p={};for(const id of ["profileType","profileBeds","profileBaths","profileArea","profileYear","profileLot"])p[id]=byId(id).value;
 const sc=calculateOperatingScenario(currentFinancialInputs());
 const climate=buildClimateDashboard(climateEvidenceRecords);
 const rows=[
  ["Property",address],...publicRecordRows(propertyRecord),["Property type",p.profileType||"Not supplied"],["Bedrooms / bathrooms",(p.profileBeds||"—")+" / "+(p.profileBaths||"—")],
  ["Living area",p.profileArea?p.profileArea+" sq ft":"Not supplied"],["Year built",p.profileYear||"Not supplied"],
  ["CoastalScore",byId("overallScore").textContent==="—"?"Not assessed":[byId("overallScore").textContent+" / 100 · ",byId("overallLabel").textContent]],
  ["FEMA flood evidence",climate.flood.detail],
  ["Current NWS alerts",climate.alerts.detail],
  ["Expected storm damage (FEMA)",climate.annualLossPer100k===null?"Not assessed":[money(climate.annualLossPer100k)+" ","per year, per $100,000 of building"]],
  ["Hurricane",climate.wind.detail],["Extreme heat",climate.heat.detail],["Sea-level rise & coastal exposure",climate.coastal.detail],
  ["Neighborhood context",neighborhoodSnapshot?.status === "estimated" ? `${neighborhoodSnapshot.geographyName} · ACS ${neighborhoodSnapshot.dataPeriod} · median rent ${neighborhoodSnapshot.metrics.medianGrossRent.value == null ? "not available" : money(neighborhoodSnapshot.metrics.medianGrossRent.value)}` : "Not available — confirm the property location"],
  ...(!investorTools?[]:[["Financial scenario",sc.ok?("NOI "+money(sc.netOperatingIncome)+" · annual cash flow "+money(sc.cashFlowAfterDebtService)+" · NOI yield "+sc.noiYieldPct.toFixed(2)+"%"):"Incomplete assumptions"],
  ["Downside case",sc.ok?("NOI "+money(sc.stress.netOperatingIncome)+" · cash flow "+money(sc.stress.cashFlowAfterDebtService)):"Not assessed"],
  ...(editedByUser.has("renoBudget")?[["Renovation estimate",money(renovationPayback(renovationInputs()).total)]]:[])])
 ];
 for(const [k,v] of rows){const el=document.createElement("div");el.className="evidence-item";const strong=document.createElement("strong");strong.textContent=k;const small=document.createElement("small");setText(small,v);el.append(strong,small);host.append(el);}
 const disclaimer=document.createElement("p");disclaimer.className="sub";disclaimer.textContent="CoastalScore pilot report. User-entered assumptions and incomplete source coverage. Not an appraisal, insurance quote, survey, legal opinion or investment recommendation. Verify all details independently.";host.append(disclaimer);
}
byId("saveProfile").addEventListener("click",saveProfile);
byId("profileYear").addEventListener("change",()=>{renderOverall();renderReport();});
RENOVATION_FIELDS.forEach((id) => byId(id).addEventListener("input", () => {
  editedByUser.add(id);
  calculateRenovation();
  renderReport();
}));
byId("printReport").addEventListener("click",()=>{renderReport();window.print();});
loadProfile();calculateRenovation();renderComparison();renderReport();

initializeDataConnections();
initializeMap();
byId("analyze").addEventListener("click", createPropertyDraft);
byId("address").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !byId("analyze").disabled) createPropertyDraft();
});
byId("confirmLocation").addEventListener("click", confirmPropertyLocation);
// The presentation video of the home page, in the language of the page.
byId("watchVideo").addEventListener("click", () => {
  const video = byId("videoDialog").querySelector("video");
  const lang = document.documentElement.lang === "fr" ? "fr" : "en";
  const file = "../videos/coastalscore-" + lang;
  if (video.getAttribute("src") !== file + ".mp4") {
    video.poster = file + ".webp";
    video.src = file + ".mp4";
    const track = video.querySelector("track");
    track.src = file + ".vtt";
    track.srclang = lang;
    track.label = lang === "fr" ? "Français" : "English";
  }
  byId("videoDialog").showModal();
  video.play().catch(() => { /* the play button stays available */ });
});
byId("closeVideo").addEventListener("click", () => byId("videoDialog").close());
byId("videoDialog").addEventListener("close", () => byId("videoDialog").querySelector("video").pause());
// From the Climate tab: take the visitor to the step that is still missing.
byId("climateStartButton").addEventListener("click", () => {
  byId("tab-property").click();
  if (preparedLocation && selectedCoordinates) byId("locationPanel").scrollIntoView({ block: "start" });
  else {
    byId("propertySearch").scrollIntoView({ block: "center" });
    byId("address").focus();
  }
});
byId("unitSelect").addEventListener("change", chooseUnit);
byId("cancelLocation").addEventListener("click", cancelLocation);
byId("saveScenario").addEventListener("click", saveFinancialScenario);
byId("clientPage").addEventListener("click", openClientPage);
byId("clientPageReport").addEventListener("click", openClientPage);
byId("saveProperty").addEventListener("click", saveForComparison);
byId("savePropertyFinances").addEventListener("click", saveForComparison);
renderSavedScenarios();
renderComparison();
renderReport();
["price", "rent", "insurance", "tax", "maintenance", "vacancy", "hoa", "management", "downPayment", "interestRate", "loanTerm", "closingCosts"].forEach((id) => {
  byId(id).addEventListener("input", () => {
    editedByUser.add(id);
    exampleInputs.delete(id);
    if (id === "price" || id === "tax") refreshTaxEstimate();
    refreshFinancials();
    figuresChanged = true;
    if (savedLookup === lookupNumber && !byId("saveProperty").disabled) setSaveState(true, "Figures changed: save again to update the comparison.");
  });
});

refreshFinancials();
closeLockedTools();

/** Explains, where each closed tool stands, how to open it. */
function closeLockedTools() {
  if (!investorTools) {
    lock(byId("panel-finances"), "Rentabilité et taxe foncière estimée", "Returns and estimated property tax");
    byId("financialRiskScore").closest(".figure").hidden = true;
    byId("comparisonPanel").hidden = true;
    byId("saveProperty").hidden = true;
    document.querySelector('#keyFigures a[href="../#compare"]').hidden = true;
  }
  if (clientPage) return;
  for (const id of ["clientPage", "clientPageReport"]) byId(id).hidden = true;
  byId("savePropertyStatus").after(investorTools
    ? lockNotice("Page client à votre nom", "Client page with your name")
    : lockNotice("Rentabilité, comparaison et remarques", "Returns, comparison and remarks"));
}

byId("toggleDetails").addEventListener("click", () => {
  const open = !document.body.classList.contains("details");
  showDetails(open);
  (open ? document.querySelector(".overview") : byId("quick")).scrollIntoView({ block: "start" });
});
byId("checkPin").addEventListener("click", () => {
  showDetails(true);
  byId("locationPanel").scrollIntoView({ block: "start" });
});

byId("planView").addEventListener("click", () => setMapView(false));
byId("satelliteView").addEventListener("click", () => setMapView(true));

// Other CoastalScore pages open this one with ?address=…
const requestedAddress = new URLSearchParams(location.search).get("address");
const requestedPin = String(new URLSearchParams(location.search).get("pin") || "").match(/^(\d{2}\.\d+),(-\d{2}\.\d+)$/);
if (requestedAddress) {
  byId("address").value = requestedAddress.slice(0, 300);
  // The parcel map already knows the exact spot: no need to look the address up again.
  if (requestedPin) knownPin = { address: byId("address").value.trim(), latitude: Number(requestedPin[1]), longitude: Number(requestedPin[2]) };
  createPropertyDraft();
}
console.info("CoastalScore V2 shell loaded", { evidenceIndicators: initialEvidence.length });
