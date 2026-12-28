/**
 * Every colour the map draws with (decision 155). A feature on the map carries what it is, its
 * {@link MarkKey}, and never a colour, so that one set of data can be drawn from any palette;
 * the layers and images in style.ts look the colour up here.
 *
 * MapLibre can't read CSS's custom properties, so the animals' colours are both here and in
 * src/site.css, where the cards and lists get them, and so are the reports' of an open matriline. src/map-palette.test.ts checks that they agree.
 */
import basemap from './basemap-style.json' with { type: 'json' };
import darkBasemap from './basemap-style-dark.json' with { type: 'json' };
import type { DotKind } from './profile-map.ts';
import type { GroupKey } from './symbology.ts';
import type { Scheme } from './theme.ts';

/**
 * What a dot or a ring stands for: a kind of animal; on an open matriline, how its report
 * reached it; or `heard`, a hydrophone's hearing range, which is drawn once whatever species it
 * heard, in the grey of a travel line, because a colour of its own would claim one (decision 125).
 */
export type MarkKey = GroupKey | DotKind | 'heard';

export interface MapPalette {
  /** The basemap's style, which these colours are chosen to be seen on. */
  basemap: {layers: readonly object[]};
  /** Each kind of mark's colour, as `#RRGGBB`. */
  marks: Record<MarkKey, string>;
  /**
   * The ground a mark is drawn on: inside an unconfirmed dot (decision 080), round the head of a
   * track, a carcass's bone, a travel arrow and an open subject's dots, in a hydrophone's badge,
   * and in the form's radius handle.
   */
  inside: string;
  /** A sighting's label. Its edge is its animal's colour. */
  label: {fill: string, text: string};
  /** The travel line as `#RRGGBB`, and the casing that separates it from what it crosses. */
  track: {line: string, casing: string};
  /** Outside the region being shown, and that region's edge. */
  mask: {fill: string, edge: string};
  /** A haul-out site's diamond and name. */
  haulout: {edge: string, fill: string};
  /** Viewpoints' names. */
  siteText: string;
  /** How far the animals may have gone since their last report, and the box behind its words. */
  reach: {line: string, fill: string};
  /** What the sighting form draws: the bearing, the box behind a measurement, the radius's handle. */
  form: {bearing: string, fill: string, handleEdge: string, handleUnset: string};
  /** The halo round a picked sighting and round a point the pointer can grab. */
  halo: {fill: string, edge: string};
  /** Where the person reporting a sighting stood. */
  observer: {fill: string, edge: string};
  /** The words in the `reach` and `form` boxes. */
  noteText: string;
  /** The icons of fixed places: their plate, the ones a press opens, and viewpoints. */
  icons: {plate: string, opens: string, viewpoint: string};
  /** Two water regions side by side in the layer menu, in hues as the basemap draws them. */
  regions: {fills: readonly [string, string], edge: string};
  /** The shade on water where whales likely are (decision 148), as red, green and blue. */
  shade: readonly [number, number, number];
}

/**
 * The colours for the light map. The animals' are Okabe–Ito, chosen for separation under the
 * common forms of colour vision deficiency and for holding up against the basemap's pale ocean.
 * Killer whales are near-black because that is what a killer whale looks like.
 */
export const LIGHT: MapPalette = {
  basemap,
  marks: {
    orca: '#1a1a1a',
    baleen: '#0072B2',
    toothed: '#5B2C8D',
    dolphin: '#56B4E9',
    porpoise: '#009E73',
    seal: '#E69F00',
    sealion: '#D55E00',
    otter: '#CC79A7',
    unknown: '#6B7280',
    own: '#1976d2',
    sub_lineage: '#5c9fd6',
    members: '#8e9aab',
    heard: '#475569',
  },
  inside: '#ffffff',
  // A pale blue-grey near the water's own colour, because white glared against it (decision 029, amended 2026-12-27).
  label: {fill: 'rgba(229, 238, 244, 0.95)', text: '#111827'},
  track: {line: '#475569', casing: 'rgba(255, 255, 255, 0.9)'},
  mask: {fill: 'rgba(15, 23, 42, 0.14)', edge: 'rgba(15, 23, 42, 0.45)'},
  haulout: {edge: '#334155', fill: 'rgba(255, 255, 255, 0.85)'},
  siteText: '#000000',
  reach: {line: 'rgb(200, 0, 0)', fill: 'rgba(255, 255, 255, 0.4)'},
  form: {bearing: '#0000ff', fill: 'rgba(240, 240, 240, 0.85)', handleEdge: '#1f2937', handleUnset: 'rgba(255, 255, 255, 0.6)'},
  halo: {fill: 'rgba(255, 255, 0, 0.5)', edge: '#ffff00'},
  observer: {fill: 'rgba(51, 153, 255, 0.8)', edge: '#ffffff'},
  noteText: '#000000',
  icons: {plate: '#ffffff', opens: '#1f7893', viewpoint: '#1e2b76'},
  regions: {fills: ['hsl(200 65% 55% / 0.45)', 'hsl(337 65% 55% / 0.45)'], edge: '#1f3a5f'},
  shade: [176, 0, 0],
};

/**
 * The colours for the dark map. The animals' keep the light map's hues where the dark water allows,
 * and are as far apart for someone with a colour vision deficiency. Killer whales are near-white,
 * because near-black doesn't show, and their unconfirmed dots are dark inside.
 */
export const DARK: MapPalette = {
  basemap: darkBasemap,
  marks: {
    orca: '#f4f1e8',
    baleen: '#008eff',
    toothed: '#ceadff',
    dolphin: '#b1e5f1',
    porpoise: '#22c37d',
    seal: '#ffce24',
    sealion: '#e96a3a',
    otter: '#ff99c1',
    unknown: '#848890',
    // Brightest for the most direct, as the light map's is the darkest. A profile page's own map
    // is a picture of the light map, and keeps the light map's three.
    own: '#7cc0ff',
    sub_lineage: '#3f8fe0',
    members: '#8e9aab',
    heard: '#94a3b8',
  },
  inside: '#0b1117',
  label: {fill: 'rgba(11, 17, 23, 0.92)', text: '#e5e7eb'},
  track: {line: '#94a3b8', casing: 'rgba(11, 17, 23, 0.9)'},
  mask: {fill: 'rgba(0, 0, 0, 0.45)', edge: 'rgba(148, 163, 184, 0.45)'},
  haulout: {edge: '#c3ccd6', fill: 'rgba(11, 17, 23, 0.85)'},
  siteText: '#e5e7eb',
  reach: {line: 'rgb(255, 110, 110)', fill: 'rgba(11, 17, 23, 0.6)'},
  form: {bearing: '#9db8ff', fill: 'rgba(11, 17, 23, 0.85)', handleEdge: '#e5e7eb', handleUnset: 'rgba(11, 17, 23, 0.6)'},
  halo: {fill: 'rgba(255, 255, 0, 0.5)', edge: '#ffff00'},
  observer: {fill: 'rgba(51, 153, 255, 0.8)', edge: '#ffffff'},
  noteText: '#e5e7eb',
  icons: {plate: '#0b1117', opens: '#5fc0dc', viewpoint: '#b9c4f5'},
  regions: {fills: ['hsl(200 65% 55% / 0.45)', 'hsl(337 65% 55% / 0.45)'], edge: '#9fb6d6'},
  shade: [255, 86, 70],
};

/** The map's colours when the page is light and when it is dark. */
export const PALETTES: Readonly<Record<Scheme, MapPalette>> = {light: LIGHT, dark: DARK};
