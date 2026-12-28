import { addressFromListingUrl } from "./domain/listing-link.js";
import { calculateOperatingScenario } from "./domain/financial.js";
import { createEvidenceRecord, EvidenceStatus } from "./domain/quality.js";
import { preparePropertyLocation, assessConfirmedPropertyLocation } from "./domain/property-analysis.js";
import { calculateFinancialRiskScore, assessFloodScreening } from "./domain/scores.js";
import { loadNeighborhoodSnapshot } from "./domain/neighborhood.js";
import { fetchCensusJsonp } from "./domain/census-jsonp.js";
import { refineMiamiDadeLocation } from "./domain/miami-dade-address.js";
import { buildClimateDashboard } from "./domain/climate-dashboard.js";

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
const DEFAULT_FEMA_WORKER_URL = "https://coastalscore-fema.frereilona.workers.dev/";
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

function refreshFinancials() {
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

function initializeMap() {
  if (!window.L || map) return;
  map = window.L.map("propertyMap", { scrollWheelZoom: true }).setView([25.7617, -80.1918], 11);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  map.on("click", (event) => {
    if (preparedLocation) moveMarker(event.latlng.lat, event.latlng.lng);
  });
}

// Public data services drop connections now and then: retry before giving up.
async function fetchWithRetry(url, options = {}) {
  const attempts = 4;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
      if (response.status < 500 || attempt === attempts) return response;
    } catch (error) {
      if (attempt === attempts || error?.name === "TimeoutError") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
  }
}

let parcelLayer = null;
let parcelRequest = 0;

// Also invalidates any request still in flight, so a late reply cannot redraw an old outline.
function clearParcel() {
  parcelRequest += 1;
  if (parcelLayer) { parcelLayer.remove(); parcelLayer = null; }
  byId("parcelStatus").textContent = "";
}

