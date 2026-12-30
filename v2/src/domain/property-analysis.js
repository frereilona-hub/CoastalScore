/**
 * Property location analysis orchestration.
 * Address match is not user confirmation: downstream hazard lookups are blocked
 * until the map coordinate is explicitly confirmed.
 */
import { geocodeUsAddress } from "./census-geocoder.js";
import { lookupFemaPoint } from "./fema.js";
import { lookupActiveNwsAlerts } from "./nws-alerts.js";
import { assessClimateEvidence } from "./climate-assessment.js";

export async function preparePropertyLocation({
  address, censusProxyUrl, censusLookup = null, refineLocation = null, parcelLookup = null, fetchImpl = fetch
}) {
  const geocode = await geocodeUsAddress({
    address, proxyUrl: censusProxyUrl, censusLookup, refineLocation, parcelLookup, fetchImpl
  });
  return {
    status: geocode.status === "matched" ? "awaiting_coordinate_confirmation" : geocode.status,
    address: String(address || "").trim(),
    geocode,
    coordinatesConfirmed: false,
    climateEvidence: [],
    nextAction: geocode.status === "matched"
      ? "Confirm the returned map pin before requesting property hazard data."
      : "Resolve the address or configure the geocoding service before continuing."
  };
}

/** A lot clicked on the parcel map. The user still confirms the pin. */
export function pinnedLocation({ address, latitude, longitude }) {
  return {
    status: "awaiting_coordinate_confirmation", address, coordinatesConfirmed: false, climateEvidence: [],
    geocode: {
      status: "matched", matchedAddress: address, coordinates: { latitude, longitude },
      source: "Florida Department of Revenue", sourceUrl: "https://floridarevenue.com/property/Pages/DataPortal.aspx",
      matchType: "state_parcel_point", limitations: ["The pin is the spot clicked on the parcel map, not a survey. Confirm it on the map."]
    },
    nextAction: "Confirm the returned map pin before requesting property hazard data."
  };
}

export async function assessConfirmedPropertyLocation({
  preparedLocation,
  confirmed,
  femaWorkerUrl,
  nwsWorkerUrl,
  onEvidence = () => {}, // called with each record as soon as it arrives
  fetchImpl = fetch
}) {
  if (!preparedLocation || preparedLocation.geocode?.status !== "matched") {
    throw new Error("A successfully geocoded property address is required");
  }
  if (confirmed !== true) {
    throw new Error("Explicit coordinate confirmation is required before hazard lookups");
  }
  const { latitude, longitude } = preparedLocation.geocode.coordinates;
  const announce = (record) => { onEvidence(record); return record; };
  const [fema, nws] = await Promise.all([
    lookupFemaPoint({
      workerUrl: femaWorkerUrl, latitude, longitude, fetchImpl
    }).then(announce),
    lookupActiveNwsAlerts({
      latitude, longitude, workerUrl: nwsWorkerUrl, fetchImpl
    }).then(announce)
  ]);
  const climateAssessment = assessClimateEvidence([fema, nws]);
  return {
    status: climateAssessment.status,
    climateAssessment,
    address: preparedLocation.address,
    matchedAddress: preparedLocation.geocode.matchedAddress,
    coordinates: { latitude, longitude },
    coordinatesConfirmed: true,
    coordinateMethod: preparedLocation.geocode.matchType,
    geocodeSource: preparedLocation.geocode.source,
    climateEvidence: [fema, nws],
    nextAction: "Review source dates, map precision and limitations before interpreting the property."
  };
}
