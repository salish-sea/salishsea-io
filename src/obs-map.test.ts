// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';

// jsdom has no WebGL, so MapLibre can't make a map there. This one keeps its
// sources in a style that a lost WebGL context takes away, as MapLibre's does.
const {FakeMap, maps} = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;
  class FakeMap {
    touchZoomRotate = {disableRotation() {}};
    keyboard = {disableRotation() {}};
    /** Each source's data, or no style at all while the context is lost. */
    style: Map<string, unknown> | null = new Map();
    #listeners = new Map<string, Listener[]>();
    #container: HTMLElement;
    /** The style it was made with. */
    first: FakeMap['given'];
    constructor({container, style}: {container: HTMLElement, style: FakeMap['given']}) {
      this.#container = container;
      this.first = style;
      maps.push(this);
    }
    on(type: string, listener: Listener) {
      this.#listeners.set(type, [...this.#listeners.get(type) ?? [], listener]);
    }
    once(type: string, listener: Listener) {
      const once = (...args: unknown[]) => {
        this.#listeners.set(type, this.#listeners.get(type)!.filter(l => l !== once));
        listener(...args);
      };
      this.on(type, once);
    }
    fire(type: string, ...args: unknown[]) {
      for (const listener of this.#listeners.get(type) ?? []) listener(...args);
    }
    /** A water region under every point, in the basemap's layer; nothing in any other. */
    /** What a press finds on top, when a test sets it. */
    top: unknown = null;
    queryRenderedFeatures(_at: unknown, {layers}: {layers: string[]}) {
      if (this.top) return [this.top];
      // A kelp bed under every point, in the basemap's Habitat layers.
      if (layers.includes('habitat_kelp'))
        return [{layer: {id: 'habitat_kelp'}, sourceLayer: 'kelp', properties: {source: 'crims', species: 'bull kelp', bed: true}}];
      // And an anchorage, in its.
      if (layers.includes('anchorage_areas'))
        return [{layer: {id: 'anchorage_areas'}, sourceLayer: 'anchorages', properties: {name: "Captain's Pass Anchorage", kind: 'general'}}];
      return layers.includes('water_regions_fill')
        ? [{layer: {id: 'water_regions_fill'}, properties: {name: 'Mud Bay (Sucia Island)'}}]
        : [];
    }
    getSource(id: string) {
      const style = this.style;
      // `updateImage` is an image source's, which keeps the picture it was last given.
      return style ? {setData: (data: unknown) => style.set(id, data), updateImage: (image: unknown) => style.set(id, image)} : undefined;
    }
    getCanvasContainer() { return this.#container; }
    addControl() {}
    /** The style it was last given. */
    given: {layers: {id: string, paint?: Record<string, unknown>}[]} | null = null;
    hasImage() { return false; }
    addImage() {}
    /** A new style has no data, and can't be drawn on until it says it has loaded. */
    setStyle(style: FakeMap['given'], options: unknown) {
      if ((options as {diff?: boolean}).diff !== false) throw new Error('a diffed style keeps the old images');
      this.given = style;
      this.style = null;
    }
    /** The style asked for, or the one rebuilt after a loss, arrives. */
    styleArrives() {
      this.style = new Map();
      this.fire('style.load');
    }
    setMissingStyleImageResolver() {}
    getLayer() { return {}; }
    /** Each layer's visibility, as last set. */
    visibility = new Map<string, unknown>();
    setLayoutProperty(layer: string, _property: string, value: unknown) { this.visibility.set(layer, value); }
    setFeatureState() {}
    /** Where the map was asked to bring into view, if anywhere. */
    viewed: [number, number][] = [];
    getBounds() { return {contains: () => false}; }
    easeTo({center}: {center: [number, number]}) { this.viewed.push(center); }
    getCenter() { return {lng: -123, lat: 48.5}; }
    getZoom() { return 8; }
    getCanvas() { return document.createElement('canvas'); }
    remove() {}
    getContainer() { return this.#container; }
  }
  const maps: FakeMap[] = [];
  return {FakeMap, maps};
});
vi.mock('maplibre-gl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('maplibre-gl')>()),
  Map: FakeMap,
}));

