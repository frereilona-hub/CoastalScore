// The one-page summary an agent gives to a client: plain words, no invented figure.
import { buildClimateDashboard } from "./climate-dashboard.js";
import { missingFigures, propertyTitle } from "./saved-property.js";

export const CLIENT_PAGE_KEY = "coastalscore.clientPage.v1";

const dollars = (value) => (value < 0 ? "−$" : "$") + Math.round(Math.abs(value)).toLocaleString("en-US");

/** Everything the page needs, as plain data that survives storage. */
export function buildClientSnapshot({ address, record, profile = {}, coordinates, outline, evidence, inputs, scenario, examples = [], estimated = [], edited = [], priceSource = null, now = new Date() }) {
  const usable = (metric) => evidence.find((item) => item?.metric === metric && ["verified", "estimated"].includes(item.status))?.value || null;
  const coast = usable("coastal_elevation_sea_level");
  const heat = usable("fema_national_risk_index")?.heat;
  return {
    address: propertyTitle(address, record?.unit), createdAt: now.toISOString(), coordinates, outline: outline || null, profile,
    record: record ? { marketValue: record.marketValue, marketValueYear: record.marketValueYear, assessedValue: record.assessedValue,
      assessedValueYear: record.assessedValueYear, lastSale: record.lastSale, parcelId: record.parcelId, type: record.type, source: record.source } : null,
    flood: usable("fema_nfhl_point_lookup"),
    elevationFt: coast?.elevationFt ?? null, seaLevel: coast?.seaLevel ?? null,
    stormLossPer100k: buildClimateDashboard(evidence).annualLossPer100k,
    heatPerYear: heat?.eventsPerYear ?? null,
    inputs, estimated, priceSource: edited.includes("price") ? "entered" : priceSource, rentSource: edited.includes("rent") ? "entered" : "area",
    missing: scenario.ok ? missingFigures({ inputs, record, examples }) : ["inputs"],
    result: scenario.ok ? { mortgage: scenario.monthlyMortgagePayment, yieldPct: scenario.noiYieldPct, cashFlow: scenario.cashFlowAfterDebtService } : null
  };
}

function floodText(flood, t) {
  if (!flood) return null;
  const zone = String((flood.higherOnParcel ? flood.parcelZones?.[0] : flood.floodZone) || "").toUpperCase();
  if (!zone) return { value: t("Pas de zone", "No zone"), text: t("La carte FEMA n’indique aucune zone ici. Ce n’est pas une absence de risque.", "The FEMA map shows no zone here. This does not mean there is no risk.") };
  const insurance = t("Avec la plupart des prêts, l’assurance inondation est obligatoire si le bâtiment est dans cette zone.", "With most mortgages, flood insurance is required if the building is in this zone.");
  if (flood.higherOnParcel) return { value: zone, high: true, text: t(`Une partie de la parcelle est à risque élevé. Vérifiez où se trouve le bâtiment. ${insurance}`, `Part of the parcel is high risk. Check where the building stands. ${insurance}`) };
  if (/^V/.test(zone)) return { value: zone, high: true, text: t(`Risque élevé d’inondation, avec des vagues. ${insurance}`, `High flood risk, with waves. ${insurance}`) };
  if (/^A/.test(zone) || flood.sfha === "T") return { value: zone, high: true, text: t(`Risque élevé d’inondation. ${insurance}`, `High flood risk. ${insurance}`) };
  if (zone === "X" && /0\.2|shaded/i.test(flood.zoneSubtype || "")) return { value: zone, text: t("Risque modéré d’inondation.", "Moderate flood risk.") };
  if (zone === "X") return { value: zone, text: t("Risque plus faible sur la carte, mais pas nul.", "Lower mapped risk, but not zero.") };
  return { value: zone, text: t("Risque non déterminé. Vérifiez la carte officielle.", "Risk not determined. Check the official map.") };
}

