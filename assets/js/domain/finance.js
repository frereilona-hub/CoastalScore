/**
 * Simplified unlevered rental calculations.
 * Values are assumptions unless supported by evidence elsewhere.
 */
const numberOrZero = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export function calculateRentalScenario(input = {}) {
  const purchasePrice = numberOrZero(input.purchasePrice);
  const monthlyRent = numberOrZero(input.monthlyRent);
  const vacancyRate = Math.min(1, Math.max(0, numberOrZero(input.vacancyRate)));
  const annualRent = monthlyRent * 12;
  const effectiveRent = annualRent * (1 - vacancyRate);
  const operatingCosts = {
    insurance: numberOrZero(input.annualInsurance),
    propertyTax: numberOrZero(input.annualPropertyTax),
    maintenance: numberOrZero(input.annualMaintenance),
    management: numberOrZero(input.annualManagement),
    other: numberOrZero(input.annualOther)
  };
  const totalOperatingCosts = Object.values(operatingCosts).reduce((sum, value) => sum + value, 0);
  const noi = effectiveRent - totalOperatingCosts;
  return {
    annualRent, effectiveRent, operatingCosts, totalOperatingCosts, noi,
    grossYield: purchasePrice > 0 ? annualRent / purchasePrice : null,
    simplifiedNetYield: purchasePrice > 0 ? noi / purchasePrice : null,
    limitations: [
      "Excludes acquisition and closing costs.", "Excludes financing and income taxes.",
      "Excludes capital expenditure unless entered in maintenance or other costs.",
      "Insurance and rent inputs are not verified market quotes."
    ]
  };
}

export function formatPercent(value, digits = 2) {
  return value === null || !Number.isFinite(value) ? "—" : (value * 100).toFixed(digits) + "%";
}
