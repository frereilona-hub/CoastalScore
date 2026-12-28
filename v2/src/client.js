// Client page: shows the analysis prepared in the main app, ready to print. Nothing is sent anywhere.
import { CLIENT_PAGE_KEY, clientContent } from "./domain/client-page.js";

const byId = (id) => document.getElementById(id);
const AGENT_KEY = "coastalscore.agent.v1";
const LANGUAGE_KEYS = ["coastalscore-language", "coastalscore-finder-language", "coastalscore-v2-language"];
const TEXTS = {
  back: ["← Retour à l’analyse", "← Back to the analysis"],
  agent: ["Votre nom", "Your name"], contact: ["Téléphone ou e-mail", "Phone or email"], client: ["Nom du client (facultatif)", "Client’s name (optional)"],
  note: ["Message au client (facultatif)", "Message to the client (optional)"],
  showCosts: ["Montrer les coûts", "Show costs"], showRental: ["Montrer la rentabilité locative", "Show rental return"],
  print: ["Imprimer ou enregistrer en PDF", "Print or save as PDF"],
  toolsNote: ["Ce cadre ne s’imprime pas. Votre nom et votre contact restent dans ce navigateur ; le nom du client et le message ne sont pas gardés.",
    "This box is not printed. Your name and contact stay in this browser; the client’s name and message are not kept."],
  risks: ["Risques à connaître", "Risks to know"], costs: ["Coûts par mois", "Monthly costs"], rental: ["Si le bien est loué", "If the home is rented out"],
  checks: ["À demander avant une offre", "To ask for before an offer"],
  empty: ["Aucun bien à afficher. Analysez une adresse, puis cliquez sur « Page client ».", "No property to show. Analyze an address, then click “Client page”."],
  analyze: ["Analyser un bien", "Analyze a property"]
};

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* the page still works without storage */ } };
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

let lang = read("coastalscore-language") || (navigator.language.startsWith("en") ? "en" : "fr");
const data = parse(read(CLIENT_PAGE_KEY));

function make(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

function tableRow({ label, value, note, missing }, total = false) {
  const name = make("th", "", label, ...(note ? [make("small", "", note)] : []));
  name.scope = "row";
  return make("tr", total ? "total" : "", name, make("td", missing ? "missing" : "", value));
}

function renderIdentity() {
  const agent = byId("agent").value.trim(), contact = byId("contact").value.trim(), client = byId("client").value.trim(), note = byId("note").value.trim();
  byId("agentCard").replaceChildren(...(agent ? [make("strong", "", agent)] : []), contact);
  const date = new Date(data.createdAt).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", { day: "numeric", month: "long", year: "numeric" });
  byId("for").textContent = (client ? (lang === "fr" ? "Préparé pour " : "Prepared for ") + client + " · " : "") + date;
  byId("message").textContent = note;
  byId("message").hidden = !note;
}

function render() {
  document.documentElement.lang = lang;
  const text = (name) => TEXTS[name][lang === "fr" ? 0 : 1];
  document.querySelectorAll("[data-t]").forEach((element) => { element.textContent = text(element.dataset.t); });
  byId("langFR").setAttribute("aria-pressed", String(lang === "fr"));
  byId("langEN").setAttribute("aria-pressed", String(lang === "en"));
  byId("back").textContent = text("back");
  byId("toolsNote").textContent = text("toolsNote");
  if (!data?.address) return;
  const content = clientContent(data, lang);
  // The browser proposes the title as the PDF file name.
  document.title = `${data.address} – CoastalScore`;
  byId("back").href = "./?address=" + encodeURIComponent(data.address);
  byId("kind").textContent = content.title;
  byId("address").textContent = data.address;
  byId("facts").replaceChildren(...(content.facts.length
    ? content.facts.map(({ label, value }) => make("div", "", make("dt", "", label), make("dd", "", value)))
    : [make("p", "", content.noFacts)]));
  byId("risks").replaceChildren(...content.risks.map((risk) => make("div", "risk" + (risk.high ? " high" : ""),
    make("h3", "", risk.label), make("strong", /\d|^[A-Z]{1,2}$/.test(risk.value) ? "" : "none", risk.value),
    ...(risk.text ? [make("p", "", risk.text)] : []), make("small", "", risk.source))));
  byId("costTable").replaceChildren(make("tbody", "", tableRow(content.money.price), ...content.money.costs.map((row) => tableRow(row)), tableRow(content.money.total, true)));
  byId("rentalTable").replaceChildren(make("tbody", "", ...content.money.rental.map((row) => tableRow(row))));
  byId("costs").hidden = !byId("showCosts").checked;
  byId("rental").hidden = !byId("showRental").checked;
  document.querySelector(".bottom").classList.toggle("single", byId("costs").hidden);
  byId("checks").replaceChildren(...content.checks.map((item) => make("li", "", item)));
  byId("limits").textContent = content.limits;
  byId("sources").textContent = "Sources : ".replace(" :", lang === "fr" ? " :" : ":") + content.sources;
  renderIdentity();
}

function showMap() {
  const { latitude, longitude } = data.coordinates || {};
  if (!window.L || !Number.isFinite(latitude) || !Number.isFinite(longitude)) { byId("map").hidden = true; return; }
  const map = window.L.map("map", { zoomSnap: 0.5, scrollWheelZoom: false }).setView([latitude, longitude], 17);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const fit = () => {
    map.invalidateSize({ animate: false });
    if (parcel) map.fitBounds(parcel.getBounds(), { padding: [24, 24], maxZoom: 18, animate: false }); else map.setView([latitude, longitude], 17, { animate: false });
  };
  let parcel = null;
  try { if (data.outline) parcel = window.L.geoJSON(data.outline, { interactive: false }).addTo(map); } catch { /* the pin is enough */ }
  window.L.marker([latitude, longitude], { interactive: false }).addTo(map);
  fit();
  // Paper has its own map size, so the property must be centered again.
  window.matchMedia("print").addEventListener("change", fit);
}

const agent = parse(read(AGENT_KEY)) || {};
byId("agent").value = agent.name || "";
byId("contact").value = agent.contact || "";
for (const id of ["agent", "contact", "client", "note"]) byId(id).addEventListener("input", () => {
  write(AGENT_KEY, JSON.stringify({ name: byId("agent").value, contact: byId("contact").value }));
  if (data?.address) renderIdentity();
});
for (const id of ["showCosts", "showRental"]) byId(id).addEventListener("change", render);
byId("details").addEventListener("submit", (event) => { event.preventDefault(); window.print(); });
for (const [id, value] of [["langFR", "fr"], ["langEN", "en"]]) byId(id).addEventListener("click", () => {
  lang = value;
  LANGUAGE_KEYS.forEach((key) => write(key, value));
  render();
});

const ready = Boolean(data?.address);
byId("sheet").hidden = !ready;
byId("details").hidden = !ready;
byId("toolsNote").hidden = !ready;
byId("empty").hidden = ready;
render();
if (ready) showMap();
