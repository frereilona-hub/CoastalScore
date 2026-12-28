// Opens or closes the tools of the home page that belong to a plan.
import { showHomeReviews } from "./home-reviews.js";
import { INVESTOR, loadAccess, lock } from "./access.js";

showHomeReviews();
const level = await loadAccess();
const open = level >= INVESTOR && await import("./compare.js").then(() => true, () => false);
if (!open) {
  lock(document.getElementById("compare"), INVESTOR, "Comparer les biens, suivre les visites et écrire vos remarques", "Compare properties, track visits and write your remarks");
  lock(document.getElementById("investment"), INVESTOR, "Simulateur de rentabilité", "Return calculator");
}
if (level < 1) lock(document.getElementById("analysis"), 1, "Analyse d’une adresse", "Address analysis");
