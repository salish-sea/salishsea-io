/**
 * Geographic extents, `[minx, miny, maxx, maxy]` in decimal lon/lat WGS84.
 *
 * Dependency-free, a leftover of the Maplify ingest core
 * ([scripts/ingest/maplify.ts](../scripts/ingest/maplify.ts)) running under Deno, where
 * `constants.ts`'s `temporal-polyfill` import would not resolve. The ingest still imports
 * this file: its scope rule (decision 036) keeps most species only inside
 * {@link salishSeaExtent}. The regions a reader chooses between are in regions.ts.
 */
export type Extent = [number, number, number, number];

// A finite number, not a truthy one: 0 is a valid boundary (the equator, the
// prime meridian), and NaN/undefined from a malformed URL are not.
const finite = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n);

export function isExtent(input: number[]): input is Extent {
  if (input.length !== 4) return false;
  const [minx, miny, maxx, maxy] = input;
  if (!(finite(minx) && finite(miny) && finite(maxx) && finite(maxy))) return false;
  return minx < maxx && miny < maxy &&
    minx >= -180 && minx <= 180 && maxx >= -180 && maxx <= 180 &&
    miny >= -90 && miny <= 90 && maxy >= -90 && maxy <= 90;
}

/** Whether a lon/lat point lies inside (or on the edge of) an extent. */
export function extentContains([minx, miny, maxx, maxy]: Extent, lon: number, lat: number): boolean {
  return lon >= minx && lon <= maxx && lat >= miny && lat <= maxy;
}

/** A closed ring of points, its longitudes and latitudes by turns, and the box it fits in. */
export type Outline = {ring: Float64Array, bounds: Extent};

/** What a region covers: a box, or an outline (decision 022). */
export type Area = Extent | Outline;

/** An outline from a GeoJSON ring, whose last point repeats its first. */
export function outlineOf(points: readonly (readonly number[])[]): Outline {
  const lons = points.map(p => p[0]!), lats = points.map(p => p[1]!);
  return {
    ring: Float64Array.from(points.flatMap(([lon, lat]) => [lon!, lat!])),
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
  };
}

/** Whether a point is inside closed rings, by the even-odd rule over all of them. */
export function ringsContain(rings: readonly Float64Array[], lon: number, lat: number): boolean {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i]!, yi = ring[i + 1]!, xj = ring[j]!, yj = ring[j + 1]!;
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) odd = !odd;
    }
  }
  return odd;
}

/**
 * Whether a lon/lat point is in an area. Everything that asks whether something is in a region
 * asks this: the map, the list, the calendar's counts and the day in brief's (decision 022).
 */
export function areaContains(area: Area, lon: number, lat: number): boolean {
  if (Array.isArray(area)) return extentContains(area, lon, lat);
  return extentContains(area.bounds, lon, lat) && ringsContain([area.ring], lon, lat);
}

/** An area's edge as a GeoJSON ring, counterclockwise as an outer ring is. */
export function areaRing(area: Area): [number, number][] {
  if (Array.isArray(area)) {
    const [w, s, e, n] = area;
    return [[w, s], [e, s], [e, n], [w, n], [w, s]];
  }
  const {ring} = area;
  return Array.from({length: ring.length / 2}, (_, i) => [ring[2 * i]!, ring[2 * i + 1]!]);
}

/**
 * Where Maplify ingest reaches: the Acartia cooperative's boundaries, i.e. the
 * full Southern Resident range down to central California. Deliberately this
 * wide so that killer whales are consumed range-wide (decision 036); everything
 * else fetched from it is kept only inside {@link salishSeaExtent}.
 *
 * https://github.com/salish-sea/acartia/wiki/1.-Context-for-SSEMMI-&-Acartia#spatial-boundaries-related-to-acartia
 */
export const acartiaExtent: Extent = [-136, 36, -120, 54];
export const pugetSoundExtent: Extent = [-123.15, 47.04, -122.20, 48.16];
export const sanJuansExtent: Extent = [-123.25, 48.4, -122.73, 48.79];
export const srkwExtent: Extent = [-125.5, 36, -122, 54];
/**
 * The box records of anything but killer whales are kept from (decision 036). It was the map's
 * Salish Sea region too until decision 022 was amended: that is now the outline of the sea's
 * watershed (regions.ts). Neither holds the other. This box takes in Barkley Sound and the open
 * Pacific; the outline reaches past it up the Fraser, into the Cascades and up Bute Inlet.
 */
export const salishSeaExtent: Extent = [-126, 47, -122, 50.5];
export const salishSRKWExtent: Extent = [-124, 47, -122, 49.5];
