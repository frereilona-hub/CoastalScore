// "Online payment" in the account of the owner of the site: one button prepares Stripe.
import { t } from "./page-language.js";
import { make } from "./v2/src/client-shared.js";

const host = () => document.getElementById("ownerPayment");
let state = null, message = null, busy = false, shownFor = null, drawn = null;

async function call(path, body) {
  const response = await fetch("./api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function explain() {
  if (!state.key) return t("Ajoutez d’abord votre clé Stripe dans Cloudflare : Settings, Variables and Secrets, avec le nom STRIPE_SECRET_KEY et le type Secret.", "First add your Stripe key in Cloudflare: Settings, Variables and Secrets, with the name STRIPE_SECRET_KEY and the type Secret.");
  const mode = state.mode === "live" ? t("Vrais paiements. ", "Real payments. ") : t("Mode test : aucun vrai argent. ", "Test mode: no real money. ");
  if (!state.ready) return mode + t("Le bouton crée dans Stripe les trois abonnements, leurs prix et la page client.", "The button creates the three plans, their prices and the customer page in Stripe.");
  return mode + (state.open ? t("Les ventes sont ouvertes.", "Sales are open.") : t("Tout est prêt. Pour ouvrir les ventes, ajoutez dans Cloudflare la variable SALES_OPEN avec la valeur yes.", "Everything is ready. To open sales, add the variable SALES_OPEN with the value yes in Cloudflare."));
}

function draw() {
  drawn = document.documentElement.lang;
  const status = make("p", "backup-status", message ? t(...message) : "");
  status.setAttribute("role", "status");
  const button = make("button", "btn small" + (state.ready ? "" : " primary"), state.ready ? t("Mettre à jour les prix dans Stripe", "Update the prices in Stripe") : t("Préparer le paiement", "Prepare payment"));
  Object.assign(button, { type: "button", disabled: busy });
  button.addEventListener("click", async () => {
    busy = true;
    message = ["Préparation en cours…", "Preparing…"];
    draw();
    try { state = await call("prepare-payments", {}); message = ["C’est fait.", "Done."]; }
    catch { message = ["Stripe a refusé. Vérifiez la clé dans Cloudflare, puis réessayez.", "Stripe refused. Check the key in Cloudflare, then try again."]; }
    busy = false;
    draw();
  });
  host().replaceChildren(make("h2", "", t("Paiement en ligne", "Online payment")), make("p", "", explain()), ...(state.key && !state.manual ? [make("div", "backup-actions", button)] : []), status);
}

export async function showPayment(user) {
  const owner = user?.owner ? user.email : null;
  host().hidden = !owner;
  if (owner === shownFor) { if (owner && drawn && drawn !== document.documentElement.lang) draw(); return; }
  shownFor = owner;
  message = drawn = null;
  if (!owner) return;
  try { state = await call("payments"); draw(); } catch { host().hidden = true; }
}
