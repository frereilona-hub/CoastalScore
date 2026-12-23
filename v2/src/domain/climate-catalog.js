/**
 * CoastalScore climate evidence catalog.
 * This is a source/method registry, not a claim that every feed is connected.
 */
export const CLIMATE_INDICATORS = Object.freeze([
  {
    id: "fema_nfhl_point_lookup",
    hazard: "flood",
    label: "Mapped flood-zone intersection",
    source: "FEMA National Flood Hazard Layer",
    sourceUrl: "https://hazards.fema.gov/femaportal/",
    status: "adapter_available",
    geography: "point",
    temporalScope: "effective map layer",
    purpose: "Screen a coordinate against mapped FEMA flood-hazard features.",
    limitations: [
      "Point intersection is not a parcel or building determination.",
      "A mapped zone is not a forecast of flood depth or timing."
    ]
  },
  {
    id: "nws_active_hazard_alerts",
    hazard: "operational_alerts",
    label: "Active weather alerts",
    source: "NOAA National Weather Service API",
    sourceUrl: "https://api.weather.gov/",
    status: "adapter_available",
    geography: "forecast_zone",
    temporalScope: "current",
    purpose: "Show active operational alerts in the NWS forecast zone.",
    limitations: [
      "Alerts are not a historical climate-risk measure.",
      "Forecast-zone coverage is broader than an individual parcel."
    ]
  },
  {
    id: "noaa_historical_wind_climatology",
    hazard: "wind",
    label: "Historical tropical cyclone and wind context",
    source: "NOAA National Centers for Environmental Information",
    sourceUrl: "https://www.ncei.noaa.gov/products",
    status: "planned",
    geography: "track_and_station",
    temporalScope: "historical",
    purpose: "Develop a reproducible historical wind and tropical-cyclone context layer.",
    limitations: [
      "Storm track proximity alone does not determine property-level wind damage.",
      "Dataset selection, coverage and methodology must be validated before scoring."
    ]
  },
  {
    id: "noaa_extreme_heat_climatology",
    hazard: "heat",
    label: "Extreme heat and climate normals",
    source: "NOAA National Centers for Environmental Information",
    sourceUrl: "https://www.ncei.noaa.gov/access",
    status: "planned",
    geography: "station_or_grid",
    temporalScope: "historical_and_normals",
    purpose: "Build heat indicators from documented station or gridded observations and normals.",
    limitations: [
      "Station representativeness and observation period must be disclosed.",
      "Outdoor climate indicators do not measure indoor building temperatures."
    ]
  },
  {
    id: "noaa_sea_level_rise_screening",
    hazard: "coastal",
    label: "Sea-level rise and coastal inundation screening",
    source: "NOAA Office for Coastal Management Sea Level Rise Viewer",
    sourceUrl: "https://coast.noaa.gov/slr/",
    dataUrl: "https://coast.noaa.gov/slrdata/",
    status: "research_required",
    geography: "raster_or_map_layer",
    temporalScope: "scenario_based",
    purpose: "Screen potential coastal inundation under documented sea-level scenarios.",
    limitations: [
      "NOAA describes the viewer as screening-level information, not an exact parcel boundary.",
      "Mapping does not account for every local factor such as erosion, subsidence or future construction.",
      "Scenario, vertical datum, elevation source and mapping confidence must accompany any result."
    ]
  },
  {
    id: "noaa_coastal_water_levels",
    hazard: "coastal_flooding",
    label: "Observed and historical coastal water levels",
    source: "NOAA Tides & Currents — Coastal Inundation Dashboard",
    sourceUrl: "https://tidesandcurrents.noaa.gov/inundationdb_info.html",
    status: "research_required",
    geography: "tide_station",
    temporalScope: "observed_historical_and_forecast",
    purpose: "Provide water-level context from nearby NOAA coastal stations.",
    limitations: [
      "A station is not the property; distance, datum and local hydrology matter.",
      "Station observations should not be presented as parcel-level inundation."
    ]
  }
]);

export function getClimateIndicator(id) {
  return CLIMATE_INDICATORS.find((item) => item.id === id) || null;
}