import type { Polygon } from 'geojson';
import { areaRing, outlineOf, type Extent } from './extents.ts';
import { markFor, maskCollection, ObsMap, subjectFeatures } from './obs-map.ts';
import { salishSeaBasin } from './regions.ts';
import { DARK, LIGHT } from './map-palette.ts';
import type { ReferenceLayer } from './reference-layers.ts';
import { baseStyle, MASK_MAX_ZOOM, SHADE_LAYER, SHADE_SOURCE } from './style.ts';
import type { ShadePicture } from './shade.ts';
import { mapZoom } from './map-view.ts';
import type { Occurrence } from './types.ts';

describe('ObsMap', () => {
  it("names the water region under the pointer while the regions are shown, and not once they're hidden", async () => {
    const el = document.createElement('obs-map') as ObsMap;
    el.visibleLayers = new Set<ReferenceLayer>(['regions']);
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    const named = () => el.shadowRoot!.querySelector('.map-note')?.textContent ?? null;

    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    await el.updateComplete;
    expect(named()).toBe('Mud Bay (Sucia Island)');

    map.fire('mouseout');
    await el.updateComplete;
    expect(named()).toBeNull();

    el.visibleLayers = new Set();
    await el.updateComplete;
    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    await el.updateComplete;
    expect(named()).toBeNull();
    el.remove();
  });

  it("says what the kelp or eelgrass under the pointer or a tap is while Habitat is shown, and not once it's hidden", async () => {
    const el = document.createElement('obs-map') as ObsMap;
    el.visibleLayers = new Set<ReferenceLayer>(['habitat']);
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    const note = () => el.shadowRoot!.querySelector('.map-note')?.textContent ?? null;

    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    await el.updateComplete;
    expect(note()).toBe("Kelp bed (bull kelp), from British Columbia's coastal surveys, undated");

    map.fire('mouseout');
    await el.updateComplete;
    expect(note()).toBeNull();

    // A phone's tap on the bed.
    map.fire('click', {point: {x: 10, y: 10}});
    await el.updateComplete;
    expect(note()).toBe("Kelp bed (bull kelp), from British Columbia's coastal surveys, undated");

    el.visibleLayers = new Set();
    await el.updateComplete;
    expect(note()).toBeNull();
    el.remove();
  });

  it('says, a line each, the anchorage and the water region under the pointer while both are shown', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    el.visibleLayers = new Set<ReferenceLayer>(['anchorages', 'regions']);
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    await el.updateComplete;
    const lines = [...el.shadowRoot!.querySelectorAll('.map-note > div')].map(line => line.textContent);
    expect(lines).toEqual(["Captain's Pass Anchorage", 'Mud Bay (Sucia Island)']);
    el.remove();
  });

  it("names a haul-out site on a finger's first tap, as hovering does, and opens its page on the second", async () => {
    const el = document.createElement('obs-map') as ObsMap;
    el.visibleLayers = new Set<ReferenceLayer>(['habitat']);
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    const note = () => el.shadowRoot!.querySelector('.map-note > div')?.textContent ?? null;
    const site = {layer: {id: 'haulout-marker'}, properties: {kind: 'Haulout', id: 12, name: 'Smith Island (E. side)'}};

    // A mouse names it on hover.
    map.top = site;
    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    await el.updateComplete;
    expect(note()).toBe('Haul-out site: Smith Island (E. side)');
    map.fire('mouseout');

    // A finger's first tap names it and stays on the map; its second leaves the note for the site's page.
    map.getCanvasContainer().dispatchEvent(Object.assign(new Event('pointerdown'), {pointerType: 'touch'}));
    map.fire('click', {point: {x: 10, y: 10}});
    await el.updateComplete;
    expect(note()).toBe('Haul-out site: Smith Island (E. side)');
    // The mouse events a browser makes up after a tap don't clear it.
    map.fire('mousemove', {point: {x: 10, y: 10}, originalEvent: {buttons: 0}});
    map.fire('mouseout');
    await el.updateComplete;
    expect(note()).toBe('Haul-out site: Smith Island (E. side)');
    // jsdom won't let a test replace location.assign, so this sees only that the second tap
    // went past the note: it clears it on its way to the site's page.
    map.fire('click', {point: {x: 10, y: 10}});
    await el.updateComplete;
    expect(note()).toBeNull();
    el.remove();
  });

  it('constructs without throwing', () => {
    expect(() => document.createElement('obs-map')).not.toThrow();
  });

  it('accepts empty occurrences', () => {
    const el = document.createElement('obs-map') as ObsMap;
    expect(() => el.setOccurrences([])).not.toThrow();
  });

  it('keeps data set while the WebGL context is lost, and draws it once the style is back', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');

    // A phone takes the context back; MapLibre drops the style, sources and all.
    map.style = null;
    map.fire('webglcontextlost');
    expect(() => el.setOccurrences([])).not.toThrow();

    // Given the context back, MapLibre rebuilds the style and loads it a frame or more later.
    map.fire('webglcontextrestored');
    expect(() => el.setOccurrences([])).not.toThrow();
    map.style = new Map();
    map.fire('style.load');
    expect(map.style.get('occurrences')).toEqual({type: 'FeatureCollection', features: []});
    expect(map.style.get('travel-now')).toEqual({type: 'FeatureCollection', features: []});
    el.remove();
  });
});

