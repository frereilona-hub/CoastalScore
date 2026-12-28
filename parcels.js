// Parcel map page: click a lot, get its official address.
import { loadParcels, loadParcelsAt, contains, describeParcels } from "./v2/src/domain/parcel-map.js";
import { officialRecordUrl } from "./v2/src/domain/property-record.js";
import { NATIONAL_PHOTOS, COUNTY_PHOTOS, palmBeachPhotoUrl, hasSharpPhotos } from "./v2/src/domain/satellite.js";
import { listingLinks, floridaZip } from "./v2/src/domain/listing-search.js";

const byId = (id) => document.getElementById(id);
const PARCEL_ZOOM = 17; // below this, too many lots would be asked at once
const FLORIDA = { south: 24.3, north: 31.1, west: -87.7, east: -79.8 };
const LANGUAGE_KEYS = ["coastalscore-language", "coastalscore-finder-language", "coastalscore-v2-language"];
let english = false;
const t = (french, inEnglish) => english ? inEnglish : french;

let status = null, result = null; // [fr, en] and the last answer, kept to change language
let shown = null; // { bounds, parcels } drawn on the map
let loading = 0, clicks = 0;
let outlines = null, selected = null, satellite = false;

const get = (url) => fetch(url, { signal: AbortSignal.timeout(30000) });
const say = (french, inEnglish) => { status = [french, inEnglish]; byId("mapStatus").textContent = t(...status); };
const askZoom = () => say("Zoomez avec + jusqu’à voir le contour des terrains.", "Zoom in with + until the lot outlines appear.");
const askClick = () => {
  const center = map.getCenter();
  if (satellite && !hasSharpPhotos({ latitude: center.lat, longitude: center.lng })) say("Photos floues ici. Cliquez sur un terrain.", "Blurry photos here. Click a lot.");
  else say("Cliquez sur un terrain pour avoir son adresse.", "Click a lot to get its address.");
};
// Dark photos need light outlines.
const outlineStyle = () => satellite ? { color: "#ffe066", weight: 2, fillOpacity: 0 } : { color: "#067a73", weight: 1.5, fillOpacity: 0.03 };

function draw() {
  outlines?.remove();
  outlines = L.geoJSON({ type: "FeatureCollection", features: shown.parcels.map(({ geometry }) => ({ type: "Feature", properties: {}, geometry })) },
    { interactive: false, style: outlineStyle() }).addTo(map);
  selected?.bringToFront();
}

async function refresh() {
  const request = ++loading;
  if (map.getZoom() < PARCEL_ZOOM) {
    outlines?.remove();
    outlines = shown = null;
    askZoom();
    return;
  }
  const view = map.getBounds();
  if (shown?.bounds.contains(view)) return askClick();
  const bounds = view.pad(0.15);
  say("Chargement des terrains…", "Loading lots…");
  try {
    const parcels = await loadParcels({ south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() }, get);
    if (request !== loading) return;
    shown = { bounds, parcels };
    draw();
    if (parcels.length) askClick(); else say("Aucun terrain trouvé ici. Déplacez la carte.", "No lot found here. Move the map.");
  } catch {
    if (request === loading) say("Les contours n’ont pas chargé. Vous pouvez quand même cliquer sur un terrain.", "The outlines did not load. You can still click a lot.");
  }
}

function highlight(geometry) {
  selected?.remove();
  selected = geometry && L.geoJSON({ type: "Feature", properties: {}, geometry }, { interactive: false, style: { color: "#d4492f", weight: 4, fillOpacity: 0.18 } }).addTo(map);
}

async function pick({ lat: latitude, lng: longitude }) {
  if (map.getZoom() < PARCEL_ZOOM) {
    map.setView([latitude, longitude], 18);
    return;
  }
  const click = ++clicks, point = { latitude, longitude };
  show({ state: "loading" });
  try {
    let hits = (shown?.parcels || []).filter((parcel) => contains(parcel.geometry, point));
    if (!hits.length) hits = await loadParcelsAt(point, get);
    if (click !== clicks) return;
    highlight(hits[0]?.geometry);
    const found = await describeParcels(hits, get);
    if (click === clicks) show(found ? { state: "found", point, ...found } : { state: "none" });
  } catch {
    if (click === clicks) show({ state: "error" });
  }
}

