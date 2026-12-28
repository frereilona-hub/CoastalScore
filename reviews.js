// Reviews in "My account": the person writes one, the owner of the site publishes it. Nothing is ever written in someone's place.
import { t } from "./page-language.js";
import { make } from "./v2/src/client-shared.js";

export const ROLES = { investor: ["Investisseur", "Investor"], agent: ["Agent immobilier", "Real estate agent"], buyer: ["Acheteur", "Buyer"] };
const STATES = {
  waiting: ["Votre avis est envoyé. Il sera publié après vérification.", "Your review has been sent. It will be published after a check."],
  shown: ["Votre avis est publié sur la page d’accueil.", "Your review is published on the home page."],
  refused: ["Votre avis n’a pas été publié. Vous pouvez le modifier et l’envoyer à nouveau.", "Your review was not published. You can change it and send it again."]
};
// A low score is not in this list on purpose: hiding bad reviews would mislead buyers.
const REASONS = { insult: ["Insulte ou menace", "Insult or threat"], personal: ["Données personnelles", "Personal data"], spam: ["Publicité ou faux avis", "Advertising or fake review"], unrelated: ["Sans rapport avec CoastalScore", "Not about CoastalScore"] };
export const stars = (count) => {
  const node = make("span", "stars", "★".repeat(count) + "☆".repeat(5 - count));
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", t(`${count} sur 5`, `${count} out of 5`));
  return node;
};

let owner = null, mine = null, waiting = [], message = null, drawn = null;
const host = () => document.getElementById("review");

async function call(path, body) {
  const response = await fetch("./api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function act(work) {
  try { await work(); } catch { message = ["L’envoi n’a pas marché. Vérifiez les cases, puis réessayez.", "It could not be sent. Check the fields, then try again."]; }
  draw();
}

function button(label, action, style = "") {
  const node = make("button", "btn small " + style, label);
  node.type = "button";
  node.addEventListener("click", () => act(action));
  return node;
}

function choice(id, entries, value) {
  const select = make("select", "", ...entries.map(([key, label]) => Object.assign(make("option", "", label), { value: key })));
  return Object.assign(select, { id, value });
}

function form() {
  const score = choice("reviewStars", [5, 4, 3, 2, 1].map((count) => [String(count), "★".repeat(count) + ` ${count}/5`]), String(mine?.stars || 5));
  if (!mine) { score.prepend(Object.assign(make("option", "", t("Choisir", "Choose")), { value: "" })); score.value = ""; }
  score.required = true;
  const text = Object.assign(make("textarea"), { id: "reviewText", rows: 4, minLength: 10, maxLength: 600, required: true, value: mine?.text || "" });
  const name = Object.assign(make("input"), { id: "reviewName", maxLength: 60, required: true, value: mine?.name || "", autocomplete: "given-name" });
  const role = choice("reviewRole", Object.entries(ROLES).map(([key, label]) => [key, t(...label)]), mine?.role || "investor");
  const agree = Object.assign(make("input"), { type: "checkbox", id: "reviewAgree", required: true });
  const send = make("button", "btn primary", mine ? t("Modifier mon avis", "Change my review") : t("Envoyer mon avis", "Send my review"));
  const node = make("form", "review-form",
    make("label", "", t("Votre note", "Your score"), score), make("label", "", t("Vous êtes", "You are"), role), make("label", "", t("Nom affiché", "Name shown"), name),
    make("label", "wide", t("Votre avis", "Your review"), text),
    make("label", "accept wide", agree, make("span", "", t("J’accepte que mon avis et ce nom soient publiés sur le site.", "I agree that my review and this name are published on the site."))), send);
  node.addEventListener("submit", (event) => {
    event.preventDefault();
    act(async () => {
      mine = (await call("review", { stars: Number(score.value), text: text.value, name: name.value, role: role.value, agree: agree.checked })).review;
      message = null;
    });
  });
  return node;
}

function moderation() {
  if (!waiting.length) return [make("p", "", t("Aucun avis à vérifier.", "No review to check."))];
  return [
    make("p", "sub", t("Une mauvaise note n’est pas une raison de refuser : cacher les avis négatifs est interdit.", "A low score is not a reason to refuse: hiding negative reviews is not allowed.")),
    ...waiting.map((item) => {
      const reason = choice("", [["", t("Raison du refus", "Reason for refusal")], ...Object.entries(REASONS).map(([key, label]) => [key, t(...label)])], "");
      reason.setAttribute("aria-label", t("Raison du refus", "Reason for refusal"));
      const decide = (show) => async () => {
        if (!show && !reason.value) { message = ["Choisissez d’abord la raison du refus.", "Choose the reason for refusal first."]; return; }
        await call("review-decision", { id: item.id, show, reason: reason.value });
        waiting = waiting.filter(({ id }) => id !== item.id);
        message = show ? ["Avis publié.", "Review published."] : ["Avis refusé.", "Review refused."];
      };
      return make("article", "review", stars(item.stars), make("blockquote", "", item.text), make("p", "", make("strong", "", item.name), " · ", t(...ROLES[item.role])),
        make("div", "backup-actions", button(t("Publier", "Publish"), decide(true), "primary"), reason, button(t("Refuser", "Refuse"), decide(false))));
    })];
}

function draw() {
  drawn = document.documentElement.lang;
  const status = make("p", "backup-status", message ? t(...message) : mine ? t(...STATES[mine.status]) : "");
  status.setAttribute("role", "status");
  host().replaceChildren(...(owner
    ? [make("h2", "", t("Avis à vérifier", "Reviews to check")), ...moderation(), status]
    : [make("h2", "", t("Votre avis", "Your review")), make("p", "sub", t("Bon ou mauvais, il aide les autres et nous aide à progresser.", "Good or bad, it helps others and helps us improve.")), form(), status,
      ...(mine ? [make("div", "backup-actions", button(t("Supprimer mon avis", "Delete my review"), async () => { await call("remove-review", {}); mine = null; message = ["Votre avis est supprimé.", "Your review is deleted."]; }, "danger"))] : [])]));
}

let shownFor = null;
/** Called each time the account is drawn; `user` is null when signed out. */
export async function showReviews(user) {
  host().hidden = !user;
  if (user?.email === shownFor) { if (user && drawn && drawn !== document.documentElement.lang) draw(); return; }
  shownFor = user?.email || null;
  mine = message = drawn = null;
  waiting = [];
  host().replaceChildren();
  if (!user) return;
  owner = user.owner;
  try {
    if (owner) waiting = (await call("reviews-waiting")).reviews; else mine = (await call("my-review")).review;
    draw();
    if (location.hash === "#review") host().scrollIntoView();
  } catch { host().hidden = true; }
}
