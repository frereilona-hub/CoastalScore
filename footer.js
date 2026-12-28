// Links at the bottom of every page, in the language of the page.
(() => {
  const root = new URL("./", document.currentScript.src).href;
  const COLUMNS = [
    [["CoastalScore", "CoastalScore"], [["#fonctions", "Fonctions", "Features"], ["#tarifs", "Tarifs", "Pricing"], ["#questions", "Questions fréquentes", "FAQ"], ["#methodology", "Méthodologie et sources", "Methodology and sources"]]],
    [["Outils", "Tools"], [["v2/", "Analyser un bien", "Analyze a property"], ["property-finder.html", "Annonces à vendre", "Homes for sale"], ["parcels.html", "Parcellaire", "Parcel map"], ["#compare", "Comparer les biens", "Compare properties"], ["#investment", "Simulations", "Simulations"], ["#analysis", "Fiche rapide FEMA", "Quick FEMA record"]]],
    [["Compte", "Account"], [["account.html", "Mon compte", "My account"], ["account.html#subscription", "Mon abonnement", "My subscription"], ["account.html#data", "Mes données", "My data"]]],
    [["Conditions", "Terms"], [["legal.html#mentions", "Mentions légales", "Legal notice"], ["legal.html#terms", "Conditions d’utilisation (CGU)", "Terms of use"], ["legal.html#sales", "Conditions de vente (CGV)", "Terms of sale"], ["legal.html#cancel", "Résiliation et remboursement", "Cancellation and refunds"], ["legal.html#privacy", "Confidentialité", "Privacy"], ["legal.html#storage", "Cookies et stockage", "Cookies and storage"], ["legal.html#disclaimer", "Limites et sources", "Limits and sources"]]]
  ];
  const host = document.getElementById("siteLinks");
  if (!host) return;
  const draw = () => {
    const english = document.documentElement.lang === "en" ? 1 : 0;
    host.setAttribute("aria-label", english ? "Site links" : "Liens du site");
    host.replaceChildren(...COLUMNS.map(([title, links]) => {
      const column = document.createElement("div"), heading = document.createElement("strong"), list = document.createElement("ul");
      heading.textContent = title[english];
      list.append(...links.map(([target, ...labels]) => {
        const link = Object.assign(document.createElement("a"), { href: root + target, textContent: labels[english] });
        const item = document.createElement("li");
        item.append(link);
        return item;
      }));
      column.append(heading, list);
      return column;
    }));
  };
  draw();
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ["lang"] });
})();
