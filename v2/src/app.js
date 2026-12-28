import { calculateOperatingScenario } from "./domain/financial.js";
import { createEvidenceRecord, EvidenceStatus } from "./domain/quality.js";
import { preparePropertyLocation, assessConfirmedPropertyLocation } from "./domain/property-analysis.js";
import { calculateFinancialRiskScore, assessFloodScreening } from "./domain/scores.js";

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
  const address = byId("address").value.trim();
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

  try {
    preparedLocation = await preparePropertyLocation({ address, censusProxyUrl: proxyUrl });
    if (preparedLocation.geocode.status !== "matched") {
      byId("propertyState").textContent = "Not geocoded";
      showLocationError(
        preparedLocation.geocode.limitations?.[0] ||
        "Address not found. Enter the full street address, city, state and ZIP code, then try again."
      );
      return;
    }
    byId("propertyState").textContent = "Address matched";
    byId("addressStatus").textContent =
      `${preparedLocation.geocode.source} matched: ${preparedLocation.geocode.matchedAddress || address}. Confirm the pin before hazard checks.`;
    showMap(preparedLocation.geocode.coordinates);
  } catch (error) {
    byId("propertyState").textContent = "Not assessed";
    showLocationError(error?.message || "Address geocoding failed.");
  } finally {
    byId("analyze").disabled = false;
  }
}

function renderEvidence(records) {
  const list = byId("evidenceList");
  list.replaceChildren();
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
    detail.textContent = record.value
      ? JSON.stringify(record.value)
      : (record.limitations || []).join(" ");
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
      nwsWorkerUrl: byId("nwsWorkerUrl").value.trim()
    });
    byId("evidencePanel").classList.remove("hidden");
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
  } catch {
    byId("saveStatus").textContent = "Browser storage is unavailable. Check your browser settings.";
  }
}

initializeDataConnections();
initializeMap();
byId("analyze").addEventListener("click", createPropertyDraft);
byId("address").addEventListener("keydown", (event) => {
  if (event.key === "Enter") createPropertyDraft();
});
byId("confirmLocation").addEventListener("click", confirmPropertyLocation);
byId("cancelLocation").addEventListener("click", cancelLocation);
byId("saveScenario").addEventListener("click", saveFinancialScenario);
renderSavedScenarios();
["price", "rent", "insurance", "tax", "maintenance", "vacancy", "hoa", "management", "downPayment", "interestRate", "loanTerm", "closingCosts"].forEach((id) => {
  byId(id).addEventListener("input", refreshFinancials);
});

refreshFinancials();
console.info("CoastalScore V2 shell loaded", { evidenceIndicators: initialEvidence.length });
