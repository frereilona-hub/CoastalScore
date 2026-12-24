import { calculateFinancials } from "./domain/financial.js";
import { createComparisonSnapshot, MAX_COMPARISON_PROPERTIES } from "./domain/comparison.js";
import { createEvidenceRecord, EvidenceStatus } from "./domain/quality.js";
import { preparePropertyLocation, assessConfirmedPropertyLocation } from "./domain/property-analysis.js";
import { fetchAcsTract } from "./domain/acs.js";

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
let confirmedPropertyCoordinates = null;
let portfolioMap = null;
let portfolioMarkerLayer = null;
let latestClimateEvidence = [];
let latestNeighborhoodData = null;

function readFinancialInputs() {
  return {
    purchasePrice: byId("price").value,
    monthlyRent: byId("rent").value,
    annualInsurance: byId("insurance").value,
    annualTax: byId("tax").value,
    annualUpkeep: byId("maintenance").value,
    vacancyRate: byId("vacancy").value,
    managementRate: byId("management").value,
    annualHoa: byId("hoa").value,
    annualCapex: byId("capex").value,
    acquisitionCosts: byId("acquisition").value,
    initialRenovation: byId("renovation").value,
    downPaymentPercent: byId("downPayment").value,
    annualInterestRate: byId("interestRate").value,
    loanTermYears: byId("loanTerm").value
  };
}

function refreshFinancials() {
  const scenario = calculateFinancials(readFinancialInputs());
  if (!scenario.ok) {
    ["gross", "noi", "yield", "allIn", "stressNoi", "debtService", "leveragedCash", "stressLeveragedCash", "cashOnCash", "dscr"].forEach((id) => {
      byId(id).textContent = id === "noi" ? "Check assumptions" : "—";
    });
    return;
  }
  byId("gross").textContent = money(scenario.annualGrossRent);
  byId("noi").textContent = money(scenario.noi);
  byId("yield").textContent = `${scenario.netOperatingYieldOnAllInCost.toFixed(2)}%`;
  byId("allIn").textContent = money(scenario.allInInvestment);
  byId("stressNoi").textContent = money(scenario.stressNoi);
  renderPropertyBrief();

  const loanOutputs = ["debtService", "leveragedCash", "stressLeveragedCash", "cashOnCash", "dscr"];
  if (scenario.debtError) {
    const message = scenario.debtError === "incomplete_loan_parameters"
      ? "Complete loan inputs" : "Check loan assumptions";
    loanOutputs.forEach((id) => { byId(id).textContent = message; });
  } else if (scenario.annualDebtService === undefined) {
    loanOutputs.forEach((id) => { byId(id).textContent = "—"; });
  } else {
    byId("debtService").textContent = money(scenario.annualDebtService);
    byId("leveragedCash").textContent = money(scenario.leveragedCashFlow);
    byId("stressLeveragedCash").textContent = money(scenario.stressLeveragedCashFlow);
    byId("cashOnCash").textContent = scenario.cashOnCash === null ? "—" : `${scenario.cashOnCash.toFixed(2)}%`;
    byId("dscr").textContent = scenario.dscr === null ? "—" : scenario.dscr.toFixed(2) + "x";
  }
}

const comparisonSnapshots = [];
const PORTFOLIO_STORAGE_KEY = "coastalscore-v2-portfolio";
const PORTFOLIO_EXPORT_VERSION = 1;
const MAX_PORTFOLIO_PROPERTIES = 20;
let portfolioEntries = loadPortfolio();

function loadPortfolio() {
  try {
    const stored = JSON.parse(localStorage.getItem(PORTFOLIO_STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) return [];
    return stored.slice(0, MAX_PORTFOLIO_PROPERTIES).flatMap((entry) => {
      if (!entry || typeof entry.label !== "string" || !entry.assumptions || typeof entry.assumptions !== "object") return [];
      const checked = createComparisonSnapshot({ label: entry.label, assumptions: entry.assumptions, location: entry.location });
      return checked.ok ? [checked.snapshot] : [];
    });
  } catch { return []; }
}

function persistPortfolio() {
  try {
    localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolioEntries.map(({ label, assumptions, location }) => ({ label, assumptions, location }))));
    byId("portfolioStatus").textContent = "Portfolio saved in this browser on this device.";
  } catch {
    byId("portfolioStatus").textContent = "Browser storage is unavailable. Export or keep a separate copy of your assumptions.";
  }
}

