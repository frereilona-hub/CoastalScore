// Shows one document at a time; without JavaScript they all stay visible.
import { startLanguage } from "./page-language.js";

const articles = [...document.querySelectorAll(".legal article")];
const links = [...document.querySelectorAll(".legal-menu a")];

function show(move) {
  const chosen = articles.find((article) => "#" + article.id === location.hash) || articles[0];
  for (const article of articles) article.hidden = article !== chosen;
  for (const link of links) {
    if (link.hash === "#" + chosen.id) link.setAttribute("aria-current", "true"); else link.removeAttribute("aria-current");
  }
  if (move) document.querySelector(".legal").scrollIntoView();
}
startLanguage();
show(Boolean(location.hash));
window.addEventListener("hashchange", () => show(true));
