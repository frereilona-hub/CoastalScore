// The only file to change to set the prices and the company details.
// A null price shows "Price to come"; an empty company field shows "To be completed before sales open".
// Once company.email is filled, the "Contact us" button of the Entreprise offer appears on the home page.
window.COASTAL_OFFER = {
  currency: "USD",
  plans: { pro: 19 }, // price per month; also in server/billing.js
  company: { name: "", form: "", address: "", registration: "", manager: "", email: "", phone: "", law: "" }
};
(() => {
  const { currency, plans, company } = window.COASTAL_OFFER;
  const live = {};
  const fill = () => {
    const english = document.documentElement.lang === "en";
    for (const node of document.querySelectorAll("[data-price]")) {
      const { amount: price, money, interval } = live[node.dataset.price] || { amount: plans[node.dataset.price], money: currency, interval: "month" };
      const period = interval === "year" ? (english ? " / year" : " / an") : english ? " / month" : " / mois";
      node.textContent = typeof price === "number"
        ? new Intl.NumberFormat(english ? "en-US" : "fr-FR", { style: "currency", currency: money, currencyDisplay: "narrowSymbol", minimumFractionDigits: price % 1 ? 2 : 0 }).format(price) + period
        : english ? "Price to come" : "Prix à venir";
    }
    for (const node of document.querySelectorAll("[data-company]")) {
      const value = company[node.dataset.company];
      const inEnglish = node.closest("[lang]")?.lang === "en";
      node.textContent = value || (inEnglish ? "To be completed before sales open" : "À compléter avant l’ouverture des ventes");
      node.classList.toggle("todo", !value);
    }
  };
  for (const link of document.querySelectorAll("[data-contact]")) {
    if (company.email) link.href = "mailto:" + company.email + "?subject=" + encodeURIComponent("CoastalScore Entreprise");
    link.hidden = !company.email;
    link.nextElementSibling.hidden = Boolean(company.email);
  }
  fill();
  // On Cloudflare, the prices charged by Stripe replace the ones written above.
  if (!location.hostname.endsWith(".github.io")) fetch(new URL("api/offer", document.currentScript.src)).then((response) => response.ok ? response.json() : null).then((offer) => {
    if (offer?.accounts) document.documentElement.dataset.service = offer.sales ? "sales" : "accounts";
    for (const [plan, { amount, currency: money, interval }] of Object.entries(offer?.plans || {})) live[plan] = { amount, money, interval };
    fill();
  }).catch(() => { /* the prices above stay */ });
  new MutationObserver(fill).observe(document.documentElement, { attributeFilter: ["lang"] });
})();
