/** Broward addresses, matched to the county parcels. */
import { refineParcelAddress } from "./parcel-address.js";
import { BROWARD_LAYER, BROWARD_UNITS_LAYER, nearBroward } from "./property-record.js";

const FIELDS = ["SITUS_STREET_NUMBER", "SITUS_STREET_DIRECTION", "SITUS_STREET_NAME", "SITUS_STREET_TYPE", "SITUS_STREET_POST_DIR"];

// Condo units are only in the second layer.
export const refineBrowardLocation = (geocode, fetchImpl = fetch) => refineParcelAddress(geocode, {
  near: nearBroward, layers: [BROWARD_LAYER, BROWARD_UNITS_LAYER], id: "FOLIO", pattern: /^[A-Z0-9]{12}$/, fields: FIELDS,
  source: "Broward County", sourceUrl: "https://bcpa.net/"
}, fetchImpl);