function element(tag, properties, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function addressRow(address, point) {
  const copy = element("button", { type: "button", className: "btn", textContent: t("Copier l’adresse", "Copy address") });
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(address); copy.textContent = t("Adresse copiée", "Address copied"); }
    catch { copy.textContent = t("Sélectionnez l’adresse pour la copier", "Select the address to copy it"); }
  });
  const query = new URLSearchParams({ address, ...(point ? { pin: point.latitude.toFixed(6) + "," + point.longitude.toFixed(6) } : {}) });
  return element("div", { className: "parcel-address" }, element("strong", { textContent: address }),
    element("div", { className: "parcel-actions" }, element("a", { className: "btn primary", href: "./v2/?" + query, textContent: t("Analyser ce bien", "Analyze this property") }), copy));
}

function show(next, scroll = true) {
  result = next;
  const box = byId("parcelResult");
  box.hidden = false;
  const message = (french, inEnglish) => element("p", { textContent: t(french, inEnglish) });
  if (next.state === "loading") return box.replaceChildren(message("Recherche de l’adresse…", "Looking up the address…"));
  if (next.state === "none") return box.replaceChildren(message("Aucune parcelle à cet endroit. Cliquez à l’intérieur d’un contour.", "No parcel here. Click inside an outline."));
  if (next.state === "error") return box.replaceChildren(message("Le service officiel n’a pas répondu. Cliquez de nouveau.", "The official service did not answer. Click again."));
  const { addresses, condo, parcelId, countyNumber, point } = next;
  const parts = [element("h2", { textContent: addresses.length > 1 ? t("Plusieurs adresses sur ce terrain", "Several addresses on this lot") : t("Adresse officielle", "Official address") })];
  if (!addresses.length) parts.push(message("Ce terrain n’a pas d’adresse officielle : c’est souvent un terrain vide, une rue ou une partie commune. Essayez le terrain voisin.", "This lot has no official address: often vacant land, a street or a common area. Try the lot next to it."));
  // The clicked point only identifies one house when there is a single address.
  parts.push(...addresses.slice(0, 40).map((address) => addressRow(address, addresses.length === 1 ? point : null)));
  if (addresses.length > 40) parts.push(message("Seules les 40 premières adresses sont affichées.", "Only the first 40 addresses are shown."));
  if (condo) parts.push(message("C’est une copropriété : vous choisirez l’appartement dans l’analyse.", "This is a condo: you will choose the unit in the analysis."));
  parts.push(element("p", { className: "parcel-number", textContent: t("Numéro de parcelle : ", "Parcel number: ") + parcelId }));
  const more = element("div", { className: "parcel-actions" });
  const link = (href, textContent) => more.append(element("a", { className: "btn small", href, textContent, target: "_blank", rel: "noopener" }));
  const official = officialRecordUrl({ countyNumber, parcelId });
  if (official) link(official, t("Fiche officielle du comté", "Official county record"));
  const zip = addresses.length ? floridaZip(addresses[0]) : null;
  for (const [name, href] of zip ? listingLinks(zip) : []) link(href, name + " · " + zip);
  parts.push(more);
  box.replaceChildren(...parts);
  if (scroll) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function findPlace(text) {
  const { south, north, west, east } = FLORIDA;
  const inFlorida = (latitude, longitude) => latitude > south && latitude < north && longitude > west && longitude < east;
  // Rank 26 and above: a street, a building or a shop.
  const zoomFor = (kind, rank = 0) => rank >= 26 || /house|building|place|street|road|amenity|shop/.test(kind) ? 18 : /neighbourhood|suburb|quarter|locality|district/.test(kind) ? 16 : 14;
  const query = /^\d{5}$/.test(text) ? { postalcode: text } : { q: text, viewbox: [west, north, east, south].join(), bounded: "1" };
  try {
    const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ ...query, format: "jsonv2", limit: "1", countrycodes: "us" });
    const [place] = await (await get(url)).json();
    if (place && inFlorida(Number(place.lat), Number(place.lon))) return { center: [Number(place.lat), Number(place.lon)], zoom: zoomFor(place.addresstype || place.type || "", place.place_rank) };
  } catch { /* the second address service is tried next */ }
  const url = "https://photon.komoot.io/api/?" + new URLSearchParams({ q: text, limit: "1", bbox: [west, south, east, north].join() });
  const [place] = (await (await get(url)).json()).features || [];
  const [longitude, latitude] = place?.geometry?.coordinates || [];
  return place?.properties?.state === "Florida" && inFlorida(latitude, longitude) ? { center: [latitude, longitude], zoom: zoomFor(place.properties.type || "") } : null;
}

