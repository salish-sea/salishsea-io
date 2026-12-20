import { describe, expect, it } from 'vitest';
import shared from '../../../test/track-drawing.json';
import { dayMarkers } from './cards.ts';
import { viewport } from './mercator.ts';
import { animalsInFocus, placeInFocus, segmentDrawings, segmentHeads, travelLines } from './caption.ts';
import type { Occurrence } from './data.ts';

let n = 0;
const report = (fields: Partial<Occurrence> = {}): Occurrence => ({
  id: `r${n++}`, location: { lon: -122.5, lat: 47.9 }, observedAt: '2026-11-10T17:00:00Z',
  species: 'Southern Resident killer whale', speciesId: 41521, count: null, ...fields,
});
const times = (k: number, fields: Partial<Occurrence>) => Array.from({ length: k }, () => report(fields));

describe('placeInFocus', () => {
  it('names the region that holds more than half the sightings', () => {
    expect(placeInFocus([...times(11, { place: 'Puget Sound' }), ...times(8, { place: 'Possession Sound' })]))
      .toBe('Puget Sound');
  });

  it('names two regions when together they hold more than half', () => {
    expect(placeInFocus([
      ...times(4, { place: 'Puget Sound' }), ...times(3, { place: 'Possession Sound' }), ...times(2, { place: 'Haro Strait' }),
    ])).toBe('Puget Sound and Possession Sound');
  });

  it('names none when the sightings are spread wider than two regions', () => {
    expect(placeInFocus([
      ...times(2, { place: 'Puget Sound' }), ...times(2, { place: 'Haro Strait' }),
      ...times(2, { place: 'Rosario Strait' }), ...times(2, { place: null }),
    ])).toBeNull();
  });

  it('names none for an empty frame', () => {
    expect(placeInFocus([])).toBeNull();
  });
});

describe('animalsInFocus', () => {
  it('lets the narrower name stand for a species reported under two, with the pods named', () => {
    // 2026-11-10: the reports said SRKWs, a bout tagged "J pod" and "K pod?", and a humpback was about.
    expect(animalsInFocus([
      ...times(3, { species: 'Southern Resident killer whale' }),
      report({ species: 'Killer whale', identifiers: ['J pod', 'K pod?', 'Southern Resident'] }),
      report({ species: 'Humpback whale', speciesId: 41566 }),
    ])).toBe('Southern Resident killer whales (J pod) · Humpback whales');
  });

  it('falls back to the general name when a species is reported under two narrower ones', () => {
    expect(animalsInFocus([
      report({ species: "Bigg's killer whale", identifiers: ['T65As'] }),
      report({ species: 'Southern Resident killer whale', pods: ['K', 'J'] }),
      report({ species: 'Killer whale' }),
    ])).toBe('Killer whales (J and K pods, T65As)');
  });

  it('names one animal once, however a report pads its code', () => {
    expect(animalsInFocus([report({ identifiers: ['T046Bs'] }), report({ identifiers: ['T46Bs'] })]))
      .toBe('Southern Resident killer whales (T46Bs)');
  });

  it('makes one item of two species under one name', () => {
    expect(animalsInFocus([
      report({ species: 'Steller sea lion', speciesId: 1 }), report({ species: 'Steller sea lion', speciesId: 2 }),
    ])).toBe('Steller sea lions');
  });

  it('leaves off whole items that would not fit, and says so', () => {
    const line = animalsInFocus([
      ...times(3, { species: 'Humpback whale', speciesId: 41566, identifiers: ['BCX2183', 'BCX2499'] }),
      ...times(2, { species: 'Harbour seal', speciesId: 3 }),
      report({ species: 'Steller sea lion', speciesId: 4 }),
      report({ species: 'California sea lion', speciesId: 5 }),
    ], 61);
    expect(line).toBe('Humpback whales (BCX2183, BCX2499) · Harbour seals · and more');
  });

  it('is null for an empty frame', () => {
    expect(animalsInFocus([])).toBeNull();
  });
});

describe('travelLines', () => {
  it('joins each segment oldest first, along the route by sea the build wrote', () => {
    const a = report({ id: 'a', segment: 'a', observedAt: '2026-11-10T16:00:00Z', location: { lon: 0, lat: 0 } });
    const b = report({
      id: 'b', segment: 'a', observedAt: '2026-11-10T17:00:00Z', location: { lon: 2, lat: 0 },
      leg: [[0, 0], [1, 1], [2, 0]],
    });
    const alone = report({ id: 'c', segment: 'c', location: { lon: 5, lat: 5 } });
    // The day's file lists the newest first.
    expect(travelLines([b, alone, a]).lines).toEqual([[{ lon: 0, lat: 0 }, { lon: 1, lat: 1 }, { lon: 2, lat: 0 }]]);
    expect([...segmentHeads([b, alone, a]).keys()].sort()).toEqual(['b', 'c']);
  });

  it('draws a leg straight when it starts somewhere other than the report before', () => {
    const a = report({ segment: 'a', observedAt: '2026-11-10T16:00:00Z', location: { lon: 0, lat: 0 } });
    const b = report({ segment: 'a', location: { lon: 2, lat: 0 }, leg: [[9, 9], [1, 1], [2, 0]] });
    expect(travelLines([a, b]).lines).toEqual([[{ lon: 0, lat: 0 }, { lon: 2, lat: 0 }]]);
  });
});

