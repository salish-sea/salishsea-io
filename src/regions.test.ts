import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import basemapStyle from './basemap-style.json' with { type: 'json' };
import { areaContains, areaRing, isExtent, outlineOf, type Extent } from './extents.ts';
import { DEFAULT_REGION_SLUG, REGIONS, regionBySlug, regionsAt, salishSeaBasin } from './regions.ts';

/** Points through a box, edges included, a hundred to a side. */
const grid = ([w, s, e, n]: Extent) => Array.from({length: 101 * 101}, (_, i): [number, number] =>
  [w + (e - w) * (i % 101) / 100, s + (n - s) * Math.floor(i / 101) / 100]);

describe('regions', () => {
  test('every region covers a valid extent, or an outline within one', () => {
    for (const {slug, area, zoomExtent} of REGIONS) {
      if (area) expect(isExtent(Array.isArray(area) ? area : area.bounds), slug).toBe(true);
      expect(isExtent(zoomExtent), `${slug} zoom`).toBe(true);
    }
  });

  test('slugs are unique', () => {
    const slugs = REGIONS.map(r => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  test('the default slug names a real region', () => {
    expect(REGIONS.some(r => r.slug === DEFAULT_REGION_SLUG)).toBe(true);
  });

  test('exactly one region is unfiltered, and it is not the default', () => {
    const unfiltered = REGIONS.filter(r => r.area === null);
    expect(unfiltered.map(r => r.slug)).toEqual(['everywhere']);
    // A default that shows everything would make the mask meaningless on first
    // load, which is the opposite of what GH #16 asked for.
    expect(DEFAULT_REGION_SLUG).not.toBe('everywhere');
  });

  test('an unknown or missing slug falls back to the default', () => {
    // A stale or hand-edited ?r= should still render a map.
    for (const input of ['nonsense', '', null, undefined]) {
      expect(regionBySlug(input).slug).toBe(DEFAULT_REGION_SLUG);
    }
  });

  test('a known slug round-trips', () => {
    for (const region of REGIONS) {
      expect(regionBySlug(region.slug)).toBe(region);
    }
  });

  test('little of what a region frames is outside it', () => {
    // Framing wider than the filter lands you looking at shade, the map reading as mostly
    // disabled before you have touched anything (decision 023). The Salish Sea's framing is a
    // box and its filter an outline, so the box's corners reach past it, over the Olympics'
    // west side: just under 12% of the box, none of it the sea. The limit leaves room for a
    // basemap version that moves the outline a little.
    for (const {slug, area, zoomExtent} of REGIONS) {
      if (!area) continue;
      const points = grid(zoomExtent);
      const outside = points.filter(([lon, lat]) => !areaContains(area, lon, lat)).length / points.length;
      expect(outside, slug).toBeLessThan(slug === 'salish-sea' ? 0.15 : 0.0001);
    }
  });

  test('Puget Sound and the San Juans are wholly in the Salish Sea', () => {
    for (const slug of ['puget-sound', 'san-juans'] as const) {
      const inner = regionBySlug(slug).area as Extent;
      expect(grid(inner).every(([lon, lat]) => areaContains(salishSeaBasin, lon, lat)), slug).toBe(true);
      // ...and no point of the outline is in the box, so no inlet of it lies between the grid's points
      expect(areaRing(salishSeaBasin).some(([lon, lat]) => areaContains(inner, lon, lat)), slug).toBe(false);
    }
  });
});

describe("the Salish Sea's outline", () => {
  test('is the one the basemap version names', () => {
    const url = (basemapStyle.metadata as Record<string, unknown>)['salishsea:places'] as Record<string, string>;
    const hash = createHash('sha256').update(readFileSync(new URL('./salish-sea-basin.json', import.meta.url))).digest('hex').slice(0, 16);
    expect(url['basin']).toBe(`https://tiles.salishsea.io/places/places-basin-${hash}.json`);
  });

  test.each<[string, number, number]>([
    ['Haro Strait', -123.17, 48.55],
    ['Budd Inlet, at Olympia', -122.91, 47.06],
    ['Campbell River', -125.245, 50.02],
    // North of the box the region was before
    ['the head of Bute Inlet', -124.87, 50.90],
    // The mouth of the Strait of Juan de Fuca
    ['the rocks off Tatoosh Island', -124.7277, 48.3866],
    ["Cape Flattery's viewpoint", -124.7184, 48.3816],
    ['the haul-out west of Carmanah Point', -124.76033, 48.616],
    // Its north end
    ['Discovery Passage, south of Chatham Point', -125.42, 50.325],
  ])('holds %s', (_, lon, lat) => {
    expect(regionsAt(lon, lat)).toContain('salish-sea');
  });

  test.each<[string, number, number]>([
    ['Tofino', -125.905, 49.153],
    ['Barkley Sound', -125.3, 48.85],
    ['Swiftsure Bank', -125.0, 48.55],
    ['Hobuck Beach, south of Cape Flattery', -124.665, 48.34],
    ['the shore past Carmanah Point', -124.80, 48.64],
    ['Johnstone Strait', -125.6, 50.37],
    ['the Pacific off La Push', -124.7, 47.9],
  ])('does not hold %s', (_, lon, lat) => {
    expect(regionsAt(lon, lat)).not.toContain('salish-sea');
  });
});

describe('an area', () => {
  // A square with a bay cut into its north side, as an outline.
  const bay = outlineOf([[0, 0], [4, 0], [4, 4], [3, 4], [3, 1], [1, 1], [1, 4], [0, 4], [0, 0]]);

  test('given as an outline is that shape, not the box round it', () => {
    expect(bay.bounds).toEqual([0, 0, 4, 4]);
    expect([[0.5, 3], [3.5, 3], [2, 0.5]].every(([lon, lat]) => areaContains(bay, lon!, lat!))).toBe(true);
    expect([[2, 3], [5, 2], [2, -1]].some(([lon, lat]) => areaContains(bay, lon!, lat!))).toBe(false);
  });

  test('given as a box includes its edges', () => {
    expect(areaContains([0, 0, 4, 4], 0, 4)).toBe(true);
    expect(areaContains([0, 0, 4, 4], 4.001, 4)).toBe(false);
  });
});
