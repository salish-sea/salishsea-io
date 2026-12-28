import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import basemapStyle from './basemap-style.json' with { type: 'json' };
import { setCatalogCodes } from './individual-links.ts';
import { PLACE_LISTS } from './places.ts';
import { LIGHT } from './map-palette.ts';
import { IMAGE_TILES, IMAGE_TILES_MAX_ZOOM } from './profile-map.ts';
import { BASEMAP_VERSION, basemapColour, baseStyle, occurrenceProperties, REFERENCE_LAYER_IDS, SHADE_LAYER, SHADE_SOURCE, SOURCES, uncertaintyRadius } from './style.ts';
import type { Occurrence } from './types.ts';

const humpback = (extra: Partial<Occurrence> = {}) => ({
  id: 'a',
  body: null,
  certainty: null,
  direction: null,
  identifiers: [],
  taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 1, entity_id: null},
  ...extra,
}) as unknown as Occurrence;

/** The value of a paint expression for one feature, for the few operators the dots' colours use. */
function evaluate(expression: unknown, properties: Record<string, unknown>): unknown {
  if (!Array.isArray(expression)) return expression;
  const [operator, ...args] = expression as [string, ...unknown[]];
  const of = (e: unknown) => evaluate(e, properties);
  switch (operator) {
    case 'get': return properties[args[0] as string] ?? null;
    case 'boolean': return args.map(of).find(v => typeof v === 'boolean');
    case 'case':
      for (let i = 0; i + 1 < args.length; i += 2) if (of(args[i])) return of(args[i + 1]);
      return of(args.at(-1));
    case 'match': {
      const input = of(args[0]);
      for (let i = 1; i + 1 < args.length; i += 2) if (args[i] === input) return of(args[i + 1]);
      return of(args.at(-1));
    }
    default: throw new Error(`no ${operator} here yet`);
  }
}

/** What a dot layer of the light map fills and edges a feature with. */
function paintOf(layer: string, properties: Record<string, unknown>) {
  const {paint} = baseStyle().layers.find(l => l.id === layer) as {paint: Record<string, unknown>};
  return {fill: evaluate(paint['circle-color'], properties), edge: evaluate(paint['circle-stroke-color'], properties)};
}

