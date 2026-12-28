/**
 * Property tax a buyer would pay, from official 2026 adopted rates (dollars per $1,000 of value).
 *  - Counties: Florida Department of Revenue, "Millage and Taxes Levied Report", total millage rate.
 *    It is a county average: the exact rate depends on the city and special districts.
 *  - Miami-Dade: Property Appraiser, "2026 Adopted Millage Rates", total by taxing area.
 * After a sale, Florida resets the assessed value to market value on the next January 1
 * (s. 193.1554, F.S.), so the seller's own tax bill is not a guide. Update both tables each year.
 */
export const TAX_YEAR = 2026;
export const COUNTY_RATES_URL = "https://floridarevenue.com/property/Pages/DataPortal_DataBook.aspx";
export const MIAMI_DADE_RATES_URL = "https://www.miamidadepa.gov/resources-pa/library/reports/millage/2026-adopted-millage-chart.pdf";
const MIAMI_DADE = 23;

// In the order of the state county numbers, which start at 11.
const COUNTIES = [
  ["Alachua", 20.5267],
  ["Baker", 14.5577],
  ["Bay", 12.7156],
  ["Bradford", 16.5633],
  ["Brevard", 14.5852],
  ["Broward", 19.5839],
  ["Calhoun", 15.3644],
  ["Charlotte", 15.7318],
  ["Citrus", 15.1906],
  ["Clay", 15.501],
  ["Collier", 9.7028],
  ["Columbia", 14.6512],
  ["Miami-Dade", 18.3918],
  ["DeSoto", 15.9459],
  ["Dixie", 19.0352],
  ["Duval", 17.678],
  ["Escambia", 14.0884],
  ["Flagler", 17.0992],
  ["Franklin", 10.7533],
  ["Gadsden", 15.9004],
  ["Gilchrist", 15.4391],
  ["Glades", 18.1964],
  ["Gulf", 11.7859],
  ["Hamilton", 15.3264],
  ["Hardee", 14.3135],
  ["Hendry", 16.8639],
  ["Hernando", 14.4602],
  ["Highlands", 14.443],
  ["Hillsborough", 18.8088],
  ["Holmes", 15.9902],
  ["Indian River", 14.1176],
  ["Jackson", 14.235],
  ["Jefferson", 13.7961],
  ["Lafayette", 16.2646],
  ["Lake", 15.5885],
  ["Lee", 13.917],
  ["Leon", 17.6659],
  ["Levy", 15.4735],
  ["Liberty", 15.2226],
  ["Madison", 15.2283],
  ["Manatee", 14.6372],
  ["Marion", 16.119],
  ["Martin", 15.7536],
  ["Monroe", 8.1307],
  ["Nassau", 15.8575],
  ["Okaloosa", 12.267],
  ["Okeechobee", 14.0218],
  ["Orange", 15.799],
  ["Osceola", 14.9624],
  ["Palm Beach", 17.3368],
  ["Pasco", 17.0849],
  ["Pinellas", 18.4304],
  ["Polk", 15.4539],
  ["Putnam", 18.7592],
  ["St. Johns", 13.961],
  ["St. Lucie", 21.2989],
  ["Santa Rosa", 11.7095],
  ["Sarasota", 12.5875],
  ["Seminole", 15.3133],
  ["Sumter", 11.8421],
  ["Suwannee", 15.6437],
  ["Taylor", 15.3215],
  ["Union", 16.7429],
  ["Volusia", 17.2409],
  ["Wakulla", 13.182],
  ["Walton", 8.7473],
  ["Washington", 15.0005],
];

const MIAMI_DADE_AREAS = {
  "0100": ["Miami", 19.9544],
  "0101": ["Miami (DDA)", 20.3344],
  "0200": ["Miami Beach", 18.6681],
  "0201": ["Miami Beach", 19.4045],
  "0300": ["Coral Gables", 18.1518],
  "0400": ["Hialeah", 18.6134],
  "0500": ["Miami Springs", 21.7993],
  "0600": ["North Miami", 22.1081],
  "0700": ["North Miami Beach", 21.0007],
  "0701": ["North Miami Beach", 14.9007],
  "0800": ["Opa-Locka", 23.969],
  "0900": ["South Miami", 18.9393],
  "1000": ["Homestead", 20.9001],
  "1100": ["Miami Shores", 22.6325],
  "1200": ["Bal Harbour", 17.2213],
  "1300": ["Bay Harbor Islands", 18.6029],
  "1400": ["Surfside", 18.4824],
  "1500": ["West Miami", 20.7593],
  "1600": ["Florida City", 21.4197],
  "1700": ["Biscayne Park", 24.1893],
  "1800": ["El Portal", 23.0393],
  "1900": ["Golden Beach", 22.9793],
  "2000": ["Pinecrest", 17.4923],
  "2100": ["Indian Creek", 19.9726],
  "2200": ["Medley", 18.8393],
  "2300": ["North Bay Village", 23.203],
  "2400": ["Key Biscayne", 15.4636],
  "2500": ["Sweetwater", 18.5527],
  "2600": ["Virginia Gardens", 20.2024],
  "2700": ["Hialeah Gardens", 19.6675],
  "2800": ["Aventura", 16.7154],
  "3000": ["unincorporated Miami-Dade", 16.8983],
  "3100": ["Sunny Isles Beach", 16.6407],
  "3200": ["Miami Lakes", 17.147],
  "3300": ["Palmetto Bay", 17.3393],
  "3400": ["Miami Gardens", 22.3393],
  "3500": ["Doral", 16.9487],
  "3600": ["Cutler Bay", 17.8225],
};

/** The rate that applies to a parcel, or null when its county is unknown. */
export function taxRate({ countyNumber, taxCode, parcelId } = {}) {
  const county = COUNTIES[Number(countyNumber) - 11];
  if (!county) return null;
  if (Number(countyNumber) === MIAMI_DADE) {
    // The first two digits of a Miami-Dade folio are the municipality.
    const area = MIAMI_DADE_AREAS[String(taxCode || "").trim()]
      || (/^\d{13}$/.test(String(parcelId)) ? MIAMI_DADE_AREAS[String(parcelId).slice(0, 2) + "00"] : null);
    if (area) return { place: area[0], millage: area[1], exact: true, sourceUrl: MIAMI_DADE_RATES_URL };
  }
  return { place: county[0], millage: county[1], exact: false, sourceUrl: COUNTY_RATES_URL };
}

/** Yearly tax for a buyer without homestead exemption. */
export function estimatePropertyTax(price, rate) {
  const value = Number(price);
  return rate && Number.isFinite(value) && value > 0 ? Math.round(value * rate.millage / 1000) : null;
}
