// Whether the visitor may open the tools. The server decides, and refuses the files of closed tools; this only explains it.
let guest = false; // not signed in, on a site where trying needs an account
export const PRO = 1;

/** 0: no plan, 1: everything. Without a server, or while nothing is on sale, everything is open. */
export async function loadAccess() {
  if (location.hostname.endsWith(".github.io")) return PRO;
  try {
    const response = await fetch(new URL("./api/access", import.meta.url), { signal: AbortSignal.timeout(8000) });
    const answer = response.ok ? await response.json() : {}, { level } = answer;
    guest = answer.guest === true;
    return Number.isInteger(level) ? level : PRO;
  } catch { return PRO; }
}

/** A notice telling how to open a tool, in the language of the page. */
export function lockNotice(french, english) {
  const [notice, title, text, link] = ["div", "strong", "p", "a"].map((tag) => document.createElement(tag));
  notice.className = "notice lock";
  link.className = "btn primary";
  link.href = new URL("./account.html?" + (guest ? "next=" + encodeURIComponent(location.pathname + location.search + location.hash) + "#sign" : "need=pro#subscription"), import.meta.url).href;
  notice.append(title, text, link);
  const write = () => {
    const inEnglish = document.documentElement.lang === "en";
    title.textContent = inEnglish ? english : french;
    text.textContent = guest ? (inEnglish ? "Create an account with your email to try it for free." : "Créez un compte avec votre e-mail pour l’essayer gratuitement.") : inEnglish ? "Included in the Pro plan." : "Inclus dans l’abonnement Pro.";
    link.textContent = guest ? (inEnglish ? "Try for free" : "Essayer gratuitement") : inEnglish ? "See the plans" : "Voir les abonnements";
  };
  write();
  new MutationObserver(write).observe(document.documentElement, { attributeFilter: ["lang"] });
  return notice;
}

/** Shows the notice in place of what an element contains. */
export function lock(element, ...notice) {
  for (const child of element.children) child.hidden = true;
  element.classList.add("locked");
  element.append(lockNotice(...notice));
}