// Parcel outline from the Miami-Dade Property Appraiser (Miami-Dade County only).
async function showParcel({ latitude, longitude }) {
  clearParcel();
  const request = parcelRequest;
  const url = new URL("https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/1/query");
  url.search = new URLSearchParams({
    geometry: `${longitude},${latitude}`, geometryType: "esriGeometryPoint", inSR: "4326",
    spatialRel: "esriSpatialRelIntersects", outFields: "FOLIO", outSR: "4326", f: "geojson"
  });
  try {
    const response = await fetchWithRetry(url);
    const data = await response.json();
    if (request !== parcelRequest) return;
    if (!response.ok || !Array.isArray(data.features)) throw new Error();
    if (!data.features.length) {
      byId("parcelStatus").textContent = "No parcel found under this pin. Outlines cover Miami-Dade County only; if the property is there, move the pin onto the building and confirm again.";
      return;
    }
    parcelLayer = window.L.geoJSON(data, { interactive: false }).addTo(map);
    const folios = data.features.map((f) => f.properties?.FOLIO).filter(Boolean).join(", ");
    byId("parcelStatus").textContent = `Parcel outline shown. Folio: ${folios || "data unavailable"}`;
  } catch {
    if (request === parcelRequest) byId("parcelStatus").textContent = "Parcel data unavailable.";
  }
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
  byId("locationPanel").classList.add("hidden");
  byId("evidencePanel").classList.add("hidden");
  clearParcel();
  neighborhoodSnapshot = null;
  climateEvidenceRecords = [];
  renderClimateDashboard([]);
  refreshSummary();
  renderNeighborhood({ status: "unavailable", reason: "Confirm the property pin to load Census neighborhood estimates." });

  try {
    preparedLocation = await preparePropertyLocation({
      address, censusProxyUrl: proxyUrl, censusLookup: fetchCensusJsonp,
      refineLocation: (geocode) => refineMiamiDadeLocation(geocode, fetchWithRetry)
    });
    if (preparedLocation.geocode.status !== "matched") {
      byId("propertyState").textContent = "Not geocoded";
      showLocationError(
        preparedLocation.geocode.limitations?.[0] ||
        "Address not found. Enter the full street address, city, state and ZIP code, then try again."
      );
      return;
    }
    byId("propertyState").textContent = "Address matched";
    const onProperty = preparedLocation.geocode.matchType === "county_property_point";
    byId("addressStatus").textContent = onProperty
      ? `Property found: ${preparedLocation.geocode.matchedAddress}`
      : `Approximate position: ${preparedLocation.geocode.matchedAddress || address}`;
    byId("parcelStatus").textContent = onProperty
      ? "Check that the pin is on the property, then confirm."
      : "Move the pin onto the building before confirming: the flood zone on the street can differ.";
    showMap(preparedLocation.geocode.coordinates);
    byId("locationPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    byId("propertyState").textContent = "Not assessed";
    showLocationError(error?.message || "Address geocoding failed.");
  } finally {
    byId("analyze").disabled = false;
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


function renderClimateDashboard(records = []) {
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
      item.status === "unavailable" ? "Unavailable" : key === "coastal" ? "Manual screening" : "Not assessed";
    if (detail) detail.textContent = item.detail;
  }
  const notice = byId("climateScoreNotice");
  if (notice) notice.textContent = dashboard.explanation + " Climate Risk Score: not calculated.";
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
        dates.textContent = "Effective: " + (alert.effective || "not supplied") + " · Expires: " + (alert.expires || "not supplied");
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
        : record.metric;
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
      detail.textContent = (record.limitations || []).join(" ");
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

// Keeps the summary cards and the printable report in step with the latest lookup.
function refreshSummary() {
  const total = climateEvidenceRecords.length;
  const usable = climateEvidenceRecords.filter((item) => item.status === "verified").length;
  byId("climateState").textContent = !total ? "Not assessed"
    : usable === total ? "Evidence retrieved" : usable ? "Partial evidence" : "No source answered";
  byId("climateNote").textContent = usable ? "Flood zone and current alerts only" : "No verified hazard result";
  byId("sourceCoverage").textContent = total ? `${usable} / ${total}` : "Not yet evaluated";
  byId("geoPrecision").textContent = !total ? "Address not geocoded" : "Confirmed map pin";
  byId("dataFreshness").textContent = usable ? new Date().toLocaleString() : "Not available";
  renderReport();
}

async function confirmPropertyLocation() {
  if (!preparedLocation || !selectedCoordinates) return;
  byId("confirmLocation").disabled = true;
  byId("locationState").textContent = "Checking sources…";
  byId("addressStatus").textContent =
    "Location confirmed. Requesting FEMA and NWS evidence…";
  const confirmedLocation = {
    ...preparedLocation,
    geocode: {
      ...preparedLocation.geocode,
      coordinates: { ...selectedCoordinates },
      matchType: "user_confirmed_map_pin"
    }
  };
  try {
    const result = await assessConfirmedPropertyLocation({
      preparedLocation: confirmedLocation,
      confirmed: true,
      femaWorkerUrl: byId("femaWorkerUrl").value.trim(),
      nwsWorkerUrl: byId("nwsWorkerUrl").value.trim(),
      fetchImpl: fetchWithRetry
    });
    byId("evidencePanel").classList.remove("hidden");
    climateEvidenceRecords = result.climateEvidence;
    try {
      neighborhoodSnapshot = await loadNeighborhoodSnapshot({
        coordinates: selectedCoordinates,
        censusWorkerUrl: byId("censusProxyUrl").value.trim(),
        censusLookup: fetchCensusJsonp,
        fetchImpl: fetchWithRetry
      });
    } catch (error) {
      neighborhoodSnapshot = { status: "unavailable", reason: error?.message || "Neighborhood data could not be retrieved." };
    }
    renderNeighborhood(neighborhoodSnapshot);
    refreshSummary();
    byId("evidenceState").textContent = result.status;
    renderEvidence(result.climateEvidence);
    const floodScreen = assessFloodScreening(result.climateEvidence.find(item => item.metric === "fema_nfhl_point_lookup"));
    byId("floodScreenScore").textContent = floodScreen.score === null ? "—" : String(floodScreen.score);
    byId("floodScreenLabel").textContent = floodScreen.label;
    byId("floodScreenDetail").textContent = floodScreen.explanation;
    const usableSources = result.climateEvidence.filter(item => ["verified", "estimated", "user_input"].includes(item.status)).length;
    byId("dataConfidence").textContent = usableSources + " / " + result.climateEvidence.length;
    byId("dataConfidenceDetail").textContent = "Usable source results for this screening; not a statistical confidence percentage.";
    byId("locationState").textContent = "Location confirmed";
    byId("addressStatus").textContent =
      "Location confirmed. Review each source, its date and limitations below; no composite climate score is calculated.";
  } catch (error) {
    byId("locationState").textContent = "Lookup incomplete";
    byId("addressStatus").textContent = error?.message || "Hazard lookup could not be completed.";
  } finally {
    byId("confirmLocation").disabled = false;
  }
}

function cancelLocation() {
  preparedLocation = null;
  selectedCoordinates = null;
  clearParcel();
  byId("locationPanel").classList.add("hidden");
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
function calculateRenovation(){
  const budget=Math.max(0,Number(byId("renoBudget").value)||0);
  const contingency=Math.max(0,Math.min(100,Number(byId("renoContingency").value)||0));
  const rent=Math.max(0,Number(byId("renoRent").value)||0);
  const current=Math.max(0,Number(byId("renoCurrentRent").value)||0);
  const total=budget*(1+contingency/100);
  const uplift=(rent-current)*12;
  byId("renoTotal").textContent=money(total);
  byId("renoAnnualRent").textContent=money(rent*12);
  byId("renoPayback").textContent=uplift>0?((total/uplift).toFixed(1)+" years"):"Not calculable";
  renderReport();
}
function renderComparison(){
 const host=byId("comparisonPanel");host.replaceChildren();
 const items=readSavedScenarios();
 if(!items.length){host.textContent="Save at least one financial scenario to compare results.";return;}
 const table=document.createElement("table");table.style.width="100%";table.style.borderCollapse="collapse";
 const head=document.createElement("tr");
 ["Property / scenario","NOI","Annual cash flow","Cash-on-cash","Downside NOI"].forEach(t=>{const th=document.createElement("th");th.textContent=t;th.style.textAlign="left";th.style.padding="9px";head.append(th);});table.append(head);
 for(const x of items){const tr=document.createElement("tr");[x.title,money(x.noi),money(x.cashFlow??x.noi),x.cashOnCashPct==null?"n/a":x.cashOnCashPct.toFixed(2)+"%",money(x.stressNoi)].forEach(v=>{const td=document.createElement("td");td.textContent=v;td.style.padding="9px";td.style.borderTop="1px solid #dce6ee";tr.append(td);});table.append(tr);}
 host.append(table);
}
function renderReport(){
 const host=byId("reportSummary");if(!host)return;host.replaceChildren();
 const address=byId("address").value.trim()||"Address not entered";
 const p={};for(const id of ["profileType","profileBeds","profileBaths","profileArea","profileYear","profileLot"])p[id]=byId(id).value;
 const sc=calculateOperatingScenario(currentFinancialInputs());
 const rows=[
  ["Property",address],["Property type",p.profileType||"Not supplied"],["Bedrooms / bathrooms",(p.profileBeds||"—")+" / "+(p.profileBaths||"—")],
  ["Living area",p.profileArea?p.profileArea+" sq ft":"Not supplied"],["Year built",p.profileYear||"Not supplied"],
  ["Climate risk",buildClimateDashboard(climateEvidenceRecords).explanation],
  ["FEMA flood evidence",buildClimateDashboard(climateEvidenceRecords).flood.detail],
  ["Current NWS alerts",buildClimateDashboard(climateEvidenceRecords).alerts.detail],
  ["Historical wind / heat / coastal", "Not assessed — validated historical datasets are not yet connected"],
  ["Neighborhood context",neighborhoodSnapshot?.status === "estimated" ? `${neighborhoodSnapshot.geographyName} · ACS ${neighborhoodSnapshot.dataPeriod} · median rent ${neighborhoodSnapshot.metrics.medianGrossRent.value == null ? "not available" : money(neighborhoodSnapshot.metrics.medianGrossRent.value)}` : "Not available — confirm the property location"],
  ["Financial scenario",sc.ok?("NOI "+money(sc.netOperatingIncome)+" · annual cash flow "+money(sc.cashFlowAfterDebtService)+" · NOI yield "+sc.noiYieldPct.toFixed(2)+"%"):"Incomplete assumptions"],
  ["Downside case",sc.ok?("NOI "+money(sc.stress.netOperatingIncome)+" · cash flow "+money(sc.stress.cashFlowAfterDebtService)):"Not assessed"],
  ["Renovation estimate",money((Number(byId("renoBudget").value)||0)*(1+(Number(byId("renoContingency").value)||0)/100))]
 ];
 for(const [k,v] of rows){const el=document.createElement("div");el.className="evidence-item";const strong=document.createElement("strong");strong.textContent=k;const small=document.createElement("small");small.textContent=v;el.append(strong,small);host.append(el);}
 const disclaimer=document.createElement("p");disclaimer.className="sub";disclaimer.textContent="CoastalScore pilot report. User-entered assumptions and incomplete source coverage. Not an appraisal, insurance quote, survey, legal opinion or investment recommendation. Verify all details independently.";host.append(disclaimer);
}
byId("saveProfile").addEventListener("click",saveProfile);
byId("calculateReno").addEventListener("click",calculateRenovation);
["renoBudget","renoRent","renoMonths","renoContingency","renoCurrentRent"].forEach(id=>byId(id).addEventListener("input",calculateRenovation));
byId("printReport").addEventListener("click",()=>{renderReport();window.print();});
loadProfile();calculateRenovation();renderComparison();renderReport();

initializeDataConnections();
initializeMap();
byId("analyze").addEventListener("click", createPropertyDraft);
byId("address").addEventListener("keydown", (event) => {
  if (event.key === "Enter") createPropertyDraft();
});
byId("confirmLocation").addEventListener("click", async () => {
  await confirmPropertyLocation();
  if (selectedCoordinates && map) await showParcel(selectedCoordinates);
});
byId("cancelLocation").addEventListener("click", cancelLocation);
byId("saveScenario").addEventListener("click", saveFinancialScenario);
renderSavedScenarios();
renderComparison();
renderReport();
["price", "rent", "insurance", "tax", "maintenance", "vacancy", "hoa", "management", "downPayment", "interestRate", "loanTerm", "closingCosts"].forEach((id) => {
  byId(id).addEventListener("input", refreshFinancials);
});

refreshFinancials();

// Other CoastalScore pages open this one with ?address=…
const requestedAddress = new URLSearchParams(location.search).get("address");
if (requestedAddress) {
  byId("address").value = requestedAddress.slice(0, 300);
  createPropertyDraft();
}
console.info("CoastalScore V2 shell loaded", { evidenceIndicators: initialEvidence.length });
