// Client page: shows the analysis prepared in the main app, ready to print. Nothing is sent anywhere.
import { byId, createClientTools, make, parse, read, tableRow } from "./client-shared.js";
import { CLIENT_PAGE_KEY, clientContent } from "./domain/client-page.js";

const TEXTS = {
  back: ["← Retour à l’analyse", "← Back to the analysis"],
  photo: ["Choisir une photo du bien", "Choose a photo of the home"], removePhoto: ["Retirer la photo", "Remove photo"],
  toolsNote: ["Ce cadre ne s’imprime pas. Votre nom, votre contact et votre logo restent dans ce navigateur ; la photo, le nom du client et le message ne sont pas gardés.",
    "This box is not printed. Your name, contact and logo stay in this browser; the photo, client’s name and message are not kept."],
  risks: ["Risques à connaître", "Risks to know"], costs: ["Coûts par mois", "Monthly costs"], rental: ["Si le bien est loué", "If the home is rented out"],
  empty: ["Aucun bien à afficher. Analysez une adresse, puis cliquez sur « Page client ».", "No property to show. Analyze an address, then click “Client page”."]
};

const data = parse(read(CLIENT_PAGE_KEY));
const ready = Boolean(data?.address);
let refitMap = () => {};

function render(lang) {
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
  refitMap = fit;
  // Paper has its own map size, so the property must be centered again.
  window.matchMedia("print").addEventListener("change", fit);
}

const tools = createClientTools({ texts: TEXTS, date: data?.createdAt, ready, onRender: render });
tools.pictureField("photo", { width: 1600, height: 1200, type: "image/jpeg", show: (picture) => {
  byId("photo").classList.toggle("tall", Boolean(picture?.tall));
  byId("intro").classList.toggle("with-photo", Boolean(picture));
  refitMap();
} });
tools.render();
if (ready) showMap();