describe('light and dark (decision 155)', () => {
  const page = (theme: 'light' | 'dark' | null) => {
    if (theme) document.documentElement.dataset['theme'] = theme;
    else delete document.documentElement.dataset['theme'];
    // The change is noticed in a microtask, and the element updates in another.
    return new Promise(resolve => setTimeout(resolve));
  };
  const maskOf = (style: (typeof maps)[number]['given']) => style?.layers.find(l => l.id === 'mask-fill')?.paint?.['fill-color'];
  const shown = async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    return {el, map: maps.at(-1)!};
  };
  const EMPTY = {type: 'FeatureCollection', features: []};
  afterEach(async () => {
    document.querySelectorAll('obs-map').forEach(el => el.remove());
    await page(null);
  });

  it('gives a loaded map the dark style, and draws everything on it again, once it has arrived', async () => {
    const {el, map} = await shown();
    map.fire('load');
    await page('dark');
    expect(maskOf(map.given)).toBe(DARK.mask.fill);
    // Set between the asking and the arriving, it waits.
    expect(() => el.setOccurrences([])).not.toThrow();
    map.styleArrives();
    expect(map.style!.get('occurrences')).toEqual(EMPTY);
    await page('light');
    expect(maskOf(map.given)).toBe(LIGHT.mask.fill);
  });

  it('ends in the last scheme asked for, when it changes again before the style has arrived', async () => {
    const {el, map} = await shown();
    el.setOccurrences([]);
    map.fire('load');
    await page('dark');
    await page('light');
    expect(maskOf(map.given)).toBe(DARK.mask.fill);
    map.styleArrives();
    expect(maskOf(map.given)).toBe(LIGHT.mask.fill);
    map.styleArrives();
    expect(map.style!.get('travel-now')).toEqual(EMPTY);
  });

  it('waits for the first style, and then changes it', async () => {
    const {map} = await shown();
    await page('dark');
    expect(map.given).toBeNull();
    map.fire('load');
    expect(maskOf(map.given)).toBe(DARK.mask.fill);
  });

  it('waits for a lost WebGL context, and then changes the style MapLibre brings back', async () => {
    const {el, map} = await shown();
    el.setOccurrences([]);
    map.fire('load');
    map.style = null;
    map.fire('webglcontextlost');
    await page('dark');
    expect(map.given).toBeNull();
    map.fire('webglcontextrestored');
    map.styleArrives();
    expect(maskOf(map.given)).toBe(DARK.mask.fill);
    map.styleArrives();
    expect(map.style!.get('travel-now')).toEqual(EMPTY);
  });

  it('is made in the right colours when the page changed while it was off it', async () => {
    const {el, map} = await shown();
    map.fire('load');
    el.remove();
    await page('dark');
    document.body.append(el);
    await el.updateComplete;
    const again = maps.at(-1)!;
    expect(again).not.toBe(map);
    expect(maskOf(again.first)).toBe(DARK.mask.fill);
    again.fire('load');
    expect(again.given).toBeNull();
  });
});

