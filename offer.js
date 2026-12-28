// The only file to change to set the prices and the company details.
// A null price shows "Price to come"; an empty company field shows "To be completed before sales open".
window.COASTAL_OFFER = {
  currency: "USD",
  plans: { discovery: null, investor: null, agent: null }, // price per month, for example 29
  company: { name: "", form: "", address: "", registration: "", manager: "", email: "", phone: "", law: "" }
};
(() => {
  const { currency, plans, company } = window.COASTAL_OFFER;
  const fill = () => {
    const english = document.documentElement.lang === "en";
    for (const node of document.querySelectorAll("[data-price]")) {
      const price = plans[node.dataset.price];
      node.textContent = typeof price === "number"
        ? new Intl.NumberFormat(english ? "en-US" : "fr-FR", { style: "currency", currency, maximumFractionDigits: price % 1 ? 2 : 0 }).format(price) + (english ? " / month" : " / mois")
        : english ? "Price to come" : "Prix à venir";
    }
    for (const node of document.querySelectorAll("[data-company]")) {
      const value = company[node.dataset.company];
      const inEnglish = node.closest("[lang]")?.lang === "en";
      node.textContent = value || (inEnglish ? "To be completed before sales open" : "À compléter avant l’ouverture des ventes");
      node.classList.toggle("todo", !value);
    }
  };
  fill();
  new MutationObserver(fill).observe(document.documentElement, { attributeFilter: ["lang"] });
})();
