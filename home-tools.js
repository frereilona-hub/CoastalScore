// Opens or closes the tools of the home page that belong to a plan.
import { showHomeReviews } from "./home-reviews.js";
import { PRO, loadAccess, lock } from "./access.js";

showHomeReviews();
const level = await loadAccess();
const open = level >= PRO && await import("./compare.js").then(() => true, () => false);
if (!open) {
  lock(document.getElementById("compare"), "Comparer les biens, suivre les visites et écrire vos remarques", "Compare properties, track visits and write your remarks");
  lock(document.getElementById("investment"), "Simulateur de rentabilité", "Return calculator");
}
if (level < PRO) lock(document.getElementById("analysis"), "Analyse d’une adresse", "Address analysis");
