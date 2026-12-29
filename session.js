// Sign-in and subscription part of "My account". It appears only where the server exists and says that accounts are open.
import { t } from "./page-language.js";
import { showPayment } from "./owner-payment.js";
import { showReviews } from "./reviews.js";
import { make } from "./v2/src/client-shared.js";

const byId = (id) => document.getElementById(id);
const PLANS = { discovery: ["Découverte", "Discovery"], investor: ["Investisseur", "Investor"], agent: ["Agent", "Agent"] };
const ERRORS = {
  bad_email: ["Cette adresse e-mail n’est pas valable.", "This email address is not valid."],
  bad_code: ["Code faux ou expiré. Vérifiez-le ou demandez-en un autre.", "Wrong or expired code. Check it or ask for another."],
  terms_needed: ["Il n’y a pas encore de compte avec cet e-mail. Acceptez les conditions pour le créer.", "There is no account with this email yet. Accept the terms to create it."],
  too_many: ["Trop d’essais. Attendez un peu, puis recommencez.", "Too many tries. Wait a little, then try again."],
  email_failed: ["L’e-mail n’a pas pu partir. Réessayez dans un moment.", "The email could not be sent. Try again in a moment."],
  signed_out: ["Vous n’êtes plus connecté. Connectez-vous à nouveau.", "You are signed out. Sign in again."],
  terms_not_accepted: ["Acceptez d’abord les conditions de vente.", "Accept the terms of sale first."],
  already_subscribed: ["Vous avez déjà un abonnement. Utilisez « Gérer mon abonnement ».", "You already have a plan. Use “Manage my subscription”."]
};
const FAILED = ["Le service ne répond pas. Réessayez dans un moment.", "The service is not answering. Try again in a moment."];

let next = null, needsTerms = false, state = null, prices = {}, email = "", step = "email", creating = true, boxes = { accepted: false, newsletter: false }, message = null, where = "signStatus", busy = false, removing = false;
const language = () => document.documentElement.lang === "en" ? "en" : "fr";
const say = (text) => { message = text; };