describe('the shade on the water (decision 148)', () => {
  const picture: ShadePicture = {
    coordinates: [[-123.2, 48.3], [-123.1, 48.3], [-123.1, 48.2], [-123.2, 48.2]],
    width: 1, height: 1, opacity: new Uint8ClampedArray([140]),
  };
  // jsdom has no ImageData.
  class FakeImageData {
    data: Uint8ClampedArray; width: number; height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data; this.width = width; this.height = height;
    }
  }
  const given = {image: new FakeImageData(new Uint8ClampedArray([...LIGHT.shade, 140]), 1, 1), coordinates: picture.coordinates};

  async function mounted() {
    vi.stubGlobal('ImageData', FakeImageData);
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    return {el, map: maps.at(-1)!};
  }

  it('gives the map the picture, at once or when the map has loaded, and hides the layer without one', async () => {
    const {el, map} = await mounted();
    el.setShade(picture);
    expect(map.style!.has(SHADE_SOURCE)).toBe(false);
    map.fire('load');
    expect(map.style!.get(SHADE_SOURCE)).toEqual(given);
    expect(map.visibility.get(SHADE_LAYER)).toBe('visible');
    el.setShade(null);
    expect(map.visibility.get(SHADE_LAYER)).toBe('none');
    el.remove();
    vi.unstubAllGlobals();
  });

  it('gives the picture again after a lost WebGL context, the newest one', async () => {
    const {el, map} = await mounted();
    map.fire('load');
    el.setShade(picture);
    map.style = null;
    map.fire('webglcontextlost');
    expect(() => el.setShade(picture)).not.toThrow();
    map.fire('webglcontextrestored');
    map.style = new Map();
    map.fire('style.load');
    expect(map.style.get(SHADE_SOURCE)).toEqual(given);
    el.remove();
    vi.unstubAllGlobals();
  });
});