function renderPortfolio() {
  const body = byId("portfolioBody");
  body.replaceChildren();
  portfolioEntries.forEach((entry, index) => {
    const row = document.createElement("tr");
    [entry.label, money(entry.financial.allInInvestment), money(entry.financial.noi), `${entry.financial.netOperatingYieldOnAllInCost.toFixed(2)}%`].forEach((value) => {
      const td = document.createElement("td"); td.textContent = value; row.append(td);
    });
    const action = document.createElement("td");
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "btn secondary"; remove.textContent = "Remove";
    remove.addEventListener("click", () => { portfolioEntries.splice(index, 1); persistPortfolio(); renderPortfolio(); });
    action.append(remove); row.append(action); body.append(row);
  });
  byId("portfolioEmpty").classList.toggle("hidden", portfolioEntries.length > 0);
  byId("portfolioTableWrap").classList.toggle("hidden", portfolioEntries.length === 0);
  byId("portfolioCount").textContent = `${portfolioEntries.length} / ${MAX_PORTFOLIO_PROPERTIES}`;
  renderPortfolioMap();
  byId("savePortfolio").disabled = portfolioEntries.length >= MAX_PORTFOLIO_PROPERTIES;
}

function renderPortfolioMap() {
  const mapElement = byId("portfolioMap");
  if (!mapElement || !window.L) return;
  if (!portfolioMap) {
    portfolioMap = window.L.map("portfolioMap").setView([25.7617, -80.1918], 10);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(portfolioMap);
    portfolioMarkerLayer = window.L.layerGroup().addTo(portfolioMap);
  }
  portfolioMarkerLayer.clearLayers();
  const located = portfolioEntries.filter((entry) => entry.location?.confirmed === true);
  located.forEach((entry) => {
    const marker = window.L.marker([entry.location.latitude, entry.location.longitude]);
    marker.bindPopup(
      `<strong>${escapeMapText(entry.label)}</strong><br>${money(entry.financial.allInInvestment)} · ${entry.financial.netOperatingYieldOnAllInCost.toFixed(2)}% NOI yield`
    );
    portfolioMarkerLayer.addLayer(marker);
  });
  if (located.length) {
    const bounds = window.L.latLngBounds(located.map((entry) => [entry.location.latitude, entry.location.longitude]));
    portfolioMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
  } else {
    portfolioMap.setView([25.7617, -80.1918], 10);
  }
  byId("portfolioMapStatus").textContent = located.length
    ? `${located.length} confirmed location(s) shown. Properties without a confirmed pin are not mapped.`
    : "No saved property has a confirmed map pin yet.";
  window.setTimeout(() => portfolioMap.invalidateSize(), 100);
}

