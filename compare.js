// Compare page: the analyses saved from v2/, side by side.
import { FOLLOW_UP_STATUSES, NOTE_LENGTH, readSavedAnalyses, removeAnalysis, saveFollowUp } from "./v2/src/domain/saved-property.js";
import { MAX_FILE_BYTES, backupFileName, buildBackup, mergeBackup, readBackup } from "./v2/src/domain/backup.js";

const host = document.getElementById("savedAnalyses");
const money = (value) => (value < 0 ? "−$" : "$") + Math.round(Math.abs(value)).toLocaleString("en-US");
const NAMES = { price: "prix", rent: "loyer", insurance: "assurance", tax: "taxe foncière", hoa: "charges de copropriété", inputs: "valeurs à corriger" };

function make(tag, ...children) {
  const element = document.createElement(tag);
  element.append(...children);
  return element;
}
// Each text stays in its own node so that the page can translate it.
const text = (value) => make("span", value);
const none = () => { const el = text("Non obtenu"); el.className = "table-muted"; return [el]; };

function financial(item, value) {
  if (value !== null && value !== undefined) return [value];
  const note = make("span", text("À compléter :"), " ");
  note.className = "table-muted";
  item.missing.forEach((name, index) => note.append(...(index ? [", "] : []), text(NAMES[name] || name)));
  return [note];
}

function floodCell(item) {
  if (!item.flood) return none();
  if (!item.flood.zone) return [text("Aucune zone cartographiée"), make("small", "Ce n’est pas une absence de risque.")];
  const zone = make("strong", item.flood.zone);
  if (!item.flood.high) return [zone];
  zone.className = "high";
  return [zone, make("small", item.flood.partOfParcel ? "Sur une partie de la parcelle" : "Risque particulier d’inondation")];
}

function seaCell({ seaLevel }) {
  if (!seaLevel) return none();
  if (!["water", "dry"].includes(seaLevel.result)) return [text("Carte incertaine ici")];
  return [text(seaLevel.result === "water" ? "Eau dès une hausse de" : "Pas d’eau jusqu’à une hausse de"), ` ${seaLevel.feet} ft`];
}

const STATUS_NAMES = { toVisit: "À visiter", visited: "Visité", offer: "Offre faite", bought: "Acheté", dropped: "Écarté" };

function keep(item, changes) {
  try { saveFollowUp(localStorage, item.id, changes); } catch { window.toast?.("Le stockage du navigateur est indisponible."); }
}

function statusCell(item) {
  const select = make("select", ...["", ...FOLLOW_UP_STATUSES].map((value) => {
    const option = make("option", STATUS_NAMES[value] || "À choisir");
    option.value = value;
    return option;
  }));
  select.value = item.followUp?.status || "";
  select.addEventListener("change", () => keep(item, { status: select.value }));
  return [select];
}

function noteCell(item) {
  const note = make("textarea");
  note.rows = 4;
  note.maxLength = NOTE_LENGTH;
  note.value = item.followUp?.note || "";
  note.addEventListener("input", () => keep(item, { note: note.value }));
  return [note];
}

const ROWS = [
  ["Suivi", statusCell],
  ["Mes remarques", noteCell, "Visibles par vous seul"],
  ["Zone inondable (FEMA)", floodCell],
  ["Dégâts de tempête par an, pour 100 000 $ de bâtiment", (item) => typeof item.stormLossPer100k === "number" ? [money(item.stormLossPer100k)] : none()],
  ["Altitude du sol", (item) => typeof item.elevationFt === "number" ? [item.elevationFt.toFixed(1) + " ft"] : none()],
  ["Montée des eaux (NOAA)", seaCell],
  ["Prix utilisé", (item) => item.price ? [money(item.price)] : none()],
  ["Loyer mensuel utilisé", (item) => item.monthlyRent ? [money(item.monthlyRent)] : none()],
  ["Taxe foncière utilisée", (item) => !item.tax ? none() : [money(item.tax), ...(item.estimated?.includes("tax") ? [make("small", "Estimation")] : [])]],
  ["Rendement net", (item) => financial(item, item.noiYieldPct === null ? null : item.noiYieldPct.toFixed(2) + "%")],
  ["Trésorerie annuelle après prêt", (item) => financial(item, item.cashFlow === null ? null : money(item.cashFlow))],
  ["Trésorerie en scénario défavorable", (item) => financial(item, item.stressCashFlow === null ? null : money(item.stressCashFlow))],
  ["Sources ayant répondu", (item) => [`${item.sources.usable} / ${item.sources.total}`]],
  ["Enregistré le", (item) => [new Date(item.savedAt).toLocaleDateString()]]
];