describe('a track that ends in a bout (decision 126)', () => {
  const T0 = Date.parse('2026-11-08T20:00:00Z');
  const report = (id: string, minutes: number, lon: number, extra: object = {}) => ({
    id, location: {lon, lat: 47.9}, observed_at_ms: T0 + minutes * 60_000, observed_at: new Date(T0 + minutes * 60_000).toISOString(),
    taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 1, entity_id: null},
    identifiers: [], segment: 's1', vitality: null, confirmation: 'confirmed', photos: [], ...extra,
  }) as unknown as Occurrence;
  const tie: [number, number][] = [[-122.43, 47.9], [-122.41, 47.9]];
  const occurrences = [
    report('s1', 0, -122.5), report('s2', 30, -122.43),
    report('b', 60, -122.33, {provider_slug: 'orcasound', accuracy: 6000, area_m: 6000, tie}),
  ];

  it('draws the tie, the line through the sightings only, and the head at the tie\'s end', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    const collection = (id: string) => map.style!.get(id) as {features: {geometry: {coordinates: unknown}, properties: Record<string, unknown>}[]};
    expect(collection('travel-ties').features.map(f => f.geometry.coordinates)).toEqual([tie]);
    expect(collection('travel').features.map(f => f.geometry.coordinates)).toEqual([[[-122.5, 47.9], [-122.43, 47.9]]]);
    const dots = collection('occurrences').features;
    // the bout's own dot stays an ordinary one; the head is a second feature, at the tie's end, standing for the bout
    expect(dots.map(f => [f.properties['id'], f.properties['head'], f.properties['of']])).toEqual([
      ['s1', false, undefined], ['s2', false, undefined], ['b', false, undefined], ['b~head', true, 'b'],
    ]);
    expect(dots.at(-1)!.geometry.coordinates).toEqual([-122.41, 47.9]);
    expect(dots.at(-1)!.properties['label']).toContain('Seen 3×');
    el.remove();
  });

  const selected = (map: {style: Map<string, unknown> | null}) =>
    (map.style!.get('selected') as {features: {geometry: {coordinates: unknown}, properties: Record<string, unknown>}[]}).features;

  it('selects the head where it is drawn, at the tie\'s end, when its report is focused', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    el.focusedOccurrenceId = 'b';
    await el.updateComplete;
    expect(selected(map).map(f => [f.properties['id'], f.geometry.coordinates])).toEqual([['b~head', [-122.41, 47.9]]]);
    // and the map is brought to where the head is drawn, not to the hydrophone
    expect(map.viewed.at(-1)).toEqual([-122.41, 47.9]);
    el.remove();
  });

  // The rule (selectsHead in obs-map.ts): an action on the track or its label means the head mark; an action on
  // the report itself, its own dot or its own card, means its dot.
  it('a link or a reload that names the report, before the data arrives, selects the head mark', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    el.focusedOccurrenceId = 'b';
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    expect(selected(map).map(f => [f.properties['id'], f.geometry.coordinates])).toEqual([['b~head', [-122.41, 47.9]]]);
    el.remove();
  });

  it('focusing a bout from its own card selects its own dot, and the map goes to the hydrophone', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    el.focusedMark = 'dot';
    el.focusedOccurrenceId = 'b';
    await el.updateComplete;
    expect(selected(map).map(f => [f.properties['id'], f.geometry.coordinates])).toEqual([['b', [-122.33, 47.9]]]);
    expect(map.viewed.at(-1)).toEqual([-122.33, 47.9]);
    // and the track's own card (its head) then moves it to the head
    el.focusedMark = 'head';
    await el.updateComplete;
    expect(selected(map).map(f => f.properties['id'])).toEqual(['b~head']);
    el.remove();
  });

  it('resolves the mark again when a build gives the focused report a tie after it was focused', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    const noTie = occurrences.map(o => o.id === 'b' ? {...o, tie: undefined} : o);
    el.focusedOccurrenceId = 'b';
    el.setOccurrences(noTie);
    await el.updateComplete;
    expect(selected(map).map(f => f.properties['id'])).toEqual(['b']);
    el.setOccurrences(occurrences);
    expect(selected(map).map(f => f.properties['id'])).toEqual(['b~head']);
    el.remove();
  });

  it('a press says which mark it meant in the event, so a reload of the page after a press on the head comes back to the head', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    const marks: unknown[] = [];
    el.addEventListener('focus-occurrence', evt => marks.push((evt as CustomEvent).detail.mark));
    const press = (properties: object) => {
      map.top = {layer: {id: 'occurrence-dot'}, properties, geometry: {type: 'Point', coordinates: [0, 0]}};
      map.fire('click', {point: {x: 5, y: 5}});
    };
    press({id: 'b~head', of: 'b'});
    press({id: 'b'});
    expect(marks).toEqual(['head', 'dot']);
    el.remove();
  });

  it('a press on the head selects the head; a press on the bout\'s own dot, that dot', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences);
    const press = (properties: object) => {
      map.top = {layer: {id: 'occurrence-dot'}, properties, geometry: {type: 'Point', coordinates: [0, 0]}};
      map.fire('click', {point: {x: 5, y: 5}});
    };
    press({id: 'b~head', of: 'b'});
    expect(selected(map).map(f => f.properties['id'])).toEqual(['b~head']);
    press({id: 'b'});
    expect(selected(map).map(f => [f.properties['id'], f.geometry.coordinates])).toEqual([['b', [-122.33, 47.9]]]);
    el.remove();
  });

  it('draws the head on the last sighting, and no tie, when the track has none', async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(occurrences.map(o => o.id === 'b' ? {...o, tie: undefined} : o));
    expect((map.style!.get('travel-ties') as {features: unknown[]}).features).toEqual([]);
    const dots = (map.style!.get('occurrences') as {features: {properties: Record<string, unknown>}[]}).features;
    expect(dots.map(f => [f.properties['id'], f.properties['head']])).toEqual([['s1', false], ['s2', true], ['b', false]]);
    el.remove();
  });
});

