// The regions a reader chooses between. A module of its own because it carries the Salish Sea's
// outline, about 14 KB compressed, which a page that has no use for a region shouldn't load.
import basin from './salish-sea-basin.json' with { type: 'json' };
import { acartiaExtent, areaContains, outlineOf, pugetSoundExtent, salishSRKWExtent, sanJuansExtent, srkwExtent, type Area, type Extent } from './extents.ts';

/**
 * The Salish Sea and the land that drains to it, from the basemap (its decision 036), which
 * publishes it as one ring without holes. scripts/update-basemap.ts copies it here with the
 * version's styles, so the filter never waits on a download.
 */
export const salishSeaBasin = outlineOf(basin.features[0]!.geometry.coordinates[0]!);

/**
 * A region is the scope of the query, not just a place to look at.
 *
 * Selecting one filters the occurrences the map draws, the list shows and the
 * calendar counts, and shades the map outside itself so that empty water reads
 * as "we are not showing you anything here" rather than "nothing was seen
 * here". That distinction is the whole point — see GH #16.
 *
 * `area` is the filter — what we will show you. `zoomExtent` is the framing —
 * where the map goes. They are usually the same, and only differ where the
 * honest filter bounds make a poor viewport.
 *
 * Salish Sea is that case. Its filter is the outline of the sea and the land that drains
 * to it, and fitting the map to all of that would show mostly mountains. The framing is the
 * box #352 chose deliberately, "the water the sightings are actually in". That box is no
 * filter: it leaves out the Strait of Georgia north of 49.5 and the western Strait of Juan
 * de Fuca. Its corners reach past the outline, over the Olympics' west side, so some land is
 * shaded on load.
 *
 * Framing tighter than the filter is safe in a way the reverse is not. The
 * viewport is not a promise about what exists; the mask is. Panning outward from
 * the water should reveal more clear water before it reveals the boundary.
 */
export type RegionSlug = 'salish-sea' | 'puget-sound' | 'san-juans' | 'srkw-range' | 'everywhere';

export type Region = {
  slug: RegionSlug;
  label: string;
  /** `null` means no filter and no mask — every occurrence we hold. */
  area: Area | null;
  /** Where the map goes on selection. */
  zoomExtent: Extent;
};

/**
 * In the order the bubbles are drawn, which is the order the select they
 * replaced offered.
 */
export const REGIONS: readonly Region[] = Object.freeze([
  {slug: 'puget-sound', label: 'Puget Sound', area: pugetSoundExtent, zoomExtent: pugetSoundExtent},
  // The one region whose framing and filter differ — see the note above.
  {slug: 'salish-sea',  label: 'Salish Sea',  area: salishSeaBasin,   zoomExtent: salishSRKWExtent},
  {slug: 'san-juans',   label: 'San Juans',   area: sanJuansExtent,   zoomExtent: sanJuansExtent},
  {slug: 'srkw-range',  label: 'SRKW Range',  area: srkwExtent,       zoomExtent: srkwExtent},
  // Without this, everything between the SRKW range and where ingest actually
  // reaches (acartiaExtent) would be permanently unreachable from the UI.
  {slug: 'everywhere',  label: 'Everywhere',  area: null,             zoomExtent: acartiaExtent},
]);

export const DEFAULT_REGION_SLUG: RegionSlug = 'salish-sea';

/** The regions a point is in, "Everywhere" always among them. */
export function regionsAt(lon: number, lat: number): RegionSlug[] {
  return REGIONS.filter(({area}) => !area || areaContains(area, lon, lat)).map(r => r.slug);
}

export function regionBySlug(slug: string | null | undefined): Region {
  return REGIONS.find(r => r.slug === slug)
    ?? REGIONS.find(r => r.slug === DEFAULT_REGION_SLUG)!;
}
