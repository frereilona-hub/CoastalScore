// "My account": shows and edits what this browser keeps. Sign-in and subscriptions are in session.js.
import { startLanguage, t } from "./page-language.js";
import { render as renderSession, startSession } from "./session.js";
import { AGENT_KEY, LOGO_KEY, LOGO_SIZE, make, parse, read, shrink } from "./v2/src/client-shared.js";
import { backupFileName, buildBackup } from "./v2/src/domain/backup.js";
import { readSavedAnalyses } from "./v2/src/domain/saved-property.js";

const byId = (id) => document.getElementById(id);
const STATUS = {
  toVisit: ["À visiter", "To visit"], visited: ["Visité", "Visited"], offer: ["Offre faite", "Offer made"],
  bought: ["Acheté", "Bought"], dropped: ["Écarté", "Dropped"]
};
let saved = [], eraseAsked = false;
const messages = { profileStatus: null, dataStatus: null };

function say(id, french, english) {
  messages[id] = french ? [french, english] : null;
  byId(id).textContent = french ? t(french, english) : "";
}

function showLogo() {
  const logo = read(LOGO_KEY), valid = Boolean(logo?.startsWith("data:image/"));
  if (valid) byId("logo").src = logo; else byId("logo").removeAttribute("src");
  byId("logo").hidden = byId("removeLogo").hidden = !valid;
}

function showProfile() {
  const agent = parse(read(AGENT_KEY)) || {};
  byId("name").value = agent.name || "";
  byId("contact").value = agent.contact || "";
  showLogo();
}

function propertyRow(item) {
  const day = new Date(item.savedAt).toLocaleDateString(t("fr-FR", "en-US"), { day: "numeric", month: "long", year: "numeric" });
  const status = STATUS[item.followUp?.status];
  const open = make("a", "btn small", t("Ouvrir", "Open"));
  open.href = "./v2/?address=" + encodeURIComponent(item.address);
  open.setAttribute("aria-label", t("Ouvrir ", "Open ") + item.address);
  return make("li", "", make("div", "", make("strong", "", item.address),
    make("span", "", t("Enregistré le ", "Saved on ") + day + (status ? " · " + t(...status) : ""))), open);
}

function render() {
  try { saved = readSavedAnalyses(localStorage); } catch { saved = []; }
  const action = (href, label, main) => { const link = make("a", "btn" + (main ? " primary" : ""), label); link.href = href; return link; };
  byId("propertyList").replaceChildren(...(saved.length
    ? [make("ul", "property-list", ...saved.map(propertyRow)),
      make("div", "backup-actions", action("./#compare", t("Comparer mes biens", "Compare my properties"), true), action("./v2/", t("Ajouter un bien", "Add a property")))]
    : [make("p", "sub", t("Aucun bien enregistré. Analysez une adresse, puis cliquez sur « Enregistrer pour comparer ».", "No saved property. Analyze an address, then click “Save for comparison”.")),
      make("div", "backup-actions", action("./v2/", t("Analyser un bien", "Analyze a property"), true))]));
  byId("download").disabled = !saved.length;
  byId("erase").textContent = eraseAsked ? t("Oui, tout effacer", "Yes, erase everything") : t("Effacer mes données", "Erase my data");
  for (const [id, message] of Object.entries(messages)) byId(id).textContent = message ? t(...message) : "";
}

byId("profileForm").addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    localStorage.setItem(AGENT_KEY, JSON.stringify({ name: byId("name").value.trim(), contact: byId("contact").value.trim() }));
    say("profileStatus", "Profil enregistré sur cet appareil.", "Profile saved on this device.");
  } catch { say("profileStatus", "Le navigateur n’a pas pu enregistrer le profil.", "The browser could not save the profile."); }
});
byId("logoFile").addEventListener("change", async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  let picture = null;
  try { picture = await shrink(file, LOGO_SIZE.width, LOGO_SIZE.height, LOGO_SIZE.type); }
  catch { say("profileStatus", "Cette image ne peut pas être lue. Essayez un fichier JPG ou PNG.", "This image cannot be read. Try a JPG or PNG file."); }
  if (picture) try {
    localStorage.setItem(LOGO_KEY, picture.src);
    say("profileStatus", "Logo enregistré sur cet appareil.", "Logo saved on this device.");
  } catch { say("profileStatus", "Le navigateur n’a pas pu garder le logo.", "The browser could not keep the logo."); }
  target.value = "";
  showLogo();
});
byId("removeLogo").addEventListener("click", () => {
  try { localStorage.removeItem(LOGO_KEY); } catch { /* nothing was kept */ }
  showLogo();
  say("profileStatus", "Logo retiré.", "Logo removed.");
});

byId("download").addEventListener("click", () => {
  const link = make("a");
  link.href = URL.createObjectURL(new Blob([buildBackup(saved)], { type: "application/json" }));
  link.download = backupFileName();
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  say("dataStatus", "Fichier téléchargé. Il contient aussi vos remarques.", "File downloaded. It also contains your remarks.");
});
byId("erase").addEventListener("click", () => {
  if (!eraseAsked) {
    eraseAsked = true;
    say("dataStatus", "Vos biens, vos remarques, votre profil et vos réglages seront effacés de ce navigateur. C’est définitif.", "Your properties, remarks, profile and settings will be erased from this browser. This cannot be undone.");
    return render();
  }
  eraseAsked = false;
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("coastalscore")) localStorage.removeItem(key);
    say("dataStatus", "Vos données ont été effacées de ce navigateur.", "Your data was erased from this browser.");
  } catch { say("dataStatus", "Le navigateur a refusé d’effacer les données.", "The browser refused to erase the data."); }
  showProfile();
  render();
});

showProfile();
startLanguage(() => { render(); renderSession(); });
startSession();
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
window.addEventListener("pageshow", ({ persisted }) => { if (persisted) { showProfile(); render(); } });
window.addEventListener("storage", render);
