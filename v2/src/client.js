// Client page: shows the analysis prepared in the main app, ready to print. Nothing is sent anywhere.
import { byId, createClientTools, make, parse, read, tableRow } from "./client-shared.js";
import { CLIENT_PAGE_KEY, clientContent } from "./domain/client-page.js";
import { mapBackgrounds, hasSharpPhotos } from "./domain/satellite.js";

const TEXTS = {
  back: ["← Retour à l’analyse", "← Back to the analysis"],
  photo: ["Choisir une photo du bien", "Choose a photo of the home"], removePhoto: ["Retirer la photo", "Remove photo"],
  toolsNote: ["Ce cadre ne s’imprime pas. Votre nom, votre contact et votre logo restent dans ce navigateur ; la photo, le nom du client et le message ne sont pas gardés.",
    "This box is not printed. Your name, contact and logo stay in this browser; the photo, client’s name and message are not kept."],
  showAerial: ["Montrer la photo aérienne", "Show the aerial photo"],
  aerialNote: ["La photo aérienne est floue ici. Miami-Dade, Broward et Palm Beach en ont de nettes.", "The aerial photo is blurry here. Miami-Dade, Broward and Palm Beach have sharp ones."],
  risks: ["Risques à connaître", "Risks to know"], costs: ["Coûts par mois", "Monthly costs"], rental: ["Si le bien est loué", "If the home is rented out"],
  empty: ["Aucun bien à afficher. Analysez une adresse, puis cliquez sur « Page client ».", "No property to show. Analyze an address, then click “Client page”."]
};

const data = parse(read(CLIENT_PAGE_KEY));
const ready = Boolean(data?.address);
let refitMap = () => {};
let mapReady = async () => {};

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
  byId("sources").textContent = "Sources : ".replace(" :", lang === "fr" ? " :" : ":") + content.sources
    + (byId("showAerial").checked && hasSharpPhotos(data.coordinates) ? (lang === "fr" ? " · Photo aérienne du comté (2025-2026)" : " · County aerial photo (2025-2026)") : "");
}

function showMap() {
  const { latitude, longitude } = data.coordinates || {};
  if (!window.L || !Number.isFinite(latitude) || !Number.isFinite(longitude)) { byId("map").hidden = true; return; }
  const map = window.L.map("map", { zoomSnap: 0.5, scrollWheelZoom: false, fadeAnimation: false }).setView([latitude, longitude], 17);
  const { plan, photos } = mapBackgrounds(window.L);
  // The sheet is smaller on paper: the property must fit there too, so that both show the same view.
  const PAPER = { width: 330, height: 230, withPhoto: 185 };
  const fit = () => {
    map.invalidateSize({ animate: false });
    if (!parcel) return map.setView([latitude, longitude], 17, { animate: false });
    const { x, y } = map.getSize(), height = byId("intro").classList.contains("with-photo") ? PAPER.withPhoto : PAPER.height;
    const side = 20 + Math.max(0, x - PAPER.width) / 2, top = 14 + Math.max(0, y - height) / 2;
    // The credits cover the bottom of the map.
    map.fitBounds(parcel.getBounds(), { paddingTopLeft: [side, top], paddingBottomRight: [side, top + 30], maxZoom: 19, animate: false });
  };
  // Another zoom would need new pictures, too late for the printer.
  const keepView = () => {
    const center = map.getCenter();
    map.invalidateSize({ animate: false, pan: false });
    map.setView(center, map.getZoom(), { animate: false });
  };
  let parcel = null;
  try { if (data.outline) parcel = window.L.geoJSON(data.outline, { interactive: false }).addTo(map); } catch { /* the pin is enough */ }
  const pin = window.L.marker([latitude, longitude], { interactive: false });
  const sharp = hasSharpPhotos({ latitude, longitude });
  const aerial = byId("showAerial");
  const showBackground = () => {
    map.removeLayer(aerial.checked ? plan : photos);
    map.addLayer(aerial.checked ? photos : plan);
    parcel?.setStyle({ color: aerial.checked ? "#ffe066" : "#3388ff", fillOpacity: aerial.checked ? 0 : 0.2 });
    // On a photo the outline is enough: the pin would hide the roof.
    if (aerial.checked && parcel) pin.remove(); else pin.addTo(map);
    byId("aerialNote").hidden = !aerial.checked || sharp;
    tools.render();
  };
  aerial.checked = sharp;
  aerial.disabled = false;
  aerial.addEventListener("change", showBackground);
  showBackground();
  fit();
  refitMap = fit;
  window.matchMedia("print").addEventListener("change", keepView);
  mapReady = async () => {
    const waiting = () => [...document.querySelectorAll("#map .leaflet-tile")].some((tile) => !tile.complete);
    for (let tries = 0; waiting() && tries < 40; tries++) await new Promise((done) => setTimeout(done, 100));
  };
}

const tools = createClientTools({ texts: TEXTS, date: data?.createdAt, ready, onRender: render, beforePrint: () => mapReady() });
tools.pictureField("photo", { width: 1600, height: 1200, type: "image/jpeg", show: (picture) => {
  byId("photo").classList.toggle("tall", Boolean(picture?.tall));
  byId("intro").classList.toggle("with-photo", Boolean(picture));
  refitMap();
} });
tools.render();
if (ready) showMap();
