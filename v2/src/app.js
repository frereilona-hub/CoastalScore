import { calculateOperatingScenario } from "./domain/financial.js";
import { createEvidenceRecord, EvidenceStatus } from "./domain/quality.js";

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

function refreshFinancials() {
  const scenario = calculateOperatingScenario({
    price: byId("price").value,
    monthlyRent: byId("rent").value,
    insurance: byId("insurance").value,
    tax: byId("tax").value,
    maintenance: byId("maintenance").value,
    vacancyPct: byId("vacancy").value
  });
  if (!scenario.ok) {
    byId("gross").textContent = "Not assessed";
    byId("noi").textContent = "Check assumptions";
    byId("yield").textContent = "—";
    return;
  }
  byId("gross").textContent = money(scenario.grossAnnualRent);
  byId("noi").textContent = money(scenario.netOperatingIncome);
  byId("yield").textContent = `${scenario.noiYieldPct.toFixed(2)}%`;
}

function createPropertyDraft() {
  const address = byId("address").value.trim();
  if (!address) {
    byId("addressStatus").textContent = "Enter an address to create a draft.";
    byId("address").focus();
    return;
  }
  byId("propertyTitle").textContent = address;
  byId("propertyState").textContent = "Address entered";
  byId("addressStatus").textContent =
    "Draft created locally. The address has not yet been geocoded or independently verified.";
}

byId("analyze").addEventListener("click", createPropertyDraft);
byId("address").addEventListener("keydown", (event) => {
  if (event.key === "Enter") createPropertyDraft();
});
["price", "rent", "insurance", "tax", "maintenance", "vacancy"].forEach((id) => {
  byId(id).addEventListener("input", refreshFinancials);
});

refreshFinancials();
console.info("CoastalScore V2 shell loaded", { evidenceIndicators: initialEvidence.length });
