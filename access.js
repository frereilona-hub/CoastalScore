// Which tools the visitor's plan opens. The server decides, and refuses the files of closed tools; this only explains it.
const PLANS = { 1: ["Découverte", "Discovery"], 2: ["Investisseur", "Investor"], 3: ["Agent", "Agent"] };
export const DISCOVERY = 1, INVESTOR = 2, AGENT = 3;

/** 0: no plan … 3: everything. Without a server, or while nothing is on sale, everything is open. */
export async function loadAccess() {
  if (location.hostname.endsWith(".github.io")) return AGENT;
  try {
    const response = await fetch(new URL("./api/access", import.meta.url), { signal: AbortSignal.timeout(8000) });
    const { level } = response.ok ? await response.json() : {};
    return Number.isInteger(level) ? level : AGENT;
  } catch { return AGENT; }
}

/** A notice naming the plan that opens a tool, in the language of the page. */
export function lockNotice(level, french, english) {
  const [notice, title, text, link] = ["div", "strong", "p", "a"].map((tag) => document.createElement(tag));
  notice.className = "notice lock";
  link.className = "btn primary";
  link.href = new URL("./account.html?need=" + ["", "discovery", "investor", "agent"][level] + "#subscription", import.meta.url).href;
  notice.append(title, text, link);
  const write = () => {
    const inEnglish = document.documentElement.lang === "en";
    title.textContent = inEnglish ? english : french;
    text.textContent = inEnglish ? `Included in the ${PLANS[level][1]} plan${level < AGENT ? " and above" : ""}.` : `Inclus dans l’abonnement ${PLANS[level][0]}${level < AGENT ? " et au-dessus" : ""}.`;
    link.textContent = inEnglish ? "See the plans" : "Voir les abonnements";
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
