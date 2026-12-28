// Home and listings pages: opens the homes for sale in a ZIP code on the chosen listing site.
import { listingLinks } from "./v2/src/domain/listing-search.js";

document.getElementById("listingSearch").addEventListener("submit", (event) => {
  event.preventDefault();
  const zip = document.getElementById("listingZip").value.trim();
  const site = event.submitter?.value || "Zillow";
  const link = listingLinks(zip).find(([name]) => name === site);
  if (link) window.open(link[1], "_blank", "noopener");
});
