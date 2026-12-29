// Language of the simple pages: French in the page, English in data-en and data-en-label.
const KEYS = ["coastalscore-language", "coastalscore-finder-language", "coastalscore-v2-language"];
const byId = (id) => document.getElementById(id);
/** First visit: French for a browser in French, English for everyone else, because the site is about Florida. */
export function startsInEnglish() {
  let chosen = null;
  try { chosen = localStorage.getItem(KEYS[0]); } catch { /* storage is blocked: the browser decides */ }
  return chosen ? chosen === "en" : !navigator.language.toLowerCase().startsWith("fr");
}
let english = startsInEnglish();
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