function setLanguage(next) {
  english = next;
  document.documentElement.lang = english ? "en" : "fr";
  for (const node of document.querySelectorAll("[data-en]")) {
    node.dataset.fr ??= node.textContent;
    node.textContent = t(node.dataset.fr, node.dataset.en);
  }
  for (const node of document.querySelectorAll("[data-en-label]")) {
    node.dataset.frLabel ??= node.getAttribute("aria-label");
    const label = t(node.dataset.frLabel, node.dataset.enLabel);
    node.setAttribute("aria-label", label);
    if (node.hasAttribute("placeholder")) node.setAttribute("placeholder", label);
  }
  byId("langEN").classList.toggle("active", english);
  byId("langFR").classList.toggle("active", !english);
  if (status) byId("mapStatus").textContent = t(...status);
  if (result) show(result, false);
}

for (const [id, code] of [["langEN", "en"], ["langFR", "fr"]]) byId(id).addEventListener("click", () => {
  try { LANGUAGE_KEYS.forEach((key) => localStorage.setItem(key, code)); } catch { /* the choice lasts for this page only */ }
  setLanguage(code === "en");
});
try { setLanguage(localStorage.getItem(LANGUAGE_KEYS[0]) === "en"); } catch { setLanguage(false); }

const map = window.L ? L.map("parcelMap").setView([25.7617, -80.1918], 11) : null;
if (!map) say("La carte n’a pas chargé. Vérifiez la connexion et rechargez la page.", "The map did not load. Check the connection and reload the page.");
else {
  const plan = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  const PalmBeachPhotos = L.TileLayer.extend({ getTileUrl(coords) { return palmBeachPhotoUrl({ x: coords.x, y: coords.y, z: this._getZoomForUrl() }); } });
  const photos = L.layerGroup([NATIONAL_PHOTOS, ...COUNTY_PHOTOS].map(({ url, sharpest, bounds }) => {
    const options = { maxZoom: 20, maxNativeZoom: sharpest, attribution: "Photos: USGS, Miami-Dade, Broward, Palm Beach", ...(bounds ? { bounds: [[bounds[0], bounds[1]], [bounds[2], bounds[3]]], minZoom: 12 } : {}) };
    return url ? L.tileLayer(url, options) : new PalmBeachPhotos("", options);
  }));
  const setView = (next) => {
    satellite = next;
    map.removeLayer(satellite ? plan : photos);
    map.addLayer(satellite ? photos : plan);
    for (const [id, active] of [["planView", !satellite], ["satelliteView", satellite]]) {
      byId(id).classList.toggle("active", active);
      byId(id).setAttribute("aria-pressed", String(active));
    }
    outlines?.setStyle(outlineStyle());
    if (shown?.parcels.length) askClick();
  };
  byId("planView").addEventListener("click", () => setView(false));
  byId("satelliteView").addEventListener("click", () => setView(true));
  let wait = 0;
  map.on("moveend", () => { clearTimeout(wait); wait = setTimeout(refresh, 350); });
  map.on("click", (event) => pick(event.latlng));
  askZoom();

  byId("placeSearch").addEventListener("submit", async (event) => {
    event.preventDefault();
    say("Recherche du lieu…", "Looking for the place…");
    const place = await findPlace(byId("place").value.trim()).catch(() => null);
    if (place) map.setView(place.center, place.zoom);
    else say("Lieu introuvable en Floride. Essayez avec la ville ou le code postal.", "Place not found in Florida. Try with the city or ZIP code.");
  });
  byId("locate").addEventListener("click", () => {
    say("Recherche de votre position…", "Finding your location…");
    const failed = () => say("Position non disponible. Autorisez-la dans le navigateur, ou tapez une rue.", "Location unavailable. Allow it in the browser, or type a street.");
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (coords.latitude < FLORIDA.south || coords.latitude > FLORIDA.north || coords.longitude < FLORIDA.west || coords.longitude > FLORIDA.east) {
        return say("Vous n’êtes pas en Floride : la carte couvre seulement la Floride.", "You are not in Florida: the map only covers Florida.");
      }
      map.setView([coords.latitude, coords.longitude], 18);
    }, failed, { enableHighAccuracy: true, timeout: 15000 });
  });
}
