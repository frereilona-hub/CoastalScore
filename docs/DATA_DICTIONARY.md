# CoastalScore — Data dictionary (initial)

## Property
| Field | Meaning |
|---|---|
| propertyId | Stable internal property identifier |
| formattedAddress | Address returned by the geocoder |
| latitude / longitude | Coordinates from the address match |
| parcelId | County parcel identifier; null until verified |
| buildingType | Residential building category |
| matchStatus | Address/parcel/building match quality |

## Evidence
| Field | Meaning |
|---|---|
| metric | Evidence topic, e.g. flood_zone |
| value / unit | Observed or entered value |
| status | verified, estimated, user_input, demo, missing, stale |
| sourceName / sourceUrl | Origin of the information |
| retrievedAt | Retrieval timestamp |
| resolution | Parcel, building, point, census tract, county, etc. |
| confidence | Explicit confidence label; never silently inferred |
| limitations | Known caveats and interpretation limits |

## Financial assumptions
Purchase price, monthly rent, vacancy rate, annual insurance, property tax, maintenance, management, other operating costs, capital expenditure and financing assumptions.

## Risk assessment
Hazard type, underlying evidence identifiers, methodology version, assessment timestamp and status. A composite score must not be produced until its methodology is documented and validated.
