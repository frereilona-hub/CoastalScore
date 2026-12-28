// Published reviews on the home page. Without any, the page only invites people to write one.
const ROLES = { investor: ["Investisseur", "Investor"], agent: ["Agent immobilier", "Real estate agent"], buyer: ["Acheteur", "Buyer"] };
const make = (tag, className, ...children) => { const node = document.createElement(tag); node.className = className; node.append(...children); return node; };

export async function showHomeReviews() {
  if (location.hostname.endsWith(".github.io")) return;
  let data;
  try { const response = await fetch("./api/reviews"); if (!response.ok) return; data = await response.json(); } catch { return; }
  if (!data.count) return;
  const host = document.getElementById("reviews");
  const draw = () => {
    const english = document.documentElement.lang === "en", t = (french, inEnglish) => english ? inEnglish : french;
    const average = data.average.toLocaleString(english ? "en-US" : "fr-FR", { maximumFractionDigits: 1 });
    const stars = (count) => { const node = make("span", "stars", "★".repeat(count) + "☆".repeat(5 - count)); node.setAttribute("role", "img"); node.setAttribute("aria-label", t(`${count} sur 5`, `${count} out of 5`)); return node; };
    host.replaceChildren(
      make("p", "average", make("strong", "", average + " / 5"), " ", t(`sur ${data.count} avis`, data.count === 1 ? "from 1 review" : `from ${data.count} reviews`)),
      make("div", "review-list", ...data.reviews.map((item) => make("article", "review", stars(item.stars), make("blockquote", "", item.text),
        make("p", "", make("strong", "", item.name), " · ", t(...ROLES[item.role]), " · ", new Date(item.date).toLocaleDateString(english ? "en-US" : "fr-FR", { month: "long", year: "numeric" }))))),
      make("p", "footnote", t("Avis de personnes qui ont un compte CoastalScore. Les avis négatifs sont publiés aussi.", "Reviews from people who have a CoastalScore account. Negative reviews are published too.")));
  };
  draw();
  document.getElementById("avis").classList.add("has-reviews");
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ["lang"] });
}
