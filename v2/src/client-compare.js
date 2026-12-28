// Client page that sets up to four saved properties side by side. Nothing is sent anywhere.
import { byId, createClientTools, make } from "./client-shared.js";
import { comparisonContent } from "./domain/client-page.js";
import { readSavedAnalyses } from "./domain/saved-property.js";

const MOST = 4; // more columns would not be readable on paper
const TEXTS = {
  back: ["← Retour à la comparaison", "← Back to the comparison"],
  title: ["Comparaison de biens", "Property comparison"],
  choose: ["Biens à montrer (4 au plus)", "Properties to show (4 at most)"],
  choiceNote: ["Les chiffres sont ceux du jour où chaque bien a été enregistré. Pour les mettre à jour, ouvrez le bien et enregistrez-le à nouveau.",
    "Figures date from the day each property was saved. To update them, open the property and save it again."],
  toolsNote: ["Ce cadre ne s’imprime pas. Votre nom, votre contact et votre logo restent dans ce navigateur ; le nom du client et le message ne sont pas gardés.",
    "This box is not printed. Your name, contact and logo stay in this browser; the client’s name and message are not kept."],
  empty: ["Enregistrez au moins deux biens avec « Enregistrer pour comparer », puis revenez ici.", "Save at least two properties with “Save for comparison”, then come back here."]
};

let saved = [];
try { saved = readSavedAnalyses(localStorage); } catch { /* storage is blocked: the page says what to do */ }
const chosen = new Set(saved.slice(-MOST).map((item) => item.id));

function render(lang) {
  const content = comparisonContent(saved.filter((item) => chosen.has(item.id)), lang, { costs: byId("showCosts").checked, rental: byId("showRental").checked });
  document.title = `${TEXTS.title[lang === "fr" ? 0 : 1]} – CoastalScore`;
  const heads = content.titles.map((title) => { const cell = make("th", "", title); cell.scope = "col"; return cell; });
  const groups = content.groups.map((group) => {
    const title = make("th", "", group.title);
    title.colSpan = heads.length + 1;
    title.scope = "rowgroup";
    return make("tbody", "", make("tr", "group", title), ...group.rows.map((row) => {
      const name = make("th", "", row.label, ...(row.note ? [make("small", "", row.note)] : []));
      name.scope = "row";
      return make("tr", row.total ? "total" : "", name, ...row.cells.map((cell) =>
        make("td", cell.high ? "high" : cell.missing ? "missing" : "", cell.value, ...(cell.note ? [make("small", "", cell.note)] : []))));
    }));
  });
  byId("compareTable").replaceChildren(make("thead", "", make("tr", "", make("td", ""), ...heads)), ...groups);
  byId("compareTable").style.setProperty("--count", heads.length);
  byId("checks").replaceChildren(...content.checks.map((item) => make("li", "", item)));
  byId("limits").textContent = content.limits;
  byId("sources").textContent = content.sources;
}

function renderChoices() {
  byId("choiceList").replaceChildren(...saved.map((item) => {
    const box = make("input");
    box.type = "checkbox";
    box.checked = chosen.has(item.id);
    // At least one stays, so that the sheet is never empty.
    box.disabled = box.checked ? chosen.size === 1 : chosen.size >= MOST;
    box.addEventListener("change", () => {
      if (box.checked) chosen.add(item.id); else chosen.delete(item.id);
      const index = [...byId("choiceList").querySelectorAll("input")].indexOf(box);
      renderChoices();
      byId("choiceList").querySelectorAll("input")[index].focus();
      tools.render();
    });
    return make("label", "", box, make("span", "", item.address));
  }));
}

const tools = createClientTools({ texts: TEXTS, date: Date.now(), ready: saved.length > 1, onRender: render });
renderChoices();
tools.render();