describe('a track with a gap, and a track that cannot be drawn (decision 126)', () => {
  const T0 = Date.parse('2026-11-08T20:00:00Z');
  const report = (id: string, minutes: number, lon: number, segment: string, extra: object = {}) => ({
    id, location: {lon, lat: 47.9}, observed_at_ms: T0 + minutes * 60_000, observed_at: new Date(T0 + minutes * 60_000).toISOString(),
    taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 1, entity_id: null},
    identifiers: [], segment, vitality: null, confirmation: 'confirmed', photos: [], ...extra,
  }) as unknown as Occurrence;
  const open = async () => {
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    const data = (id: string) => (map.style!.get(id) as {features: {geometry: {type: string, coordinates: unknown}}[]}).features;
    return {el, map, data};
  };

  it('draws the line in pieces and an arrow for each hop that has a line, where a gap leaves one sighting alone', async () => {
    const {el, data} = await open();
    el.setOccurrences([report('a', 0, -122.5, 't'), report('b', 30, -122.45, 't', {gap: true}), report('c', 60, -122.4, 't')]);
    expect(data('travel').map(f => [f.geometry.type, f.geometry.coordinates])).toEqual([['LineString', [[-122.45, 47.9], [-122.4, 47.9]]]]);
    expect(data('travel-arrows')).toHaveLength(1);
    el.remove();
  });

  it('draws no line feature, no arrow and no error for a track of gaps only', async () => {
    const {el, data} = await open();
    const errors: unknown[] = [];
    el.addEventListener('report-error', e => errors.push(e));
    el.setOccurrences([report('a', 0, -122.5, 't'), report('b', 30, -122.45, 't', {gap: true}), report('c', 60, -122.4, 't', {gap: true})]);
    expect(data('travel')).toEqual([]);
    expect(data('travel-arrows')).toEqual([]);
    expect(errors).toEqual([]);
    el.remove();
  });

  it('reports one track that cannot be drawn and still draws the others, the rest of the day updating', async () => {
    vi.useFakeTimers();
    const {el, data} = await open();
    const errors: {detail: {message: string}}[] = [];
    el.addEventListener('report-error', e => errors.push(e as never));
    // a tie with no coordinates in it is what no rule foresaw
    const bad = [report('x1', 0, -122.5, 'bad'), report('x2', 30, -122.45, 'bad'),
      report('xb', 60, -122.3, 'bad', {provider_slug: 'orcasound', accuracy: 6000, area_m: 6000, tie: [null, null]})];
    const good = [report('g1', 0, -122.2, 'good'), report('g2', 30, -122.15, 'good')];
    el.setOccurrences([...bad, ...good]);
    // the bad track's tie fails; the good track's line and arrow, and the bad track's own line, are still drawn
    expect(data('travel').map(f => f.geometry.coordinates)).toContainEqual([[-122.2, 47.9], [-122.15, 47.9]]);
    expect(data('travel-arrows').length).toBeGreaterThanOrEqual(2);
    // every report is still a dot
    expect(data('occurrences')).toHaveLength(5);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.detail.message).toMatch(/one track/);
    // exactly one report for the track, though placing and its tie both fail, and across two redraws by the minute clock
    vi.advanceTimersByTime(120_000);
    expect(errors).toHaveLength(1);
    // new data may report it again
    el.setOccurrences([...bad, ...good]);
    expect(errors).toHaveLength(2);
    vi.useRealTimers();
    el.remove();
  });
});

describe('which mark a focus means after a press, Back or a link (decision 126)', () => {
  it('a press on a dot means the dot only for that report', () => {
    expect(markFor('b', {id: 'b', mark: 'dot'})).toBe('dot');
    // an in-app link, or Back, to another report: a report, not a mark
    expect(markFor('c', {id: 'b', mark: 'dot'})).toBe('head');
    expect(markFor('b', null)).toBe('head');
    expect(markFor(null, {id: 'b', mark: 'dot'})).toBe('head');
  });
});

describe('the out-of-region mask', () => {
  it('shows at zoom 9 and further out, and not zoomed in past it', () => {
    // Zooms as permalinks number them. MapLibre draws a layer below its maxzoom.
    const shownAt = (zoom: number) => mapZoom(zoom) < MASK_MAX_ZOOM;
    expect([7, 8.14, 9].map(shownAt)).toEqual([true, true, true]);
    expect([9.01, 12].map(shownAt)).toEqual([false, false]);
  });

  const square: Extent = [0, 0, 4, 4];
  const bay = outlineOf([[0, 0], [4, 0], [4, 4], [3, 4], [3, 1], [1, 1], [1, 4], [0, 4], [0, 0]]);
  it.each([['a box', square], ['an outline', bay], ['the Salish Sea', salishSeaBasin]] as const)('leaves clear exactly what the filter shows: %s', (_, area) => {
    const [feature] = maskCollection(area).features;
    const [outer, hole] = (feature!.geometry as Polygon).coordinates as [number, number][][];
    expect(hole!.toReversed()).toEqual(areaRing(area));
    // the two rings wind opposite ways, as GeoJSON asks of a hole
    const turn = (ring: [number, number][]) => Math.sign(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i]![0] * y - x * ring[i]![1], 0));
    expect([turn(outer!), turn(hole!)]).toEqual([1, -1]);
  });

  it("keeps the region's edge at every zoom", () => {
    const {layers} = baseStyle();
    expect(layers.find(l => l.id === 'mask-fill')).toHaveProperty('maxzoom', MASK_MAX_ZOOM);
    expect(layers.find(l => l.id === 'mask-line')).not.toHaveProperty('maxzoom');
  });
});

