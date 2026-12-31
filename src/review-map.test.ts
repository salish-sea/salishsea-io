// @vitest-environment jsdom
/** The review map's key. MapLibre is stood in for: jsdom can't draw. */

import { expect, test, vi } from 'vitest';

/** What the stand-in map was asked: whether it can be drawn, and where it was sent. */
const stand = vi.hoisted(() => ({draws: false, jumps: [] as unknown[], styleLoads: [] as (() => void)[]}));

vi.mock('maplibre-gl', () => {
  class GPUInitializationError extends Error {}
  class Map {
    constructor() { if (!stand.draws) throw new GPUInitializationError(); }
    on(event: string, listener: unknown) {
      if (event === 'load') (listener as () => void)();
      if (event === 'style.load') stand.styleLoads.push(listener as () => void);
    }
    addControl() {}
    setStyle() {}
    getSource() { return {setData() {}}; }
    getBounds() { return {contains: () => false}; }
    getCanvas() { return {style: {}}; }
    getCanvasContainer() { return document.createElement('div'); }
    jumpTo(to: unknown) { stand.jumps.push(to); }
    fitBounds() {}
    remove() {}
  }
  class LngLatBounds { extend() { return this; } }
  class Marker { setLngLat() { return this; } addTo() { return this; } remove() {} }
  return {GPUInitializationError, Map, LngLatBounds, Marker, addProtocol: () => {}, setWorkerUrl: () => {},
    AttributionControl: class {}, NavigationControl: class {}};
});

test('the key says what the numbered circles are, drawn as on the map', async () => {
  await import('./review-map.ts');
  const map = document.createElement('review-map');
  document.body.append(map);
  await map.updateComplete;
  const entry = [...map.shadowRoot!.querySelectorAll('.legend li')].find(li => li.querySelector('.number'));
  expect(entry?.textContent?.trim().replace(/^1/, '')).toBe('the selected report’s other places, numbered as in its row');
});

test('the map’s marks take their colours from the scheme, on the basemap for it', async () => {
  const {reviewStyle} = await import('./review-map.ts');
  const paint = (scheme: 'light' | 'dark') =>
    reviewStyle(scheme).layers.find(l => l.id === 'review-points')!.paint as Record<string, unknown[]>;
  // Light, as it was before there was a dark one.
  expect(paint('light')['circle-color']!.at(-1)).toBe('#ffffff');
  expect(paint('light')['circle-stroke-color']).toContain('#000000');
  expect(paint('dark')['circle-color']!.at(-1)).toBe('#0b1117');
  expect(paint('dark')['circle-stroke-color']).toContain('#ffffff');
  const water = (scheme: 'light' | 'dark') => reviewStyle(scheme).layers.find(l => l.id === 'background')!.paint;
  expect(water('dark')).not.toEqual(water('light'));
});

test.each([['the same day', false, 1], ['another day', true, 0]])(
  'a report chosen while the new style loads is brought into view after it, on %s', async (_, changed, jumps) => {
    await import('./review-map.ts');
    const {choose} = await import('./theme.ts');
    stand.draws = true;
    stand.jumps = [];
    stand.styleLoads = [];
    const row = (id: string) => ({id, facebook: true, others: [], place: {lon: -122.4, lat: 48.1}});
    const day = (date: string) => ({date, hops: new globalThis.Map(), groups: [{id: 'g', colour: 'var(--review-group-1)', rows: [row('a')]}]});
    const map = document.createElement('review-map');
    map.day = day('2026-11-12') as never;
    document.body.append(map);
    await map.updateComplete;
    choose('dark');
    await vi.waitFor(() => expect((map as unknown as {loaded: boolean}).loaded).toBe(false));
    map.selected = 'a';
    await map.updateComplete;
    expect(stand.jumps).toEqual([]);
    if (changed) {
      map.day = day('2026-11-13') as never;
      await map.updateComplete;
      // The new day's fit is its own.
    }
    stand.styleLoads[0]!();
    expect(stand.jumps).toHaveLength(jumps);
    choose('device');
    map.remove();
    stand.draws = false;
  });