function render() {
  const items = readSavedAnalyses(localStorage);
  document.getElementById("compareClient").hidden = items.length < 2;
  document.getElementById("backupSave").disabled = !items.length;
  if (!items.length) {
    const empty = make("div", make("strong", "Aucun bien enregistré pour le moment"), "Analysez un bien, puis cliquez sur « Enregistrer pour comparer ». Vous le retrouverez ici, avec une case pour vos remarques et un menu de suivi : à visiter, visité, offre faite.");
    const start = make("a", "Analyser un premier bien");
    start.className = "btn primary";
    start.href = "./v2/";
    empty.append(make("div", start));
    empty.className = "empty-state";
    host.replaceChildren(empty);
    return;
  }
  const corner = make("th", "Bien");
  corner.scope = "col";
  const head = make("tr", corner, ...items.map((item, column) => {
    const open = make("a", "Ouvrir");
    open.className = "btn small";
    open.href = "./v2/?address=" + encodeURIComponent(item.address);
    const remove = make("button", "Supprimer");
    remove.className = "btn small";
    remove.type = "button";
    remove.addEventListener("click", () => {
      const written = readSavedAnalyses(localStorage).find((saved) => saved.id === item.id)?.followUp?.note.trim();
      const question = "Supprimer ce bien et vos remarques ?";
      if (written && !window.confirm(document.documentElement.lang === "en" ? window.COASTAL_EN[question] : question)) return;
      try { removeAnalysis(localStorage, item.id); render(); } catch { window.toast?.("Le stockage du navigateur est indisponible."); }
    });
    const actions = make("div", open, remove);
    actions.className = "cell-actions";
    const cell = make("th", make("strong", item.address), actions, ...(item.incomplete ? [make("small", "Enregistré avant la fin de l’analyse. Ouvrez-le et enregistrez-le à nouveau pour le compléter.")] : []));
    cell.scope = "col";
    cell.id = `compare-property-${column}`;
    return cell;
  }));
  const body = make("tbody", ...ROWS.map(([label, cell, hint], row) => {
    const name = make("th", label, ...(hint ? [make("small", hint)] : []));
    name.scope = "row";
    name.id = `compare-row-${row}`;
    return make("tr", name, ...items.map((item, column) => {
      const content = make("td", ...cell(item));
      content.querySelector("select,textarea")?.setAttribute("aria-labelledby", `${name.id} compare-property-${column}`);
      return content;
    }));
  }));
  const table = make("table", make("thead", head), body);
  table.className = "compare-table";
  table.style.setProperty("--count", items.length);
  const wrap = make("div", table);
  wrap.className = "table-wrap";
  wrap.tabIndex = 0;
  host.replaceChildren(wrap);
}

const status = (...parts) => document.getElementById("backupStatus").replaceChildren(...parts);

document.getElementById("backupSave").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([buildBackup(readSavedAnalyses(localStorage))], { type: "application/json" }));
  const link = make("a");
  link.href = url;
  link.download = backupFileName();
  document.body.append(link);
  link.click();
  link.remove();
  // Some phones read the file after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  status(text("Fichier prêt. Envoyez-le-vous, puis ouvrez-le ici sur l’autre appareil."));
});

document.getElementById("backupFile").addEventListener("change", async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  let items = null;
  try { if (file.size <= MAX_FILE_BYTES) items = readBackup(await file.text()); } catch { /* the message below says so */ }
  target.value = ""; // the same file can be chosen again
  if (!items) { status(text("Ce fichier n’est pas une sauvegarde CoastalScore. Rien n’a été changé.")); return; }
  try {
    const { added, updated, kept } = mergeBackup(localStorage, items);
    render();
    status(text("Biens ajoutés :"), ` ${added} · `, text("mis à jour :"), ` ${updated} · `, text("déjà à jour :"), ` ${kept}`);
  } catch { status(text("Le navigateur n’a pas pu garder ces biens. Rien n’a été changé.")); }
});

render();
// A change made in another tab must not interrupt someone who is writing here.
let waiting = false;
window.addEventListener("storage", () => { if (host.contains(document.activeElement)) waiting = true; else render(); });
host.addEventListener("focusout", ({ relatedTarget }) => { if (waiting && !host.contains(relatedTarget)) { waiting = false; render(); } });
window.addEventListener("pageshow", render);