type SharedReport = {
  id: string; at: number; until?: number; lon: number; lat: number; area_m?: number; relays?: string; leg?: number[][]; tie?: number[][]; tie_start?: number[][]; gap?: boolean;
  segment?: string; follows?: string; meets?: string; meet_leg?: number[][]; own?: boolean;
};
type SharedCase = { name: string; track?: string; lines: number[][][]; ties: number[][][]; head: string; headAt?: number[]; reports: SharedReport[] };
const cases = shared as unknown as { cases: SharedCase[] };

/** The links the build writes under today's rule: each report follows the one before it in its segment, oldest first and then by id. */
function withTodaysLinks(reports: SharedReport[]): SharedReport[] {
  const before = new Map<string, string>();
  const bySegment = new Map<string, SharedReport[]>();
  for (const r of reports) bySegment.set(r.segment ?? 's', [...bySegment.get(r.segment ?? 's') ?? [], r]);
  for (const members of bySegment.values()) {
    const sorted = [...members].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sorted.forEach((r, i) => { if (i > 0) before.set(r.id, sorted[i - 1]!.id); });
  }
  return reports.map(r => before.has(r.id) ? { ...r, follows: before.get(r.id)! } : r);
}

// The cases src/areas.test.ts runs on the map's drawing (src/segments.ts): the card draws a track as the map does.
// A case with a tab's own sighting is the map's alone: the card never has one.
describe('a track as the map draws it (test/track-drawing.json)', () => {
  const T0 = Date.parse('2026-11-20T18:00:00Z');
  const lonLat = (p: [number, number]) => ({ lon: p[0], lat: p[1] });
  for (const c of cases.cases.filter(c => !c.reports.some(r => r.own))) {
    const linked = c.reports.some(r => r.follows !== undefined || r.meets !== undefined);
    const runs: [string, SharedReport[]][] = linked ? [['', c.reports]] : [['', c.reports], [", with today's links", withTodaysLinks(c.reports)]];
    for (const [how, given] of runs) {
      it(c.name + how, () => {
        const reports = given.map(r => report({
          id: r.id, segment: r.segment ?? 's', location: { lon: r.lon, lat: r.lat }, observedAt: new Date(T0 + r.at * 60_000).toISOString(),
          ...(r.until !== undefined && { observedUntil: new Date(T0 + r.until * 60_000).toISOString() }),
          ...(r.area_m && { areaM: r.area_m }),
          ...(r.relays && { relays: r.relays }),
          ...('gap' in r && { gap: true as const }),
          ...('leg' in r && { leg: r.leg as [number, number][] }),
          ...('tie' in r && { tie: r.tie as [number, number][] }),
          ...('tie_start' in r && { tieStart: r.tie_start as [number, number][] }),
          ...(r.follows !== undefined && { follows: r.follows }),
          ...(r.meets !== undefined && { meets: r.meets }),
          ...('meet_leg' in r && { meetLeg: r.meet_leg as [number, number][] }),
        }));
        const drawing = segmentDrawings(reports).get(c.track ?? 's')!;
        expect(drawing.lines).toEqual(c.lines.map(piece => piece.map(p => lonLat(p as [number, number]))));
        expect(drawing.ties).toEqual(c.ties.map(t => t.map(p => lonLat(p as [number, number]))));
        expect(drawing.head).toEqual({ id: c.head, ...('headAt' in c && { at: lonLat(c.headAt as [number, number]) }) });
        if (c.track === undefined) {
          const { lines, ties } = travelLines(reports);
          expect(lines).toEqual(drawing.lines);
          expect(ties).toEqual(drawing.ties);
          const heads = segmentHeads(reports);
          expect([...heads.keys()]).toEqual([c.head]);
          expect(heads.get(c.head)).toEqual('headAt' in c ? lonLat(c.headAt as [number, number]) : null);
        }
      });
    }
  }
});

describe('the marks of a day card (decision 126)', () => {
  const frame = { center: { lon: -123.2, lat: 48.5 }, z: 12 };
  const v = viewport(frame.center, frame.z, 1200, 630);
  const s1 = report({ id: 's1', segment: 's', observedAt: '2026-11-20T18:00:00Z', location: { lon: -123.25, lat: 48.5 } });
  const s2 = report({ id: 's2', segment: 's', observedAt: '2026-11-20T18:30:00Z', location: { lon: -123.22, lat: 48.5 } });
  // a bout far out of the frame (a degree east), whose tie ends inside it
  const bout = report({
    id: 'b', segment: 's', observedAt: '2026-11-20T19:00:00Z', location: { lon: -122.0, lat: 48.5 }, areaM: 6000,
    tie: [[-123.22, 48.5], [-123.19, 48.5]],
  });

  it('keeps a head by its own position: the tie\'s end is in frame though its bout is not', () => {
    const { markers, inFrame } = dayMarkers([bout, s2, s1], v);
    expect(inFrame.map(o => o.id).sort()).toEqual(['s1', 's2']);
    expect(markers.filter(m => m.head).map(m => m.at)).toEqual([{ lon: -123.19, lat: 48.5 }]);
  });

  it('counts reports, not marks: two sightings and the bout\'s head mark are two sightings in frame', () => {
    const { markers, inFrame } = dayMarkers([bout, s2, s1], v);
    expect(markers).toHaveLength(3);
    expect(inFrame).toHaveLength(2);
  });

  it('draws a bout in frame as an ordinary dot and its head at the tie\'s end', () => {
    const near = { ...bout, location: { lon: -123.15, lat: 48.5 } };
    const { markers } = dayMarkers([near, s2, s1], v);
    expect(markers.map(m => [m.at.lon, m.head])).toEqual([[-123.15, false], [-123.22, false], [-123.25, false], [-123.19, true]]);
  });
});