describe("an open subject's sightings on the map (decision 096)", () => {
  const sightings = [
    {occurrence_id: 'newest', observed_at: '2026-10-25T00:40:00Z', lon: -123, lat: 48.5},
    {occurrence_id: 'middle', observed_at: '2024-04-28T12:20:00Z', lon: -123.1, lat: 48.6},
    {occurrence_id: 'oldest', observed_at: '2021-11-01T00:00:00Z', lon: -123.2, lat: 48.7},
  ];

  it('fade from the newest, larger, to the oldest, and each goes to its own day', () => {
    const [newest, middle, oldest] = subjectFeatures(sightings, 'orca').map(f => f.properties!);
    expect(newest).toMatchObject({id: 'newest', newest: true, opacity: 0.95, mark: 'orca'});
    // The day is the Pacific one, as the map's date is: 00:40 UTC on the 25th is the 24th there.
    expect(newest!['date']).toBe('2026-10-24');
    expect(newest!['title']).toBe('Reported Oct 24, 2026');
    expect(middle!['newest']).toBe(false);
    expect(middle!['opacity']).toBeCloseTo(0.6, 2);
    expect(oldest).toMatchObject({newest: false, opacity: 0.25});
  });

  it('are drawn whole when there is only one', () => {
    expect(subjectFeatures(sightings.slice(0, 1), 'orca')[0]!.properties).toMatchObject({newest: true, opacity: 0.95});
  });

  // salish-fwyt.7: a matriline's, as its page's map draws them.
  it("on a matriline, are marked by kind, the most direct over the others and the newest over all", () => {
    const kinds = ['members', 'own', 'sub_lineage'] as const;
    const features = subjectFeatures(sightings.map((s, i) => ({...s, kind: kinds[i]})), 'orca').map(f => f.properties!);
    expect(features.map(f => [f['mark'], f['sort']])).toEqual([['members', 3], ['own', 2], ['sub_lineage', 1]]);
  });
});

