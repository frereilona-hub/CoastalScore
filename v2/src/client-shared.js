// Shared by the client pages: language, agent's name and logo, message, printing. Nothing is sent anywhere.
export const byId = (id) => document.getElementById(id);
export const AGENT_KEY = "coastalscore.agent.v1";
export const LOGO_KEY = "coastalscore.agentLogo.v1";
export const LOGO_SIZE = { width: 600, height: 240, type: "image/png" };
const LANGUAGE_KEYS = ["coastalscore-language", "coastalscore-finder-language", "coastalscore-v2-language"];
const COMMON_TEXTS = {
  agent: ["Votre nom", "Your name"], contact: ["Téléphone ou e-mail", "Phone or email"], client: ["Nom du client (facultatif)", "Client’s name (optional)"],
  note: ["Message au client (facultatif)", "Message to the client (optional)"],
  showCosts: ["Montrer les coûts", "Show costs"], showRental: ["Montrer la rentabilité locative", "Show rental return"],
  logo: ["Choisir un logo", "Choose a logo"], removeLogo: ["Retirer le logo", "Remove logo"],
  badImage: ["Cette image ne peut pas être lue. Essayez un fichier JPG ou PNG.", "This image cannot be read. Try a JPG or PNG file."],
  logoNotKept: ["Le logo est affiché, mais le navigateur n’a pas pu le garder.", "The logo is shown, but the browser could not keep it."],
  print: ["Imprimer ou enregistrer en PDF", "Print or save as PDF"],
  checks: ["À demander avant une offre", "To ask for before an offer"],
  analyze: ["Analyser un bien", "Analyze a property"]
};

export const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; /* the page still works without storage */ } };
export const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

export function make(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

export function tableRow({ label, value, note, missing }, total = false) {
  const name = make("th", "", label, ...(note ? [make("small", "", note)] : []));
  name.scope = "row";
  return make("tr", total ? "total" : "", name, make("td", missing ? "missing" : "", value));
}

/** Redraws the picture smaller, which also drops hidden data such as the place where a photo was taken. */
export async function shrink(file, width, height, type) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("empty image");
    const scale = Math.min(1, width / image.naturalWidth, height / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (type === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { src: canvas.toDataURL(type, 0.88), tall: canvas.height > canvas.width };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Connects the box at the top of a client page.
 * `texts` are the page's own words, `date` the day written under the title, `onRender(lang)` fills the sheet,
 * `beforePrint()` may wait for pictures.
 */
export function createClientTools({ texts, date, ready, onRender, beforePrint }) {
  const all = { ...COMMON_TEXTS, ...texts };
  let lang = read("coastalscore-language") || (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");
  let fileMessage = "";
  const text = (name) => all[name][lang === "fr" ? 0 : 1];

  function renderIdentity() {
    const [agent, contact, client, note] = ["agent", "contact", "client", "note"].map((id) => byId(id).value.trim());
    byId("agentCard").replaceChildren(...(agent ? [make("strong", "", agent)] : []), contact);
    const day = new Date(date).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", { day: "numeric", month: "long", year: "numeric" });
    byId("for").textContent = (client ? (lang === "fr" ? "Préparé pour " : "Prepared for ") + client + " · " : "") + day;
    byId("message").textContent = note;
    byId("message").hidden = !note;
  }

  function render() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-t]").forEach((element) => { element.textContent = text(element.dataset.t); });
    byId("langFR").setAttribute("aria-pressed", String(lang === "fr"));
    byId("langEN").setAttribute("aria-pressed", String(lang === "en"));
    byId("fileStatus").textContent = fileMessage ? text(fileMessage) : "";
    if (!ready) return;
    onRender(lang);
    renderIdentity();
  }

  function setFileMessage(name) {
    fileMessage = name;
    byId("fileStatus").textContent = name ? text(name) : "";
  }

  /** `show(picture)` receives null when the picture is removed; `keep(picture)` says whether the browser stored it. */
  function pictureField(name, { width, height, type, show, keep = () => true }) {
    const button = byId("remove" + name[0].toUpperCase() + name.slice(1));
    const display = (picture) => {
      const image = byId(name);
      if (picture) image.src = picture.src; else image.removeAttribute("src");
      image.hidden = !picture;
      button.hidden = !picture;
      show?.(picture);
    };
    byId(name + "File").addEventListener("change", async ({ target }) => {
      const [file] = target.files;
      if (!file) return;
      try {
        const picture = await shrink(file, width, height, type);
        display(picture);
        setFileMessage(keep(picture) ? "" : "logoNotKept");
      } catch { setFileMessage("badImage"); }
      target.value = ""; // the same file can be chosen again
    });
    button.addEventListener("click", () => { display(null); keep(null); setFileMessage(""); });
    return display;
  }

  const showLogo = pictureField("logo", { ...LOGO_SIZE, keep: (picture) => {
    if (picture) return write(LOGO_KEY, picture.src);
    try { localStorage.removeItem(LOGO_KEY); } catch { /* nothing was kept */ }
    return true;
  } });
  const savedLogo = read(LOGO_KEY);
  if (savedLogo?.startsWith("data:image/")) showLogo({ src: savedLogo });

  const agent = parse(read(AGENT_KEY)) || {};
  byId("agent").value = agent.name || "";
  byId("contact").value = agent.contact || "";
  for (const id of ["agent", "contact", "client", "note"]) byId(id).addEventListener("input", () => {
    write(AGENT_KEY, JSON.stringify({ name: byId("agent").value, contact: byId("contact").value }));
    renderIdentity();
  });
  for (const id of ["showCosts", "showRental"]) byId(id).addEventListener("change", render);
  byId("details").addEventListener("submit", async (event) => { event.preventDefault(); await beforePrint?.(); window.print(); });
  for (const [id, value] of [["langFR", "fr"], ["langEN", "en"]]) byId(id).addEventListener("click", () => {
    lang = value;
    LANGUAGE_KEYS.forEach((key) => write(key, value));
    render();
  });

  byId("sheet").hidden = !ready;
  byId("details").hidden = !ready;
  byId("toolsNote").hidden = !ready;
  byId("empty").hidden = ready;
  return { render, pictureField };
}
