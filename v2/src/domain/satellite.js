/**
 * Backgrounds of the parcel map and of the analysis map: street map or aerial photos. Miami-Dade, Broward and Palm Beach publish sharp ones;
 * the national USGS photos fill the rest of Florida, but stop at zoom 16 and look blurry on a house.
 */
const TILES = "https://tiles.arcgis.com/tiles/";
const PALM_BEACH_PHOTOS = "https://gis.pbcgov.org/image/rest/services/Aerialphotography_2025_Webmercator/ImageServer/exportImage";
const HALF_WORLD = 20037508.342789244;

const NATIONAL_PHOTOS = {
  url: "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}",
  sharpest: 16
};

// Bounds: south, west, north, east.
const COUNTY_PHOTOS = [
  { url: TILES + "8Pc9XBTAsYuxx9Ny/arcgis/rest/services/MDCImagery/MapServer/tile/{z}/{y}/{x}", sharpest: 19, bounds: [25.13, -80.88, 25.98, -80.11] },
  { url: TILES + "JMAJrTsHNLrSsWf5/arcgis/rest/services/Aerials2026_V2/MapServer/tile/{z}/{y}/{x}", sharpest: 20, bounds: [25.955, -80.46, 26.335, -80.07] },
  { url: null, sharpest: 20, bounds: [26.32, -80.89, 26.972, -80.03] }
];

/** Palm Beach cuts its photos on its own grid, so each square is asked by its corners. */
export function palmBeachPhotoUrl({ x, y, z }) {
  const side = 2 * HALF_WORLD / 2 ** z, west = x * side - HALF_WORLD, north = HALF_WORLD - y * side;
  return PALM_BEACH_PHOTOS + "?" + new URLSearchParams({ bbox: [west, north - side, west + side, north].join(), bboxSR: "3857", imageSR: "3857", size: "256,256", format: "jpgpng", f: "image" });
}

/** True where the photos are sharp enough to recognize a house. */
export const hasSharpPhotos = ({ latitude, longitude }) => COUNTY_PHOTOS.some(({ bounds: [south, west, north, east] }) =>
  latitude > south && latitude < north && longitude > west && longitude < east);

/** The two backgrounds, ready to add to a Leaflet map. */
export function mapBackgrounds(L) {
  const plan = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });
  const PalmBeachPhotos = L.TileLayer.extend({ getTileUrl(coords) { return palmBeachPhotoUrl({ x: coords.x, y: coords.y, z: this._getZoomForUrl() }); } });
  const photos = L.layerGroup([NATIONAL_PHOTOS, ...COUNTY_PHOTOS].map(({ url, sharpest, bounds }) => {
    const options = { maxZoom: 20, maxNativeZoom: sharpest, attribution: "Photos: USGS, Miami-Dade, Broward, Palm Beach", ...(bounds ? { bounds: [[bounds[0], bounds[1]], [bounds[2], bounds[3]]], minZoom: 12 } : {}) };
    return url ? L.tileLayer(url, options) : new PalmBeachPhotos("", options);
  }));
  return { plan, photos };
}