/** Texts and figures ready to display, in "fr" or "en". */
export function clientContent(data, lang = "fr") {
  const t = (fr, en) => lang === "fr" ? fr : en;
  const none = t("Non obtenu", "Not retrieved");
  const { record, profile, inputs, missing } = data;
  const types = { "Single-family home": "Maison", Condo: "Appartement en copropriété", Townhouse: "Maison de ville", "Multi-family": "Immeuble de rapport", Land: "Terrain", Other: "Autre" };
  const surface = (value) => Number(value) ? Number(value).toLocaleString("en-US") + " sq ft" : null;
  const sale = record?.lastSale;

  const facts = [
    [t("Type de bien", "Property type"), t(types[profile.type] || profile.type, profile.type)],
    [t("Chambres / salles de bain", "Bedrooms / bathrooms"), profile.beds || profile.baths ? `${profile.beds || "—"} / ${profile.baths || "—"}` : null],
    [t("Surface habitable", "Living area"), surface(profile.area)],
    [t("Terrain", "Lot size"), surface(profile.lot)],
    [t("Année de construction", "Year built"), profile.year],
    [t("Valeur marchande officielle", "Official market value"), record?.marketValue ? dollars(record.marketValue) + (record.marketValueYear ? ` (${record.marketValueYear})` : "") : null],
    [t("Valeur fiscale", "Assessed value"), record?.assessedValue ? dollars(record.assessedValue) + (record.assessedValueYear ? ` (${record.assessedValueYear})` : "") : null],
    [t("Dernière vente", "Last sale"), sale ? dollars(sale.price) + (sale.date ? ` (${sale.date})` : "") + (sale.severalUnits ? t(", prix pour plusieurs lots", ", price for several units") : "") : null],
    [t("Numéro de parcelle", "Parcel number"), record?.parcelId]
  ].filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));

  const sea = data.seaLevel;
  const height = typeof data.elevationFt === "number" ? data.elevationFt.toFixed(1) + " ft" : null;
  const seaText = !sea ? null
    : sea.result === "water" ? t(`La carte montre de l’eau ici si la mer monte de ${sea.feet} ft.`, `The map shows water here if the sea rises ${sea.feet} ft.`)
      : sea.result === "dry" ? t(`La carte ne montre pas d’eau ici jusqu’à ${sea.feet} ft de hausse.`, `The map shows no water here up to a ${sea.feet} ft rise.`)
        : t("La carte n’est pas claire à cet endroit.", "The map is unclear at this spot.");
  const flood = floodText(data.flood, t);
  const risks = [
    { label: t("Inondation", "Flooding"), source: "FEMA", value: flood?.value || none, text: flood?.text || "", high: Boolean(flood?.high) },
    { label: t("Altitude et montée des eaux", "Elevation and sea level"), source: "USGS · NOAA", value: height || none,
      text: seaText || t("Montée des eaux : non obtenu.", "Sea level rise: not retrieved.") },
    { label: t("Tempêtes", "Storms"), source: "FEMA", value: typeof data.stormLossPer100k === "number" ? dollars(data.stormLossPer100k) : none,
      text: typeof data.stormLossPer100k === "number" ? t("Dégâts moyens par an, pour 100 000 $ de bâtiment. Moyenne du secteur, pas du bâtiment.", "Average damage per year, per $100,000 of building. Area average, not this building.") : "" },
    { label: t("Chaleur", "Heat"), source: "FEMA", value: typeof data.heatPerYear === "number" ? data.heatPerYear.toFixed(1) : none,
      text: typeof data.heatPerYear === "number" ? t("Vagues de chaleur par an, en moyenne dans le secteur.", "Heat waves per year, area average.") : "" }
  ];

  const lacks = (name) => missing.includes(name) || missing.includes("inputs");
  const toFill = t("À compléter", "To be completed");
  const row = (label, name, value, note = "") => ({ label, value: lacks(name) ? toFill : value, note: lacks(name) ? "" : note, missing: lacks(name) });
  const monthly = (value) => dollars(Number(value) / 12);
  const priceNotes = { entered: "", market: t("valeur officielle, pas le prix demandé", "official value, not the asking price"),
    sale: t("dernière vente, pas le prix demandé", "last sale, not the asking price"), assessed: t("valeur fiscale, souvent sous le prix du marché", "assessed value, often below market") };
  const costs = [
    row(t("Mensualité du prêt", "Loan payment"), "price", dollars(data.result?.mortgage || 0),
      t(`apport ${inputs.downPaymentPct} %, taux ${inputs.interestRatePct} %, ${inputs.loanTermYears} ans`, `${inputs.downPaymentPct}% down, ${inputs.interestRatePct}% rate, ${inputs.loanTermYears} years`)),
    row(t("Taxe foncière", "Property tax"), "tax", monthly(inputs.tax), data.estimated.includes("tax") ? t("estimation", "estimate") : ""),
    row(t("Assurance", "Insurance"), "insurance", monthly(inputs.insurance)),
    ...(record?.type === "Condo" || Number(inputs.hoaMonthly) ? [row(t("Charges de copropriété (HOA)", "HOA fee"), "hoa", dollars(Number(inputs.hoaMonthly)))] : []),
    ...(Number(inputs.maintenance) ? [row(t("Entretien", "Maintenance"), "maintenance", monthly(inputs.maintenance))] : [])
  ];
  const complete = !missing.length && data.result;
  // The rent is not part of what owning costs, so an unknown rent does not hide the total.
  const total = data.result && !missing.some((name) => name !== "rent")
    ? data.result.mortgage + (Number(inputs.tax) + Number(inputs.insurance) + Number(inputs.maintenance)) / 12 + Number(inputs.hoaMonthly) : null;
  const money = {
    price: row(t("Prix utilisé", "Price used"), "price", dollars(Number(inputs.price)), priceNotes[data.priceSource] || ""),
    costs,
    total: { label: t("Total par mois", "Total per month"), value: total === null ? toFill : dollars(total), missing: total === null },
    rental: [
      row(t("Loyer mensuel", "Monthly rent"), "rent", dollars(Number(inputs.monthlyRent)), data.rentSource === "area" ? t("loyer médian du secteur", "area median rent") : ""),
      { label: t("Rendement net", "Net yield"), value: complete ? data.result.yieldPct.toFixed(2).replace("-", "−") + "%" : toFill, missing: !complete, note: complete ? t("avant prêt", "before loan") : "" },
      { label: t("Reste par an après prêt", "Left per year after loan"), value: complete ? dollars(data.result.cashFlow) : toFill, missing: !complete,
        note: complete ? t(`vacance ${Number(inputs.vacancyPct)} %, gestion ${Number(inputs.managementFeePct)} %`, `${Number(inputs.vacancyPct)}% vacancy, ${Number(inputs.managementFeePct)}% management`) : "" }
    ]
  };

  const condo = record?.type === "Condo" || profile.type === "Condo";
  const checks = [
    t("Un devis d’assurance récent (vent et inondation).", "A recent insurance quote (wind and flood)."),
    t("Le certificat d’altitude et l’historique des sinistres.", "The elevation certificate and past claims."),
    condo ? t("Les comptes de la copropriété, ses réserves et les travaux votés.", "The association’s accounts, reserves and approved works.")
      : t("L’état du toit, des ouvertures et de la structure.", "The condition of the roof, openings and structure."),
    t("La taxe foncière exacte auprès du comté.", "The exact property tax with the county.")
  ];
  return {
    title: t("Fiche du bien", "Property summary"), facts, risks, money, checks,
    noFacts: t("La fiche officielle n’a pas été obtenue pour ce logement.", "The official record was not retrieved for this home."),
    limits: t("Document d’information préparé avec CoastalScore à partir de sources publiques. Ce n’est ni une expertise, ni un devis d’assurance, ni un conseil juridique ou financier. À vérifier avant toute décision.",
      "Information sheet prepared with CoastalScore from public sources. Not an appraisal, insurance quote, legal or financial advice. Verify before any decision."),
    sources: [record?.source, "FEMA", "NOAA", "USGS", "U.S. Census"].filter(Boolean).join(" · ")
  };
}