// salish-2rki.11.1: a file of today's rule carries `follows`, and the map draws along it. Such
// a file gives the map exactly what the same file without the links gives: the dots and labels,
// the lines, the ties, the arrows and the half-hour rings, with each region's filter (which keeps
// whole groups, `withinRegion`), and with a tab's own sighting added. Over the hand-labelled days
// written under today's rule. Over FOLLOWS_DAYS, a directory of the build's day files (the
// branching rule's, decision 134) when it names one, each region draws every group it shows
// along the links its file gives, never in time order.
describe('a day file with follows draws as one without (salish-2rki.11.1)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const {withTracks} = await import('../scripts/read-path/occurrence-days.ts');
  const {markedReport} = await import('./day-tracks.ts');
  const {todaysPlaces, tracksFrom} = await import('./segments.ts');
  const {loadWaterGrid} = await import('../scripts/read-path/water-mask.ts');
  const {seaDistanceFor, seaLegFor, seaTieFor} = await import('./sea-distance.ts');
  const {REGIONS} = await import('./regions.ts');
  const {withinRegion} = await import('./read-path.ts');
  /** A day's rows as the build writes them under today's rule (decision 063), each report following the one before it in its segment. */
  const todays = (rows: Record<string, unknown>[]): Row[] => {
    const reports = rows.map(markedReport);
    return withTracks(rows, tracksFrom(reports, todaysPlaces(reports, seaDistanceFor(grid))), seaLegFor(grid), seaTieFor(grid)) as Row[];
  };
  // jsdom's import.meta.url is not a file's; the tests run from the repository's root.
  const at = (name: string) => path.join(process.cwd(), 'scripts/read-path/fixtures', name);
  const grid = loadWaterGrid(at('water-mask/water-mask.png'), at('water-mask/water-mask.json'));
  type Row = Record<string, unknown> & {id: string, observed_at: string, location: {lon: number, lat: number}};
  const labelled = fs.readdirSync(at('tracks')).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map(f => ({day: f.slice(0, -5), rows: todays(JSON.parse(fs.readFileSync(at(`tracks/${f}`), 'utf-8')))}));
  const yearDir = process.env['FOLLOWS_DAYS'];
  const year = yearDir ? fs.readdirSync(yearDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map(f => ({day: f.slice(0, -5), rows: JSON.parse(fs.readFileSync(path.join(yearDir, f), 'utf-8')) as Row[]})) : [];
  const SOURCES = ['occurrences', 'travel', 'travel-ties', 'travel-arrows', 'travel-now'];

  async function drawn(rows: Row[], nowMs: number): Promise<string> {
    vi.setSystemTime(nowMs);
    const el = document.createElement('obs-map') as ObsMap;
    document.body.append(el);
    await el.updateComplete;
    const map = maps.at(-1)!;
    map.fire('load');
    el.setOccurrences(rows.map(r => ({...r, observed_at_ms: Date.parse(r.observed_at)}) as unknown as Occurrence));
    const out = JSON.stringify(SOURCES.map(id => map.style!.get(id)));
    el.remove();
    return out;
  }
  const unlinked = (rows: Row[]) => rows.map(({follows: _f, meets: _m, meet_leg: _l, ...rest}) => rest as Row);
  /** The same as drawn with and without links, at an hour and at three hours after the day's latest report, so the rings show. */
  async function differences(day: string, rows: Row[]): Promise<string[]> {
    const latest = Math.max(...rows.map(r => Date.parse(r.observed_at)));
    const out: string[] = [];
    for (const nowMs of [latest + 3_600_000, latest + 3 * 3_600_000])
      if (await drawn(rows, nowMs) !== await drawn(unlinked(rows), nowMs)) out.push(`${day} at ${new Date(nowMs).toISOString()}`);
    return out;
  }

  it('over the labelled days, whole, in each region, and with a tab\'s own sighting added', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    try {
      const differ: string[] = [];
      for (const {day, rows} of labelled) {
        expect(rows.some(r => r['follows'] !== undefined)).toBe(true);
        differ.push(...await differences(day, rows));
        for (const region of REGIONS) if (region.area) differ.push(...(await differences(`${day} in ${region.slug}`, withinRegion(rows, region.area))));
        // a tab's own sighting, five minutes after the day's third report and beside it, which the file doesn't have yet
        const third = rows.toSorted((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at))[2]!;
        const {segment: _s, follows: _f, leg: _l, gap: _g, area_m: _a, relays: _r, tie: _t, tie_start: _ts, ...plain} = third;
        const own = {...plain, id: 'own', provider_slug: 'direct', observed_at: new Date(Date.parse(third.observed_at) + 300_000).toISOString(),
          location: {lon: third.location.lon + 0.01, lat: third.location.lat}} as Row;
        differ.push(...await differences(`${day} with a tab's own sighting`, [own, ...rows]));
      }
      expect(differ).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  }, 120_000);

  it.skipIf(!yearDir)("over FOLLOWS_DAYS, each region draws its groups along the file's links", async () => {
    expect(year.length, `FOLLOWS_DAYS (${yearDir}) holds no YYYY-MM-DD.json files, so nothing would be compared`).toBeGreaterThan(0);
    const {daySegments} = await import('./segments.ts');
    const differ: string[] = [];
    for (const {day, rows} of year) for (const region of REGIONS) {
      const shown = withinRegion(rows, region.area);
      const held = new Set(shown.map(r => r.id));
      const segments = daySegments(shown.map(r => ({...r, observed_at_ms: Date.parse(r.observed_at)}) as unknown as Occurrence));
      const links = segments[0]?.links;
      // each report follows and meets what its file says, but a report the region left out
      for (const r of shown) for (const via of ['follows', 'meets'] as const) {
        const said = r[via] as string | undefined;
        const drawn = links?.of.get(r.id)?.[via]?.id;
        if (drawn !== (said !== undefined && held.has(said) ? said : undefined)) differ.push(`${day} in ${region.slug}: ${r.id} ${via} ${String(drawn)}, not ${String(said)}`);
      }
    }
    expect(differ).toEqual([]);
  }, 1_800_000);
});