describe('occurrenceProperties', () => {
  it('marks a dot with its taxon group, and carries no colour (decision 155)', () => {
    const properties = occurrenceProperties(humpback());
    expect(properties.mark).toBe('baleen');
    expect(JSON.stringify(properties)).not.toMatch(/#[0-9a-f]{6}|rgb/i);
  });

  it('labels only the head of a segment', () => {
    expect(occurrenceProperties(humpback()).label).toBeUndefined();
    expect(occurrenceProperties(humpback({isLast: true})).label).toBeDefined();
  });

  describe('sort: which dot is drawn above (salish-mhyi)', () => {
    const sort = (over: Partial<Occurrence>) => occurrenceProperties(humpback(over)).sort;

    it('puts the first and last dots of a drawn travel line above other dots, the last above the first', () => {
      expect(sort({})).toBe(0);
      expect(sort({isFirst: true})).toBe(1);
      expect(sort({isLast: true, segmentLength: 3})).toBe(2);
    });

    it('treats the dot of a segment of one report as neither, since no line is drawn', () => {
      expect(sort({isFirst: true, isLast: true, segmentLength: 1})).toBe(0);
    });

    it('is 0 for a sighting that belongs to no segment', () => {
      expect(sort({isLast: true})).toBe(0);
    });

    it('ranks the head of a track of several reports as an end even where no line is drawn, so the label\'s dot is not covered by another (decision 126)', () => {
      expect(sort({isLast: true, segmentLength: 4})).toBe(2);
    });
  });

  it('leaves a report whose head is drawn at its tie\'s end an ordinary dot with no label (decision 126)', () => {
    const properties = occurrenceProperties(humpback({isLast: true, headAt: [-122.4, 47.9], segmentIdentity: 'Humpback', segmentLength: 3}));
    expect(properties.head).toBe(false);
    expect(properties.label).toBeUndefined();
  });

  it('puts the track summary on a second line', () => {
    const {label} = occurrenceProperties(humpback({isLast: true, segmentIdentity: 'Humpback', segmentLength: 3, segmentSpanHours: 2}));
    expect(label?.split('\n')).toHaveLength(2);
    expect(label?.startsWith('Humpback\n')).toBe(true);
  });

  it('says a track of bouts alone was heard, not seen (salish-42ia)', () => {
    const {label} = occurrenceProperties(humpback({isLast: true, segmentIdentity: 'Biggs', segmentLength: 2, segmentSpanHours: 0.1, segmentHeardOnly: true}));
    expect(label).toBe('Biggs\nHeard 2× in under an hour');
  });

  it('marks a possible species with a question mark (decision 054) and names the identifiers', () => {
    const {label} = occurrenceProperties(humpback({isLast: true, certainty: 'possible', segmentIdentity: 'Humpback', segmentIdentifiers: ['BCY0409']}));
    expect(label).toBe('Humpback? · BCY0409');
  });

  it('adds no second ? to a name that already ends in one, and leaves out what the name says (decision 121)', () => {
    const killerWhale = (over: Partial<Occurrence>) => ({...humpback(over), taxon: {...humpback().taxon, scientific_name: 'Orcinus orca'}}) as Occurrence;
    expect(occurrenceProperties(killerWhale({isLast: true, certainty: 'possible', segmentIdentity: 'J pod?', segmentIdentifiers: ['J pod?', 'J27']})).label)
      .toBe('J pod? · J27');
    // the bout of 2026-11-20: tagged Southern Resident, titled "likely J pod"
    expect(occurrenceProperties(killerWhale({isLast: true, segmentIdentity: 'SRKW', segmentIdentifiers: ['Southern Resident']})).label).toBe('SRKW');
    expect(occurrenceProperties(killerWhale({isLast: true, segmentIdentity: 'J pod', segmentIdentifiers: ['J pod', 'Southern Resident', 'J27']})).label)
      .toBe('J pod · J27');
    expect(occurrenceProperties(killerWhale({isLast: true, segmentIdentity: 'J pod?', segmentIdentifiers: ['J pod?', 'Southern Resident']})).label)
      .toBe('J pod? · Southern Resident');
  });

  describe('identifiers after the name (decision 029, 2026-11-25)', () => {
    const killerWhale = (over: Partial<Occurrence>) => ({...humpback(over), taxon: {...humpback().taxon, scientific_name: 'Orcinus orca'}}) as Occurrence;
    const biggs = ['T100s', 'T101s', 'T37Bs', 'T46B', 'T46B1s', 'T46B2', 'T46B8', 'T49A', 'T49A7'];
    const label = (identifiers: string[]) =>
      occurrenceProperties(killerWhale({isLast: true, segmentIdentity: 'Biggs', segmentIdentifiers: identifiers})).label;
    const individual = (id: number, designation: string) => ({entity_id: `SSA:${id}`, primary_designation: designation});

    it('before the catalogue loads, lists nothing rolled up, and counts a long list', () => {
      expect(label(['T46B8', 'T49A7'])).toBe('Biggs · T46B8, T49A7');
      expect(label(biggs)).toBe('Biggs · 9 identified');
    });

    it('once it has loaded, rolls identifiers up to their topmost matrilines', () => {
      setCatalogCodes({
        designations: [
          {code: 'T46B8', individual: individual(1, 'T046B8'), matriline: 'T046'},
          {code: 'T49A7', individual: individual(2, 'T049A7'), matriline: 'T049'},
          {code: 'T65A', individual: individual(3, 'T065A'), matriline: 'T065'},
          {code: 'T46', individual: individual(4, 'T046'), matriline: 'T046'},
        ],
        groups: [
          {kind: 'matriline', designation: 'T046B2', entity_id: 'SSA:10', matriline: 'T046'},
          {kind: 'matriline', designation: 'T049A', entity_id: 'SSA:11', matriline: 'T049'},
          {kind: 'matriline', designation: 'T065', entity_id: 'SSA:12', matriline: 'T065'},
        ],
      });
      expect(label(['T46B8', 'T46B2s', 'T46'])).toBe('Biggs · T46s');
      expect(label(['T49A7', 'T49As', 'T65A?'])).toBe('Biggs · T49s, T65s?');
      expect(label(['T46B8', 'T49A7', 'T65A?'])).toBe('Biggs · 3 matrilines');
      expect(label(['T46B8', 'T49A7', 'BCX1358'])).toBe('Biggs · 3 identified');
      // the second line is as it was
      expect(occurrenceProperties(killerWhale({isLast: true, segmentIdentity: 'Biggs', segmentIdentifiers: ['T46B8'], segmentLength: 3, segmentSpanHours: 7})).label)
        .toBe('Biggs · T46s\nSeen 3× over 7h');
    });
  });

  it('draws an unconfirmed or disputed sighting as a white dot edged in its colour (decision 080)', () => {
    for (const confirmation of ['unconfirmed', 'disputed'] as const)
      for (const isLast of [undefined, true] as const)
        expect(occurrenceProperties(humpback({confirmation, isLast}))).toMatchObject(
          {unconfirmed: true, mark: 'baleen'});
    expect(occurrenceProperties(humpback({confirmation: 'confirmed'})).unconfirmed).toBe(false);
    for (const isLast of [undefined, true] as const) {
      const dot = (confirmation: 'confirmed' | 'unconfirmed') => paintOf('occurrence-dot', occurrenceProperties(humpback({confirmation, isLast})));
      expect(dot('unconfirmed')).toEqual({fill: '#ffffff', edge: 'rgba(0, 114, 178, 1)'});
      expect(dot('confirmed')).toEqual(isLast
        ? {fill: 'rgba(0, 114, 178, 0.95)', edge: '#ffffff'} : {fill: 'rgba(0, 114, 178, 0.75)', edge: 'rgba(0, 114, 178, 0.9)'});
    }
  });

  it('marks a dead animal, and says so in its label (salish-1y8)', () => {
    expect(occurrenceProperties(humpback({vitality: 'dead'})).dead).toBe(true);
    expect(occurrenceProperties(humpback({vitality: 'alive'})).dead).toBe(false);
    expect(occurrenceProperties(humpback()).dead).toBe(false);
    expect(occurrenceProperties(humpback({vitality: 'dead', isLast: true, segmentIdentity: 'Humpback'})).label).toBe('Humpback · dead');
  });

  it('draws a dead animal as a bone, never as a dot as well', () => {
    const layers = baseStyle().layers;
    const dot = layers.find(l => l.id === 'occurrence-dot') as {filter: unknown};
    const bone = layers.find(l => l.id === 'occurrence-bone') as {filter: unknown, layout: Record<string, unknown>};
    expect(dot.filter).toEqual(['!', ['boolean', ['get', 'dead'], false]]);
    expect(bone.filter).toEqual(['boolean', ['get', 'dead'], false]);
    expect(JSON.stringify(bone.layout['icon-image'])).toContain('bone-outline-');
    // a selected carcass keeps its bone, drawn over the selection's circle
    const ids = layers.map(l => l.id);
    expect(ids.indexOf('selected-bone')).toBeGreaterThan(ids.indexOf('selected-dot'));
  });

  it('turns a direction of travel into degrees clockwise from east', () => {
    expect(occurrenceProperties(humpback({direction: 'south'})).directionDeg).toBeCloseTo(90);
    expect(occurrenceProperties(humpback()).directionDeg).toBeUndefined();
  });
});

// Decision 077 draws a ring only for a source whose accuracy describes the animal's position.
// Maplify's is our own estimate for its collection (decision 124, salish-quqf.1) and is not drawn.
describe('uncertaintyRadius', () => {
  it('rings our own sightings and Orcasound detections', () => {
    expect(uncertaintyRadius({accuracy: 250, provider_slug: 'direct'})).toBe(250);
    expect(uncertaintyRadius({accuracy: 2000, provider_slug: 'orcasound'})).toBe(2000);
  });

  it('draws no ring for a Maplify report, whatever radius we state for its collection', () => {
    expect(uncertaintyRadius({accuracy: 5000, provider_slug: 'maplify'})).toBeNull();
  });

  it('draws no ring for iNaturalist, whose value describes the observer', () => {
    expect(uncertaintyRadius({accuracy: 30, provider_slug: 'inaturalist'})).toBeNull();
  });

  it('draws no ring for an iNaturalist cetacean, whatever floor we state for it (decision 124, salish-quqf.2)', () => {
    expect(uncertaintyRadius({accuracy: 6000, provider_slug: 'inaturalist'})).toBeNull();
    expect(uncertaintyRadius({accuracy: 1000, provider_slug: 'inaturalist'})).toBeNull();
  });

  it('draws none for a missing or zero radius', () => {
    expect(uncertaintyRadius({accuracy: null, provider_slug: 'direct'})).toBeNull();
    expect(uncertaintyRadius({accuracy: 0, provider_slug: 'direct'})).toBeNull();
  });
});

describe('baseStyle', () => {
  const style = baseStyle();

  // All but the shade, which lies under the basemap's flats and land (the next test).
  it('draws the basemap first and our layers on top of it', () => {
    const ours = style.layers.findIndex(layer => 'source' in layer && (SOURCES as readonly string[]).includes(layer.source));
    const basemapLayers = style.layers.filter(layer => 'source' in layer && !(SOURCES as readonly string[]).includes(layer.source) && layer.id !== SHADE_LAYER);
    expect(ours).toBeGreaterThan(0);
    expect(basemapLayers.length).toBeGreaterThan(0);
    expect(style.layers.indexOf(basemapLayers.at(-1)!)).toBeLessThan(ours);
  });

  it('draws the shade over the water and its depths, just below the flats and the land, from an image with no address', () => {
    const ids = style.layers.map(layer => layer.id);
    expect(ids[ids.indexOf(SHADE_LAYER) + 1]).toBe('drying');
    expect(ids.indexOf(SHADE_LAYER)).toBeGreaterThan(ids.indexOf('depth_bands'));
    expect(ids.indexOf('earth')).toBeGreaterThan(ids.indexOf(SHADE_LAYER));
    expect(ids.indexOf('isobaths_z10')).toBeGreaterThan(ids.indexOf(SHADE_LAYER));
    expect(style.sources[SHADE_SOURCE]).not.toHaveProperty('url');
  });

  it('fetches nothing from any host but tiles.salishsea.io, which index.html allows', () => {
    // A style may name one sprite or several; since 2026.10.8 the basemap's landmarks have their own.
    const sprites = Array.isArray(style.sprite) ? style.sprite.map(sprite => sprite.url) : [style.sprite];
    const urls = [
      style.glyphs, ...sprites,
      ...Object.values(style.sources).map(source => 'url' in source ? source.url : undefined),
    ].filter((url): url is string => typeof url === 'string');
    expect(urls.length).toBeGreaterThan(2);
    for (const url of urls) expect(url.replace(/^pmtiles:\/\//, '')).toMatch(/^https:\/\/tiles\.salishsea\.io\//);
  });

  // The basemap's own reference layers (its decisions 027, 032, 033) are hidden in its style
  // until the layer control shows them; a renamed layer would leave its row switching nothing.
  it('has every basemap layer a reference layer switches, hidden until shown', () => {
    for (const layer of ['anchorages', 'habitat', 'regions'] as const) {
      for (const id of REFERENCE_LAYER_IDS[layer]) {
        const found = style.layers.find(l => l.id === id);
        expect(found, id).toBeDefined();
        expect(found!.layout?.visibility, id).toBe('none');
      }
    }
  });

  it("colours the layer control's markers from the basemap's own paint", () => {
    for (const [layer, property] of [['anchorage_areas', 'fill-color'], ['habitat_kelp', 'fill-color'], ['habitat_eelgrass', 'fill-color']] as const)
      expect(basemapColour(LIGHT, layer, property), layer).toMatch(/^#[0-9a-f]{6}$/i);
    expect(basemapColour(LIGHT, 'no_such_layer', 'fill-color')).toBeUndefined();
  });

  it('names the basemap version it was copied from', () => {
    expect(BASEMAP_VERSION).toMatch(/^\d{4}\.\d{2}\.\d+$/);
  });

  // The profile maps, the small maps and the preview cards stitch the version's image
  // tiles; scripts/update-basemap.ts writes their URL into both places.
  it('has the pictures stitch the image tiles of the same version', () => {
    const named = (basemapStyle.metadata as Record<string, unknown>)['salishsea:images'];
    expect(named).toMatch(/^https:\/\/tiles\.salishsea\.io\/images\/[0-9a-f]{16}\/\{z\}\/\{x\}\/\{y\}\.webp$/);
    expect(IMAGE_TILES).toBe(named);
    const card = readFileSync(new URL('../infra/lib/card-renderer/basemap.ts', import.meta.url), 'utf8');
    expect(card).toContain(`export const IMAGE_TILES = '${named}';`);
    expect(card).toContain(`export const IMAGE_TILES_MAX_ZOOM = ${IMAGE_TILES_MAX_ZOOM};`);
  });

  // The search finds the places the version labels; scripts/update-basemap.ts writes their lists' URLs.
  it('has the search read the place lists of the same version', () => {
    const named = (basemapStyle.metadata as Record<string, unknown>)['salishsea:places'] as Record<string, string>;
    // A version also names its water regions' list there (from 2026.10.21), and may name its shore
    // parks' (decision 119): neither is for search, which reads these two by name.
    expect(PLACE_LISTS).toEqual([named['gazetteers'], named['osm']]);
  });
});