async function call(path, body) {
  const response = await fetch("./api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: language(), ...body }) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { code: data.error });
  return data;
}

/** One request at a time; a refusal is explained in the page. */
async function run(action) {
  if (busy) return;
  busy = true;
  say(null);
  render();
  try { await action(); }
  catch (error) {
    say(ERRORS[error.code] || FAILED);
    if (error.code === "terms_needed") creating = needsTerms = true;
    if (error.code === "signed_out") state = { ...state, user: null };
  }
  busy = false;
  render();
}

function button(french, english, action, style = "") {
  const node = make("button", "btn " + style, t(french, english));
  node.type = "button";
  node.disabled = busy;
  node.addEventListener("click", () => { where = node.closest("#subscriptionContent") ? "planStatus" : "signStatus"; run(action); });
  return node;
}

function field(id, label, options) {
  const input = Object.assign(make("input"), { id, required: true, ...options });
  return make("label", "", label, input);
}

function form(fields, label, action) {
  const send = make("button", "btn primary", label), node = make("form", "sign-form", ...fields, send);
  send.disabled = busy;
  node.addEventListener("submit", (event) => { event.preventDefault(); where = "signStatus"; const data = Object.fromEntries(fields.map((item) => [item.querySelector("input").id, item.querySelector("input").value])); run(() => action(data)); });
  return node;
}

function box(name, required, ...label) {
  const input = Object.assign(make("input"), { type: "checkbox", id: name + "Box", required, checked: boxes[name] });
  input.addEventListener("change", () => { boxes[name] = input.checked; });
  return make("label", "accept", input, make("span", "", ...label));
}

function pageLink(text, target) {
  const link = make("a", "", text);
  Object.assign(link, { href: "./legal.html#" + target, target: "_blank", rel: "noopener" });
  return link;
}

/** Never ticked beforehand: the newsletter is a choice, the terms are needed. */
const signUpBoxes = () => !creating ? [] : [
  box("accepted", true, t("J’accepte les ", "I accept the "), pageLink(t("conditions générales d’utilisation", "terms of use"), "terms"), "."),
  box("newsletter", false, t("Je veux recevoir la newsletter CoastalScore par e-mail (facultatif). Je peux l’arrêter à tout moment.", "I want to receive the CoastalScore newsletter by email (optional). I can stop it at any time."))
];

function signIn() {
  if (step === "email") return [
    make("p", "sub", creating ? t("Votre e-mail suffit, sans carte bancaire. Vous recevrez un code à 6 chiffres.", "Your email is enough, no credit card. You will receive a 6-digit code.")
      : t("Entrez votre e-mail : vous recevrez un code à 6 chiffres. Il n’y a pas de mot de passe.", "Enter your email: you will receive a 6-digit code. There is no password.")),
    form([field("signEmail", t("E-mail", "Email"), { type: "email", autocomplete: "email", maxLength: 254, value: email }), ...signUpBoxes()], t("Recevoir un code", "Get a code"), async ({ signEmail }) => {
      email = signEmail;
      await call("login", { email });
      step = "code";
      needsTerms = false;
    }),
    ...(creating ? [make("p", "sub", t("Votre e-mail sert à votre compte. ", "Your email is used for your account. "), pageLink(t("Confidentialité", "Privacy"), "privacy"))] : []),
    make("div", "backup-actions", creating ? button("J’ai déjà un compte", "I already have an account", async () => { creating = false; }) : button("Créer un compte gratuit", "Create a free account", async () => { creating = true; }))];
  return [
    make("p", "sub", t("Un code a été envoyé à ", "A code was sent to ") + email + t(". Regardez aussi dans les courriers indésirables.", ". Check your spam folder too.")),
    form([field("signCode", t("Code à 6 chiffres", "6-digit code"), { inputMode: "numeric", autocomplete: "one-time-code", maxLength: 7, pattern: "[0-9 ]{6,7}" }), ...(needsTerms ? signUpBoxes() : [])], t("Se connecter", "Sign in"), async ({ signCode }) => {
      state = await call("verify", { email, code: signCode, ...(creating ? { accepted: boxes.accepted, newsletter: boxes.newsletter } : {}) });
      step = "email";
      boxes = { accepted: false, newsletter: false };
      if (next) { location.assign(next); return; }
      await loadPrices();
    }),
    make("div", "backup-actions", button("Changer d’e-mail ou recevoir un autre code", "Change email or get another code", async () => { step = "email"; }))];
}

const day = (time) => new Date(time).toLocaleDateString(language() === "en" ? "en-US" : "fr-FR", { day: "numeric", month: "long", year: "numeric" });

const money = ({ amount, currency, interval }) => new Intl.NumberFormat(language() === "en" ? "en-US" : "fr-FR", { style: "currency", currency, minimumFractionDigits: amount % 1 ? 2 : 0 }).format(amount)
  + (interval === "year" ? t(" / an", " / year") : t(" / mois", " / month"));

function plans() {
  const available = Object.entries(prices);
  if (!state.sales || !available.length) return [make("p", "", t("Les abonnements ne sont pas encore en vente. Avec votre compte, tous les outils sont ouverts gratuitement.", "Plans are not on sale yet. With your account, every tool is open for free."))];
  const accept = Object.assign(make("input"), { type: "checkbox", id: "acceptTerms" });
  const link = make("a", "", t("conditions de vente", "terms of sale"));
  link.href = "./legal.html#sales";
  const choose = (plan) => async () => {
    if (!accept.checked) throw Object.assign(new Error(), { code: "terms_not_accepted" });
    location.assign((await call("checkout", { plan, accepted: true })).url);
  };
  return [
    make("p", "", t("L’abonnement se renouvelle automatiquement au prix indiqué, jusqu’à ce que vous l’arrêtiez. Vous pouvez l’arrêter ici à tout moment.", "The plan renews automatically at the price shown until you cancel it. You can cancel here at any time.")),
    make("label", "accept", accept, make("span", "", t("J’accepte les ", "I accept the "), link, ".")),
    make("ul", "property-list", ...Object.keys(PLANS).filter((plan) => prices[plan]).map((plan) =>
      make("li", "", make("div", "", make("strong", "", t(...PLANS[plan])), make("span", "", money(prices[plan]))), button("Choisir " + PLANS[plan][0], "Choose " + PLANS[plan][1], choose(plan), "primary small"))))];
}

function trial() {
  const { trialEnd } = state.user;
  if (!state.sales || !trialEnd) return [];
  return [trialEnd > Date.now()
    ? make("p", "plan-name", t("Essai gratuit jusqu’au ", "Free trial until ") + day(trialEnd))
    : make("p", "plan-name", t("Votre essai gratuit est terminé", "Your free trial is over"))];
}

function subscription() {
  const { user } = state;
  const manage = button("Gérer mon abonnement", "Manage my subscription", async () => { location.assign((await call("portal", {})).url); });
  if (!user.status || ["canceled", "incomplete_expired"].includes(user.status)) return [...trial(), ...plans(), ...(user.customer ? [make("div", "backup-actions", button("Voir mes factures", "See my invoices", async () => { location.assign((await call("portal", {})).url); }))] : [])];
  const end = user.periodEnd && day(user.periodEnd);
  const text = ["past_due", "unpaid", "incomplete", "paused"].includes(user.status) ? t("Le dernier paiement n’a pas abouti. Vérifiez votre carte.", "The last payment did not go through. Check your card.")
    : !end ? "" : user.ending ? t("Arrêt prévu le ", "Ends on ") + end + "." : t("Prochain renouvellement le ", "Next renewal on ") + end + ".";
  return [make("p", "plan-name", user.plan ? t(...PLANS[user.plan]) : t("Abonnement", "Subscription")), make("p", "", text), make("p", "sub", t("Carte, factures, changement et arrêt de l’abonnement se gèrent sur la page sécurisée de Stripe.", "Card, invoices, plan changes and cancellation are managed on Stripe’s secure page.")), make("div", "backup-actions", manage)];
}

function newsletterChoice() {
  const input = Object.assign(make("input"), { type: "checkbox", id: "newsletterChoice", checked: state.user.newsletter, disabled: busy });
  input.addEventListener("change", () => {
    const on = input.checked;
    where = "signStatus";
    run(async () => {
      state = { ...state, user: { ...state.user, newsletter: (await call("newsletter", { on })).newsletter } };
      say(on ? ["Vous recevrez la newsletter.", "You will receive the newsletter."] : ["Vous ne recevrez plus la newsletter.", "You will no longer receive the newsletter."]);
    });
  });
  return make("label", "accept", input, make("span", "", t("Recevoir la newsletter CoastalScore par e-mail", "Receive the CoastalScore newsletter by email")));
}

/** For the owner only: the server refuses it to anyone else. */
async function downloadEmails() {
  const { total, newsletter } = await call("subscribers");
  // A leading sign would be read as a formula by a spreadsheet.
  const cell = (value) => `"${String(value).replace(/^([=+@-])/, "'$1").replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(["email,date\r\n" + newsletter.map(({ email: address, since }) => cell(address) + "," + new Date(since).toISOString().slice(0, 10)).join("\r\n") + "\r\n"], { type: "text/csv" }));
  Object.assign(make("a"), { href: url, download: "coastalscore-newsletter.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  say([`Comptes : ${total}. Inscrits à la newsletter : ${newsletter.length}.`, `Accounts: ${total}. Newsletter subscribers: ${newsletter.length}.`]);
}

function account() {
  const leave = button("Se déconnecter", "Sign out", async () => { await call("logout", {}); state = { ...state, user: null }; });
  const remove = removing
    ? button("Oui, supprimer mon compte", "Yes, delete my account", async () => { await call("delete-account", { confirm: true }); removing = false; state = { ...state, user: null }; say(["Votre compte est supprimé.", "Your account is deleted."]); }, "danger")
    : button("Supprimer mon compte", "Delete my account", async () => { removing = true; say(["Votre compte sera supprimé et tout abonnement arrêté tout de suite, sans attendre la fin de la période payée. Vos biens enregistrés sur cet appareil restent.", "Your account will be deleted and any plan stopped right away, without waiting for the end of the paid period. Properties saved on this device stay."]); }, "danger");
  return [make("p", "", t("Connecté avec ", "Signed in as "), make("strong", "", state.user.email)), newsletterChoice(), ...(state.user.owner ? [make("div", "backup-actions", button("Télécharger les e-mails de la newsletter", "Download the newsletter emails", downloadEmails))] : []), make("div", "backup-actions", leave, remove)];
}

export function render() {
  if (!state?.accounts) return;
  const focused = document.activeElement?.id, typed = ["signCode", "signEmail"].map((id) => [id, byId(id)?.value]);
  byId("closedNotice").hidden = true;
  byId("sign").hidden = false;
  byId("signTitle").textContent = state.user ? t("Ma connexion", "My sign-in") : creating ? t("Essayer gratuitement", "Try for free") : t("Se connecter", "Sign in");
  byId("signContent").replaceChildren(...(state.user ? account() : signIn()));
  for (const [id, value] of typed) if (value && byId(id)) byId(id).value = value;
  if (!state.user) where = "signStatus";
  for (const id of ["signStatus", "planStatus"]) byId(id).textContent = message && id === where ? t(...message) : "";
  if (state.user) byId("subscriptionContent").replaceChildren(...subscription());
  if (!state.user) byId("subscriptionContent").replaceChildren(make("p", "", t("Connectez-vous pour choisir ou gérer un abonnement.", "Sign in to choose or manage a plan.")));
  if (focused && byId(focused)) byId(focused).focus();
  showPayment(state.user);
  showReviews(state.user);
}

const loadPrices = async () => { prices = state.sales ? (await call("offer")).plans : {}; };

/** The page asked for before signing up, only inside this site. */
function readNext(value) {
  try { const target = new URL(value, location.origin); return value.startsWith("/") && target.origin === location.origin && !/^\/(api|account)/.test(target.pathname) ? target.pathname + target.search + target.hash : null; } catch { return null; }
}

export async function startSession() {
  if (location.hostname.endsWith(".github.io")) return; // no server there
  try {
    state = await call("me");
    if (!state.accounts) return;
    await loadPrices().catch(() => say(FAILED));
  } catch { return; }
  next = readNext(new URLSearchParams(location.search).get("next") || "");
  if (next && state.user) { location.replace(next); return; }
  const payment = new URLSearchParams(location.search).get("payment");
  if (payment) history.replaceState(null, "", location.pathname + location.hash);
  if (payment) where = "planStatus";
  if (payment === "stopped") say(["Paiement annulé. Rien n’a été prélevé.", "Payment cancelled. Nothing was charged."]);
  const need = new URLSearchParams(location.search).get("need");
  if (Object.hasOwn(PLANS, need)) {
    where = "planStatus";
    const [french, english] = PLANS[need];
    say(state.user ? [`Cet outil demande l’abonnement ${french}.`, `This tool needs the ${english} plan.`]
      : [`Cet outil demande l’abonnement ${french}. Connectez-vous pour le choisir ou le retrouver.`, `This tool needs the ${english} plan. Sign in to choose it or get it back.`]);
  }
  render();
  if (payment === "done" && state.user) {
    // Stripe may need a few seconds to confirm.
    for (let tries = 0; tries < 5 && !state.user?.plan; tries++) {
      if (tries) await new Promise((done) => setTimeout(done, 2000));
      try { state = await call("refresh", {}); } catch { break; }
    }
    say(state.user?.plan ? ["Merci, votre abonnement est actif.", "Thank you, your plan is active."] : ["Paiement en cours de confirmation. Rechargez la page dans un moment.", "Payment being confirmed. Reload the page in a moment."]);
    render();
  }
}
