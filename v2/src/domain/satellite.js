/**
 * Aerial photos for the parcel map. Miami-Dade, Broward and Palm Beach publish sharp ones;
 * the national USGS photos fill the rest of Florida, but stop at zoom 16 and look blurry on a house.
 */
const TILES = "https://tiles.arcgis.com/tiles/";
const PALM_BEACH_PHOTOS = "https://gis.pbcgov.org/image/rest/services/Aerialphotography_2025_Webmercator/ImageServer/exportImage";
const HALF_WORLD = 20037508.342789244;

export const NATIONAL_PHOTOS = {
  url: "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}",
  sharpest: 16
};

// Bounds: south, west, north, east.
export const COUNTY_PHOTOS = [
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
