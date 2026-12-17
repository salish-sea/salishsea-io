// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// A map and a marker that keep what they are given, as obs-map.test.ts's does: jsdom has no WebGL.
const {FakeMap, FakeMarker, markers, maps, sources} = vi.hoisted(() => {
  const sources = new Map<string, unknown>();
  type Listener = (...args: unknown[]) => void;
  class FakeMap {
    touchZoomRotate = {disableRotation() {}};
    keyboard = {disableRotation() {}};
    #listeners = new Map<string, Listener[]>();
    #container: HTMLElement;
    constructor({container}: {container: HTMLElement}) { this.#container = container; maps.push(this); }
    on(type: string, listener: Listener) { this.#listeners.set(type, [...this.#listeners.get(type) ?? [], listener]); }
    once(type: string, listener: Listener) { this.on(type, listener); }
    fire(type: string, ...args: unknown[]) { for (const listener of this.#listeners.get(type) ?? []) listener(...args); }
    /** What a click at any point finds. */
    features: unknown[] = [];
    /** What lies under a hydrophone's label: the label checks this, and only this, to stay off reports. */
    underMarks: unknown[] = [];
    queryRenderedFeatures(_at: unknown, options?: {layers?: string[]}) {
      return options?.layers?.includes('selected-dot') ? this.underMarks : this.features;
    }
    getSource(id: string) { return {setData: (data: unknown) => { sources.set(id, data); }}; }
    addControl() {}
    addImage() {}
    setMissingStyleImageResolver() {}
    getLayer() { return {}; }
    setLayoutProperty() {}
    setFeatureState() {}
    getCenter() { return {lng: -123, lat: 48.5}; }
    zoom = 13;
    getZoom() { return this.zoom; }
    getCanvas() { return document.createElement('canvas'); }
    getBounds() { return {contains: () => true}; }
    remove() {}
    getContainer() { return this.#container; }
    getCanvasContainer() { return this.#container; }
  }
  class FakeMarker {
    options: {anchor: string, offset: number[]};
    #element: HTMLElement;
    constructor({element, anchor, offset}: {element: HTMLElement, anchor: string, offset: number[]}) {
      this.#element = element; this.options = {anchor, offset}; markers.push(this);
    }
    setLngLat() { return this; }
    addTo(map: FakeMap) { map.getContainer().append(this.#element); return this; }
    getElement() { return this.#element; }
    remove() { this.#element.remove(); }
  }
  const maps: FakeMap[] = [];
  const markers: FakeMarker[] = [];
  return {FakeMap, FakeMarker, markers, maps, sources};
});
vi.mock('maplibre-gl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('maplibre-gl')>()),
  Map: FakeMap,
  Marker: FakeMarker,
}));

import { ObsMap } from './obs-map.ts';
import type { StretchDay } from './types.ts';

const day: StretchDay = {
  species: {'SSA:0000901': 'SSA:0000901'},
  stretches: [{
    hydrophone: 'feed_A', species: 'SSA:0000901', started_at: '2026-11-19T21:50:00+00:00', ended_at: '2026-11-19T21:50:00+00:00',
    detections: 1, confirmed: 1, taxa: {'SSA:0000901': {detections: 1, confirmed: 1}}, whale_only: {detections: 0, confirmed: 0},
  }],
  hydrophones: [{id: 'feed_A', slug: 'andrews-bay', name: 'Andrews Bay', location: {lon: -123.17, lat: 48.55}, hearing_range_m: 5000,
    overlaps: [], detections: [[Date.parse('2026-11-19T21:50:00Z') / 1000, 'SSA:0000901', 1, 0]]}],
};
const names = new Map([['SSA:0000901', {entity_id: 'SSA:0000901', common_name: 'Humpback whale', taxon_entity_id: null, taxon_common_name: null, inaturalist_scientific_name: 'Megaptera novaeangliae'}]]);

beforeEach(() => { vi.useFakeTimers({toFake: ['setInterval', 'clearInterval', 'Date']}); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; markers.length = 0; sources.clear(); });

async function mountMap() {
  const el = document.createElement('obs-map') as ObsMap;
  document.body.append(el);
  await el.updateComplete;
  maps.at(-1)!.fire('load');
  return el;
}
const heard = (el: ObsMap) => el.shadowRoot!.querySelector('.hmark-heard')?.textContent ?? null;

test('a mark says how long ago on the current day, and stops when Pacific midnight passes with the tab open', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));   // 14:00 in Pacific time
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  expect(heard(el)).toBe('heard 10 min ago');

  // The minute's redraw, an hour after the next Pacific midnight (08:00Z): the day shown is yesterday.
  vi.setSystemTime(new Date('2026-11-20T09:00:00Z'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(heard(el)).toBeNull();
  // The label itself is still there.
  expect(el.shadowRoot!.querySelector('.hmark-line')).not.toBeNull();
});

test('a day that was never today says nothing of how long ago', async () => {
  vi.setSystemTime(new Date('2026-11-21T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  expect(heard(el)).toBeNull();
});

test('a marker kept across days is made again when its side changes, so its label does not lie over a neighbour\'s', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  expect(markers.map(m => m.options.anchor)).toEqual(['top-left']);
  // A neighbour to its east arrives with another day.
  const neighbour = {...day.hydrophones[0]!, id: 'feed_B', slug: 'east', location: {lon: -123.16, lat: 48.54}, overlaps: ['feed_A'], detections: []};
  const both: StretchDay = {...day, stretches: [...day.stretches, {...day.stretches[0]!, hydrophone: 'feed_B'}],
    hydrophones: [{...day.hydrophones[0]!, overlaps: ['feed_B']}, neighbour]};
  el.setStretches(both, names, '2026-11-20');
  expect(markers.find(m => m.getElement().isConnected && m.getElement().textContent!.includes('Andrews Bay'))!.options.anchor).toBe('top-right');
});

test('a hydrophone\'s ring stands for the bouts there, but a sighting entered at its exact place keeps its own ring', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  const at = {lon: -123.17, lat: 48.55};
  const occurrence = (id: string, provider_slug: string) => ({
    id, provider_slug, accuracy: 700, location: at, observed_at: '2026-11-19T21:00:00Z', observed_at_ms: Date.parse('2026-11-19T21:00:00Z'),
    taxon: {scientific_name: 'Orcinus orca', entity_id: 'SSA:0000900'}, identifiers: [], photos: [], confirmation: 'confirmed',
  });
  el.setOccurrences([occurrence('orcasound:bout_1', 'orcasound'), occurrence('own', 'direct')] as never);
  const rings = (sources.get('uncertainty') as {features: unknown[]}).features;
  // The hydrophone's own ring (5 km) and the sighting's (700 m); the bout's is not drawn.
  expect(rings).toHaveLength(2);
});

test('pressing a marked hydrophone\'s icon while a sighting is selected opens the stretch and does not deselect the sighting first', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  const events: string[] = [];
  for (const type of ['focus-stretch', 'focus-occurrence'])
    el.addEventListener(type, () => events.push(type));
  const occurrence = {
    id: 'own', provider_slug: 'direct', accuracy: null, location: {lon: -123.0, lat: 48.5}, observed_at: '2026-11-19T21:00:00Z', observed_at_ms: Date.parse('2026-11-19T21:00:00Z'),
    taxon: {scientific_name: 'Orcinus orca', entity_id: 'SSA:0000900'}, identifiers: [], photos: [], confirmation: 'confirmed',
  };
  el.setOccurrences([occurrence] as never);
  const map = maps.at(-1)!;
  // A click on the sighting selects it.
  map.features = [{layer: {id: 'occurrence-dot'}, properties: {id: 'own'}}];
  map.fire('click', {point: {x: 1, y: 1}});
  expect(events).toEqual(['focus-occurrence']);
  // A click on the hydrophone's icon opens the stretch: no focus-occurrence(null) before it.
  events.length = 0;
  map.features = [{layer: {id: 'hydrophone'}, properties: {kind: 'Hydrophone', slug: 'andrews-bay', url: 'https://live.orcasound.net/listen/andrews-bay'}, geometry: {type: 'Point', coordinates: [-123.17, 48.55]}}];
  map.fire('click', {point: {x: 1, y: 1}});
  expect(events).toEqual(['focus-stretch']);
});

test('a label shows from zoom 13, and is hidden where it would lie over a report', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  const map = maps.at(-1)!;
  el.setStretches(day, names, '2026-11-19');
  const label = () => el.shadowRoot!.querySelector<HTMLElement>('.hmark')!;
  expect(label().hidden).toBe(false);

  map.zoom = 12.9;
  map.fire('zoom');
  expect(label().hidden).toBe(true);

  map.zoom = 13;
  map.underMarks = [{layer: {id: 'occurrence-label'}}];
  map.fire('idle');
  expect(label().hidden).toBe(true);

  map.underMarks = [];
  map.fire('idle');
  expect(label().hidden).toBe(false);
});

test('below zoom 13 a hydrophone that heard something has a badge with a dot for each species, which opens its stretch', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  const [badge] = (sources.get('hydrophone-badges') as {features: {properties: Record<string, unknown>, geometry: {coordinates: number[]}}[]}).features;
  // The humpback's colour, filled: its one detection is confirmed.
  expect(JSON.parse(String(badge!.properties['badge']).replace(/^hydrophone-badge:/, ''))).toEqual([[expect.any(String), true]]);
  expect(badge!.properties['kind']).toBe('Hydrophone');
  const events: string[] = [];
  el.addEventListener('focus-stretch', () => events.push('focus-stretch'));
  const map = maps.at(-1)!;
  map.features = [{layer: {id: 'hydrophone-badge'}, properties: badge!.properties, geometry: {type: 'Point', coordinates: badge!.geometry.coordinates}}];
  map.fire('click', {point: {x: 1, y: 1}});
  expect(events).toEqual(['focus-stretch']);
});

// MapLibre gives a clicked point back rounded to its tile's grid: at its zoom 7 (the
// permalink's z=8) Bush Point comes back 1.1e-4° south of where it is (GitHub #1023).
test('a press on a badge or an icon drawn a little off the hydrophone\'s place, as MapLibre rounds it, still opens its stretch and no tab', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  try {
    const el = await mountMap();
    el.setStretches(day, names, '2026-11-19');
    const [badge] = (sources.get('hydrophone-badges') as {features: {properties: Record<string, unknown>}[]}).features;
    const events: string[] = [];
    el.addEventListener('focus-stretch', () => events.push('focus-stretch'));
    const map = maps.at(-1)!;
    const rounded = {type: 'Point', coordinates: [-123.17, 48.55 - 1.1e-4]};
    map.features = [{layer: {id: 'hydrophone-badge'}, properties: badge!.properties, geometry: rounded}];
    map.fire('click', {point: {x: 1, y: 1}});
    map.features = [{layer: {id: 'hydrophone'}, properties: {kind: 'Hydrophone', slug: 'andrews-bay', url: 'https://live.orcasound.net/listen/andrews-bay'}, geometry: rounded}];
    map.fire('click', {point: {x: 1, y: 1}});
    expect(events).toEqual(['focus-stretch', 'focus-stretch']);
    expect(open).not.toHaveBeenCalled();
  } finally {
    open.mockRestore();
  }
});

test('the hydrophone whose stretch\'s card is open is marked selected, so its icon is drawn solid, and only while it is open', async () => {
  vi.setSystemTime(new Date('2026-11-19T22:00:00Z'));
  const el = await mountMap();
  el.setStretches(day, names, '2026-11-19');
  type Icons = {features: {properties: {slug: string, selected: boolean}}[]};
  const selected = () => (sources.get('hydrophones') as Icons | undefined)?.features.filter(f => f.properties.selected).map(f => f.properties.slug);
  await vi.waitFor(() => expect(selected()).toEqual([]));
  el.focusedStretch = day.stretches[0]!;
  await el.updateComplete;
  expect(selected()).toEqual(['andrews-bay']);
  el.focusedStretch = null;
  await el.updateComplete;
  expect(selected()).toEqual([]);
});