function escapeMapText(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function saveCurrentToPortfolio() {
  if (portfolioEntries.length >= MAX_PORTFOLIO_PROPERTIES) return;
  const label = byId("address").value.trim() || `Property ${portfolioEntries.length + 1}`;
  const result = createComparisonSnapshot({
    label,
    assumptions: readFinancialInputs(),
    location: confirmedPropertyCoordinates ? { ...confirmedPropertyCoordinates, confirmed: true } : null
  });
  if (!result.ok) { byId("portfolioStatus").textContent = "Correct the financial assumptions before saving."; return; }
  portfolioEntries.push(result.snapshot);
  persistPortfolio(); renderPortfolio();
}


function exportPortfolio() {
  const payload = {
    app: "CoastalScore",
    type: "property-portfolio",
    version: PORTFOLIO_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    properties: portfolioEntries.map(({ label, assumptions, location }) => ({ label, assumptions, location }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `coastalscore-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  byId("portfolioStatus").textContent = "Portfolio backup downloaded as a JSON file.";
}

async function importPortfolio(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 1024 * 1024) {
    byId("portfolioStatus").textContent = "Import rejected: file is larger than 1 MB.";
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    if (payload?.app !== "CoastalScore" || payload?.type !== "property-portfolio" || payload?.version !== PORTFOLIO_EXPORT_VERSION || !Array.isArray(payload.properties)) {
      throw new Error("Unsupported backup format.");
    }
    const imported = payload.properties.slice(0, MAX_PORTFOLIO_PROPERTIES).flatMap((entry) => {
      if (!entry || typeof entry.label !== "string" || !entry.assumptions || typeof entry.assumptions !== "object" || Array.isArray(entry.assumptions)) return [];
      const checked = createComparisonSnapshot({ label: entry.label, assumptions: entry.assumptions, location: entry.location });
      return checked.ok ? [checked.snapshot] : [];
    });
    if (!imported.length) throw new Error("No valid property was found in this backup.");
    const combined = [...portfolioEntries, ...imported].slice(0, MAX_PORTFOLIO_PROPERTIES);
    portfolioEntries = combined;
    persistPortfolio(); renderPortfolio();
    byId("portfolioStatus").textContent = `${imported.length} valid entr${imported.length === 1 ? "y" : "ies"} imported. The portfolio now contains ${portfolioEntries.length} properties.`;
  } catch (error) {
    byId("portfolioStatus").textContent = error.message || "Could not read this backup file.";
  }
}

function clearPortfolio() {
  portfolioEntries = [];
  persistPortfolio(); renderPortfolio();
  byId("portfolioStatus").textContent = "Portfolio cleared from this browser.";
}


function renderComparison() {
  const body = byId("comparisonBody");
  body.replaceChildren();
  comparisonSnapshots.forEach((snapshot, index) => {
    const row = document.createElement("tr");
    const values = [
      snapshot.label,
      money(snapshot.financial.allInInvestment),
      money(snapshot.financial.noi),
      `${snapshot.financial.netOperatingYieldOnAllInCost.toFixed(2)}%`,
      snapshot.financial.annualDebtService === undefined ? "—" : money(snapshot.financial.leveragedCashFlow),
      snapshot.financial.dscr === undefined || snapshot.financial.dscr === null ? "—" : snapshot.financial.dscr.toFixed(2) + "x"
    ];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    const actionCell = document.createElement("td");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn secondary";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${snapshot.label} from comparison`);
    remove.addEventListener("click", () => {
      comparisonSnapshots.splice(index, 1);
      renderComparison();
    });
    actionCell.append(remove);
    row.append(actionCell);
    body.append(row);
  });
  byId("comparisonEmpty").classList.toggle("hidden", comparisonSnapshots.length > 0);
  byId("comparisonTableWrap").classList.toggle("hidden", comparisonSnapshots.length === 0);
  byId("comparisonCount").textContent = `${comparisonSnapshots.length} / ${MAX_COMPARISON_PROPERTIES}`;
  byId("addComparison").disabled = comparisonSnapshots.length >= MAX_COMPARISON_PROPERTIES;
}

function addCurrentToComparison() {
  if (comparisonSnapshots.length >= MAX_COMPARISON_PROPERTIES) return;
  const label = byId("address").value.trim() || `Property ${comparisonSnapshots.length + 1}`;
  const result = createComparisonSnapshot({ label, assumptions: readFinancialInputs() });
  if (!result.ok) {
    byId("comparisonStatus").textContent = "Correct the financial assumptions before adding this property.";
    return;
  }
  comparisonSnapshots.push(result.snapshot);
  renderComparison();
  byId("comparisonStatus").textContent = `${label} added to this session's comparison.`;
}

function clearComparison() {
  comparisonSnapshots.splice(0, comparisonSnapshots.length);
  renderComparison();
  byId("comparisonStatus").textContent = "Comparison cleared.";
}


function renderNeighborhood(data) {
  latestNeighborhoodData = data;
  const number = (value) => value === null || value === undefined
    ? "Not available" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
  const currency = (value) => value === null || value === undefined
    ? "Not available" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
  byId("neighborhoodSource").classList.add("hidden");
  if (!data || data.status !== "available" || !data.metrics) {
    byId("neighborhoodName").textContent = "Census tract context";
    byId("neighborhoodStatus").textContent = data?.limitations?.[0] || "Neighborhood data unavailable.";
    ["neighborhoodPopulation","neighborhoodIncome","neighborhoodRent","neighborhoodVacancy","neighborhoodHousing","neighborhoodVacant","neighborhoodEducation"].forEach((id) => { byId(id).textContent = "—"; });
    return;
  }
  byId("neighborhoodName").textContent = data.geography;
  byId("neighborhoodPopulation").textContent = number(data.metrics.population.estimate);
  byId("neighborhoodIncome").textContent = currency(data.metrics.medianHouseholdIncome.estimate);
  byId("neighborhoodRent").textContent = currency(data.metrics.medianGrossRent.estimate);
  byId("neighborhoodVacancy").textContent = data.metrics.vacancyRate.estimate === null ? "Not available" : number(data.metrics.vacancyRate.estimate) + "%";
  byId("neighborhoodHousing").textContent = number(data.metrics.housingUnits.estimate);
  byId("neighborhoodVacant").textContent = number(data.metrics.vacantUnits.estimate);
  byId("neighborhoodEducation").textContent = data.metrics.bachelorsOrHigherRate.estimate === null ? "Not available" : number(data.metrics.bachelorsOrHigherRate.estimate) + "%";
  byId("neighborhoodStatus").textContent = `2020–2024 ACS 5-Year Estimates · ${data.source}`;
  byId("neighborhoodSource").href = data.sourceUrl;
  byId("neighborhoodSource").classList.remove("hidden");
}

function renderPropertyBrief() {
  const price = calculateFinancials(readFinancialInputs());
  if (!byId("propertyBrief") || !preparedLocation) return;
  if (price.ok) {
    byId("briefProjectCost").textContent = money(price.allInInvestment);
    byId("briefNoi").textContent = money(price.noi);
    byId("briefYield").textContent = `${price.netOperatingYieldOnAllInCost.toFixed(2)}%`;
    byId("briefCashFlow").textContent = price.annualDebtService === undefined || price.debtError ? "Not calculated" : money(price.leveragedCashFlow);
  } else {
    ["briefProjectCost", "briefNoi", "briefYield", "briefCashFlow"].forEach((id) => { byId(id).textContent = "Check assumptions"; });
  }
}

function showLocationError(message) {
  byId("addressStatus").textContent = message;
  byId("locationPanel").classList.add("hidden");
  byId("confirmLocation").disabled = true;
}

function updateCoordinateReadout() {
  if (!selectedCoordinates) return;
  byId("coordinateReadout").textContent =
    `Selected pin: ${selectedCoordinates.latitude.toFixed(6)}, ${selectedCoordinates.longitude.toFixed(6)}. Drag the marker or click the map to adjust it.`;
}

function showMap(coordinates) {
  if (!window.L) {
    showLocationError("The map library did not load. Check the network connection and reload the page.");
    return;
  }
  byId("locationPanel").classList.remove("hidden");
  byId("locationState").textContent = "Confirm pin";
  selectedCoordinates = { ...coordinates };

  if (!map) {
    map = window.L.map("propertyMap").setView(
      [coordinates.latitude, coordinates.longitude], 18
    );
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    map.on("click", (event) => moveMarker(event.latlng.lat, event.latlng.lng));
  } else {
    map.setView([coordinates.latitude, coordinates.longitude], 18);
  }

  if (!marker) {
    marker = window.L.marker([coordinates.latitude, coordinates.longitude], {
      draggable: true, title: "Confirmed property location"
    }).addTo(map);
    marker.on("dragend", () => {
      const point = marker.getLatLng();
      selectedCoordinates = { latitude: point.lat, longitude: point.lng };
      confirmedPropertyCoordinates = null;
      byId("briefLocationStatus").textContent = "Pin adjusted · confirmation required";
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
  confirmedPropertyCoordinates = null;
  byId("briefLocationStatus").textContent = "Pin adjusted · confirmation required";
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
  preparedLocation = null;
  selectedCoordinates = null;
  confirmedPropertyCoordinates = null;
  latestNeighborhoodData = null;
  byId("neighborhoodSource").classList.add("hidden");
  byId("neighborhoodCard").classList.add("hidden");
  byId("propertyBrief").classList.add("hidden");
  byId("propertyTitle").textContent = address;
  const proxyUrl = byId("censusProxyUrl").value.trim();
  byId("propertyState").textContent = "Geocoding…";
  byId("addressStatus").textContent = "Checking the address with the U.S. Census Bureau…";
  byId("analyze").disabled = true;
  byId("locationPanel").classList.add("hidden");
  byId("evidencePanel").classList.add("hidden");

  try {
    preparedLocation = await preparePropertyLocation({ address, censusProxyUrl: proxyUrl });
    if (preparedLocation.geocode.status !== "matched") {
      byId("propertyState").textContent = "Not geocoded";
      showLocationError(
        preparedLocation.geocode.limitations?.[0] ||
        "Address could not be geocoded. Configure the Census Worker and try again."
      );
      return;
    }
    byId("propertyState").textContent = "Address matched";
    byId("briefAddress").textContent = preparedLocation.geocode.matchedAddress || address;
    byId("briefCoordinates").textContent = `${preparedLocation.geocode.coordinates.latitude.toFixed(6)}, ${preparedLocation.geocode.coordinates.longitude.toFixed(6)}`;
    byId("briefLocationStatus").textContent = "Matched · pin confirmation required";
    byId("propertyBrief").classList.remove("hidden");
    byId("addressStatus").textContent =
      `Census matched: ${preparedLocation.geocode.matchedAddress || address}. Confirm the pin before hazard checks.`;
    showMap(preparedLocation.geocode.coordinates);
    byId("neighborhoodCard").classList.remove("hidden");
    if (preparedLocation.geocode.censusTractGeoid) {
      byId("neighborhoodStatus").textContent = "Loading ACS neighborhood estimates…";
      const neighborhood = await fetchAcsTract({ geoid: preparedLocation.geocode.censusTractGeoid, proxyUrl });
      renderNeighborhood(neighborhood);
    } else {
      renderNeighborhood({ status: "unavailable", limitations: ["The geocoder did not return a valid Census tract for this address."] });
    }
  } catch (error) {
    byId("propertyState").textContent = "Not assessed";
    showLocationError(error?.message || "Address geocoding failed.");
  } finally {
    byId("analyze").disabled = false;
  }
}

function renderEvidence(records) {
  latestClimateEvidence = Array.isArray(records) ? records : [];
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
      nwsUserAgent: "CoastalScore/0.1 (contact: configure-before-production)"
    });
    confirmedPropertyCoordinates = { ...selectedCoordinates };
    byId("evidencePanel").classList.remove("hidden");
    byId("evidenceState").textContent = result.status;
    renderEvidence(result.climateEvidence);
    byId("briefClimateStatus").textContent = `${result.status} · ${result.climateEvidence.length} evidence records returned`;
    byId("briefCoordinates").textContent = `${selectedCoordinates.latitude.toFixed(6)}, ${selectedCoordinates.longitude.toFixed(6)} (user-confirmed pin)`;
    renderPropertyBrief();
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


function buildPrintableReport() {
  const report = byId("printReport");
  report.replaceChildren();
  const isFrench = document.documentElement.lang === "fr";
  const title = document.createElement("h1");
  title.textContent = isFrench ? "Rapport d’analyse immobilière — CoastalScore" : "Property Analysis Report — CoastalScore";
  const subtitle = document.createElement("p");
  subtitle.textContent = isFrench ? "Document de travail généré à partir des informations saisies et des sources disponibles." : "Working document generated from entered assumptions and available source evidence.";
  report.append(title, subtitle);
  const addSection = (heading, rows) => {
    const h = document.createElement("h2"); h.textContent = heading; report.append(h);
    const table = document.createElement("table");
    rows.forEach(([label, value]) => {
      const tr = document.createElement("tr");
      const th = document.createElement("th"); th.textContent = label;
      const td = document.createElement("td"); td.textContent = value || "—";
      tr.append(th, td); table.append(tr);
    });
    report.append(table);
  };
  const address = byId("briefAddress").textContent;
  const coords = byId("briefCoordinates").textContent;
  addSection(isFrench ? "Identification du bien" : "Property identification", [
    [isFrench ? "Adresse" : "Address", address],
    [isFrench ? "Coordonnées" : "Coordinates", coords],
    [isFrench ? "État des données climatiques" : "Climate evidence status", byId("briefClimateStatus").textContent]
  ]);
  addSection(isFrench ? "Synthèse financière" : "Financial summary", [
    [isFrench ? "Prix d’achat" : "Purchase price", money(Number(byId("price").value || 0))],
    [isFrench ? "Loyer mensuel" : "Monthly rent", money(Number(byId("rent").value || 0))],
    [isFrench ? "Coût total du projet" : "Total project cost", byId("briefProjectCost").textContent],
    ["NOI", byId("briefNoi").textContent],
    [isFrench ? "Rendement NOI sur coût total" : "NOI yield on all-in cost", byId("briefYield").textContent],
    [isFrench ? "Trésorerie après crédit" : "Cash flow after debt", byId("briefCashFlow").textContent],
    [isFrench ? "Assurance annuelle saisie" : "Entered annual insurance", money(Number(byId("insurance").value || 0))],
    [isFrench ? "Taxe foncière annuelle saisie" : "Entered annual property tax", money(Number(byId("tax").value || 0))]
  ]);
  const evidenceRows = latestClimateEvidence.map((record) => [
    record.metric,
    [record.status, record.observedAt || "", (record.limitations || []).join(" "), record.value ? JSON.stringify(record.value) : ""].filter(Boolean).join(" · ")
  ]);
  if (latestNeighborhoodData?.status === "available") {
    const metrics = latestNeighborhoodData.metrics;
    addSection(isFrench ? "Données du quartier — Census tract" : "Neighborhood data — Census tract", [
      [isFrench ? "Secteur statistique" : "Census tract", latestNeighborhoodData.geography],
      [isFrench ? "Population estimée" : "Estimated population", metrics.population.estimate],
      [isFrench ? "Revenu médian des ménages" : "Median household income", metrics.medianHouseholdIncome.estimate],
      [isFrench ? "Loyer brut médian" : "Median gross rent", metrics.medianGrossRent.estimate],
      [isFrench ? "Taux de vacance" : "Vacancy rate", metrics.vacancyRate.estimate === null ? "—" : metrics.vacancyRate.estimate + "%"],
      [isFrench ? "Logements" : "Housing units", metrics.housingUnits.estimate],
      [isFrench ? "Logements vacants" : "Vacant units", metrics.vacantUnits.estimate],
      [isFrench ? "Diplôme de niveau licence ou supérieur (25 ans et plus)" : "Bachelor’s degree or higher (age 25+)", metrics.bachelorsOrHigherRate.estimate === null ? "—" : metrics.bachelorsOrHigherRate.estimate.toFixed(1) + "%"],
      ["Source", latestNeighborhoodData.source]
    ]);
  }
  if (evidenceRows.length) addSection(isFrench ? "Éléments climatiques et sources" : "Climate evidence and sources", evidenceRows);
  const note = document.createElement("p");
  note.className = "print-note";
  note.textContent = isFrench
    ? "Limites : ce document n’est ni une estimation, ni une inspection, ni un devis d’assurance, ni un conseil en investissement. Une recherche FEMA par point ne constitue pas une détermination de parcelle ou de bâtiment. Les hypothèses financières proviennent de l’utilisateur. Les données manquantes ne signifient pas un risque faible."
    : "Limitations: this document is not a valuation, inspection, insurance quote or investment advice. A FEMA point lookup is not a parcel or building determination. Financial assumptions are user-provided. Missing data does not mean low risk.";
  report.append(note);
  window.print();
}

function cancelLocation() {
  preparedLocation = null;
  selectedCoordinates = null;
  confirmedPropertyCoordinates = null;
  byId("locationPanel").classList.add("hidden");
  byId("addressStatus").textContent = "Location confirmation cancelled. No hazard lookup was run.";
}

byId("analyze").addEventListener("click", createPropertyDraft);
byId("address").addEventListener("keydown", (event) => {
  if (event.key === "Enter") createPropertyDraft();
});
byId("confirmLocation").addEventListener("click", confirmPropertyLocation);
byId("cancelLocation").addEventListener("click", cancelLocation);
["price", "rent", "insurance", "tax", "maintenance", "vacancy", "management", "hoa", "capex", "acquisition", "renovation", "downPayment", "interestRate", "loanTerm"].forEach((id) => {
  byId(id).addEventListener("input", renderPropertyBrief);
});
byId("printReportButton").addEventListener("click", buildPrintableReport);
byId("savePortfolio").addEventListener("click", saveCurrentToPortfolio);
byId("exportPortfolio").addEventListener("click", exportPortfolio);
byId("importPortfolioFile").addEventListener("change", importPortfolio);
byId("importPortfolio").addEventListener("click", () => byId("importPortfolioFile").click());
byId("clearPortfolio").addEventListener("click", clearPortfolio);
byId("addComparison").addEventListener("click", addCurrentToComparison);
byId("clearComparison").addEventListener("click", clearComparison);
["price", "rent", "insurance", "tax", "maintenance", "vacancy", "management", "hoa", "capex", "acquisition", "renovation", "downPayment", "interestRate", "loanTerm"].forEach((id) => {
  byId(id).addEventListener("input", refreshFinancials);
});

renderPortfolio();
refreshFinancials();
console.info("CoastalScore V2 shell loaded", { evidenceIndicators: initialEvidence.length });
