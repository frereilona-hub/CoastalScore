// Language of the simple pages: French in the page, English in data-en and data-en-label.
const KEYS = ["coastalscore-language", "coastalscore-finder-language", "coastalscore-v2-language"];
const byId = (id) => document.getElementById(id);
let english = false;
try { english = localStorage.getItem(KEYS[0]) === "en"; } catch { /* storage is blocked: French is shown */ }
export const t = (french, inEnglish) => english ? inEnglish : french;

export function startLanguage(render = () => {}) {
  const apply = () => {
    document.documentElement.lang = english ? "en" : "fr";
    for (const node of document.querySelectorAll("[data-en]")) {
      node.dataset.fr ??= node.textContent;
      node.textContent = t(node.dataset.fr, node.dataset.en);
    }
    for (const node of document.querySelectorAll("main [lang]")) node.hidden = node.lang !== document.documentElement.lang;
    for (const [id, on] of [["langEN", english], ["langFR", !english]]) {
      byId(id).classList.toggle("active", on);
      byId(id).setAttribute("aria-pressed", String(on));
    }
    render();
  };
  for (const [id, code] of [["langEN", "en"], ["langFR", "fr"]]) byId(id).addEventListener("click", () => {
    english = code === "en";
    try { KEYS.forEach((key) => localStorage.setItem(key, code)); } catch { /* only this page changes */ }
    apply();
  });
  apply();
}
