import { afterEach, describe, it, expect, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { distanceLabel, roundRadius, SightingDrafts, suggestedAccuracy, type DraftPoints, type LonLat } from './sighting-drafts.ts';

// Lime Kiln, and two points due west of it: about 2 km, and about 40 m.
const shore: LonLat = [-123.1517, 48.5157];
const twoKm: LonLat = [-123.1789, 48.5157];
const close: LonLat = [-123.1522, 48.5157];

describe('suggestedAccuracy', () => {
  it('is a quarter of the distance, rounded to two figures', () => {
    expect(suggestedAccuracy(shore, twoKm)).toBe(500);
  });
  it('is never under 20 m', () => {
    expect(suggestedAccuracy(shore, close)).toBe(20);
  });
  it('is nothing without both points', () => {
    expect(suggestedAccuracy(null, twoKm)).toBeNull();
    expect(suggestedAccuracy(shore, null)).toBeNull();
  });
});

describe('roundRadius', () => {
  it('keeps two significant figures', () => {
    expect(roundRadius(1187)).toBe(1200);
    expect(roundRadius(47)).toBe(47);
  });
});

describe('distanceLabel', () => {
  it('says metres under a kilometre and kilometres above', () => {
    expect(distanceLabel(452)).toBe('450 m');
    expect(distanceLabel(2012)).toBe('2.0 km');
    expect(distanceLabel(996)).toBe('1.0 km');
  });
});

describe('a draft that suggests its accuracy', () => {
  function draft(initial: Partial<DraftPoints>) {
    const heard: DraftPoints[] = [];
    const d = new SightingDrafts().create('s', points => heard.push(points), initial);
    return {d, heard};
  }

  it('follows the points until the author sets a radius', () => {
    const {d, heard} = draft({observer: shore, suggested: true});
    expect(d.accuracy).toBeNull();
    d.set('subject', twoKm);
    expect(heard.at(-1)).toMatchObject({accuracy: 500, suggested: true});
    d.setAccuracy(500);
    expect(d.suggested).toBe(true);
    d.setAccuracy(300);
    expect(heard.at(-1)).toMatchObject({accuracy: 300, suggested: false});
    d.set('subject', close);
    expect(d.accuracy).toBe(300);
  });

  it('stays cleared once the author clears it', () => {
    const {d} = draft({observer: shore, subject: twoKm, suggested: true});
    expect(d.accuracy).toBe(500);
    d.setAccuracy(null);
    d.set('subject', close);
    expect(d.accuracy).toBeNull();
  });

  it("stops following once the author has typed something it can't use yet", () => {
    const {d} = draft({observer: shore, subject: twoKm, suggested: true});
    d.keepAccuracy();
    d.set('subject', close);
    expect(d).toMatchObject({accuracy: 500, suggested: false});
  });

  it("doesn't suggest for a sighting that isn't new", () => {
    const {d} = draft({observer: shore, subject: twoKm, accuracy: null});
    d.set('subject', close);
    expect(d.accuracy).toBeNull();
  });
});

describe('a point under the pointer', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is still lit up when the map has changed its style (decision 155)', () => {
    vi.stubGlobal('window', new EventTarget());
    const listeners = new Map<string, (event: unknown) => void>();
    let lit = new Map<unknown, boolean>();
    let loading = false;
    const map = {
      on: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener); },
      project: ([lon, lat]: LonLat) => ({x: lon * 1000, y: lat * 1000}),
      unproject: ([x, y]: LonLat) => ({toArray: () => [x / 1000, y / 1000]}),
      getSource: () => (loading ? undefined : {setData() {}}),
      getCanvas: () => ({style: {}}),
      setFeatureState: ({id}: {id: unknown}, {hover}: {hover: boolean}) => { lit.set(id, hover); },
    };
    const drafts = new SightingDrafts();
    drafts.create('s', () => {}, {observer: shore});
    drafts.attach(map as unknown as MapLibreMap);
    listeners.get('mousemove')!({type: 'mousemove', point: map.project(shore), lngLat: {toArray: () => shore}});
    const [[id, on]] = [...lit] as [[unknown, boolean]];
    expect(on).toBe(true);
    // The new style has the points again, and none of what the old one knew about them.
    lit = new Map();
    drafts.render();
    expect([...lit]).toEqual([[id, true]]);

    // The pointer leaves while the next style is loading, so nothing is lit when it arrives.
    loading = true;
    listeners.get('mousemove')!({type: 'mousemove', point: {x: 0, y: 0}, lngLat: {toArray: () => [0, 0]}});
    expect(drafts.hovering).toBe(false);
    loading = false;
    lit = new Map();
    drafts.render();
    expect(lit.size).toBe(0);
    drafts.detach();
  });
});
