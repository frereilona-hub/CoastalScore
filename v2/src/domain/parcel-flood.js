/**
 * One parcel can touch several flood zones, and the pin only reads one of them.
 * This checks a few more points inside the parcel, so that a higher-risk zone is never hidden.
 */
import { pointInside } from "./parcel-pin.js";
import { parcelSize } from "./property-record.js";

const GRID = 5;

const isHigh = (value) => /^[AV]/i.test(value?.floodZone || "") || value?.sfha === "T";
// V zones have waves, A zones flood, D is undetermined.
const rank = (value) => /^V/i.test(value.floodZone) ? 4 : isHigh(value) ? 3 : /^D/i.test(value.floodZone) ? 2 : 1;

function inside(rings, x, y) {
  let result = false;
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
    if ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) / (y2 - y1) * (x2 - x1)) result = !result;
  }
  return result;
}

/** Up to `max` points spread over the parcel. Its largest piece gets the most, and the next three get one each. */
export function samplePoints(geometry, max = 8) {
  const polygons = geometry?.type === "MultiPolygon" ? geometry.coordinates : geometry?.type === "Polygon" ? [geometry.coordinates] : [];
  if (polygons.length > 1) {
    const extent = ([ring = []]) => {
      const side = (index) => Math.max(...ring.map((point) => point[index])) - Math.min(...ring.map((point) => point[index]));
      return ring.length ? side(0) * side(1) : 0;
    };
    const [main, ...others] = [...polygons].sort((a, b) => extent(b) - extent(a)).slice(0, 4).map((coordinates) => ({ type: "Polygon", coordinates }));
    return [...samplePoints(main, max - others.length), ...others.map(pointInside).filter(Boolean)];
  }
  const corners = polygons.flatMap((rings) => rings[0] || []);
  if (!corners.length) return [];
  const xs = corners.map((point) => point[0]), ys = corners.map((point) => point[1]);
  const west = Math.min(...xs), south = Math.min(...ys), width = Math.max(...xs) - west, height = Math.max(...ys) - south;
  const found = [];
  for (let row = 0; row < GRID; row++) for (let column = 0; column < GRID; column++) {
    const x = west + width * (column + 0.5) / GRID, y = south + height * (row + 0.5) / GRID;
    if (polygons.some((rings) => inside(rings, x, y))) found.push({ latitude: y, longitude: x });
  }
  if (!found.length) return [pointInside(geometry)].filter(Boolean);
  if (found.length <= max) return found;
  return Array.from({ length: max }, (_, index) => found[Math.round(index * (found.length - 1) / (max - 1))]);
}

/** Adds the zones found on the parcel, highest risk first, to the record read at the pin. */
export async function addParcelZones(record, outline, lookup) {
  if (!record?.value || record.status === "unavailable") return record;
  const parcel = outline?.features?.[0];
  // A symbol a few meters wide says nothing about the building around it.
  const points = parcelSize(parcel) >= 5 ? samplePoints(parcel.geometry) : [];
  const answers = await Promise.all(points.map((point) => lookup(point).catch(() => null)));
  const usable = answers.filter((item) => item?.value && item.status !== "unavailable").map((item) => item.value);
  const mapped = [record.value, ...usable].filter((value) => value.floodZone).sort((a, b) => rank(b) - rank(a));
  return {
    ...record,
    value: {
      ...record.value,
      parcelPoints: usable.length,
      parcelZones: [...new Set(mapped.map((value) => value.floodZone))],
      higherOnParcel: !isHigh(record.value) && mapped.some(isHigh)
    }
  };
}
