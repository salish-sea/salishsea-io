/**
 * A bout is an area the animals were in, not a point a track's line runs to (decision 126):
 * a track's line runs through its sightings, a dotted tie runs on to the edge of the range
 * of a bout that ends or begins it, and the track's label sits at the end of what is drawn.
 * Each test is one rule of the decision, on a track whose reports are laid out west to east
 * a kilometre or two apart, in time order.
 */
import { describe, expect, test } from 'vitest';
import { headOf, imputedPositions, isArea, isRelayed, tieAreas, placeInSegment, segment2ties, segment2travelLine, travelArrows, areaRadiusM, daySegments, type Segment } from './segments.ts';
import type { Occurrence } from './types.ts';
import { ownOccurrence } from './own-occurrence.ts';

const T0 = Date.parse('2026-11-20T18:00:00Z');
type Extra = Partial<Occurrence>;

function report(id: string, minutes: number, lon: number, lat: number, extra: Extra = {}): Occurrence {
  const observed_at_ms = T0 + minutes * 60_000;
  return {
    id, url: null, attribution: null, body: null, count: null, direction: null, location: {lon, lat}, accuracy: null,
    photos: [], observed_at: new Date(observed_at_ms).toISOString(), observed_at_ms, observed_from: null, observed_until: null,
    certainty: null, confirmation: 'confirmed', disagreements: null, vitality: null,
    taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41566, entity_id: null},
    identifiers: [], contributor_id: null, observer: null, collection: null, source_url: null, organization: null,
    organization_url: null, provider: null, provider_slug: null, absent: [], behaviour: [], group_part: null,
    ...extra,
  } as Occurrence;
}
const sighting = (id: string, minutes: number, lon: number, lat = 48.5, extra: Extra = {}) => report(id, minutes, lon, lat, extra);
const bout = (id: string, minutes: number, lon: number, lat = 48.5, extra: Extra = {}) =>
  report(id, minutes, lon, lat, {provider_slug: 'orcasound', accuracy: 6000, area_m: 6000, ...extra});

function segmentOf(...occurrences: Occurrence[]): Segment {
  const last = occurrences[occurrences.length - 1]!;
  return {expectedTravelSpeedKmph: 6, lastOccurrenceAt: new Date(last.observed_at_ms), occurrences, taxon: last.taxon};
}
const coords = (line: {geometry: {coordinates: unknown}} | null) => line?.geometry.coordinates;
const head = (segment: Segment) => placeInSegment(segment).find(o => o.isLast)!;

describe('which reports are areas', () => {
  test('an Orcasound bout is an area of its hydrophone\'s hearing range, from its accuracy', () => {
    expect(areaRadiusM({provider_slug: 'orcasound', accuracy: 6000})).toBe(6000);
  });
  test('a bout with no accuracy, and every other source, is a point', () => {
    expect(areaRadiusM({provider_slug: 'orcasound', accuracy: null})).toBeNull();
    expect(areaRadiusM({provider_slug: 'maplify', accuracy: 1500})).toBeNull();
    expect(areaRadiusM({provider_slug: 'direct', accuracy: 200})).toBeNull();
  });
  test('the browser takes the build\'s word: a report is an area when it carries area_m', () => {
    expect(isArea(bout('b', 0, -123.2))).toBe(true);
    expect(isArea(sighting('s', 0, -123.2))).toBe(false);
    expect(isArea({})).toBe(false);
  });
});

describe('1. the line runs through the sightings only, and a bout stays on its track', () => {
  // a sighting, a bout 15 minutes later in between, two more sightings
  const s1 = sighting('s1', 0, -123.20), b = bout('b', 20, -123.17, 48.55), s2 = sighting('s2', 40, -123.14), s3 = sighting('s3', 70, -123.10);
  const segment = segmentOf(s1, b, s2, s3);

  test('a bout in the middle is not a vertex', () => {
    expect(coords(segment2travelLine(segment))).toEqual([[-123.20, 48.5], [-123.14, 48.5], [-123.10, 48.5]]);
  });
  test('the arrows are one a hop between sightings, none to or from the bout', () => {
    expect(travelArrows(segment)).toHaveLength(2);
  });
  test('the label still counts the bout: four reports over 70 minutes', () => {
    const placed = head(segment);
    expect(placed.id).toBe('s3');
    expect(placed.segmentLength).toBe(4);
    expect(placed.segmentSpanHours).toBeCloseTo(70 / 60);
  });
  test('the bout is still in the segment, and nothing is tied', () => {
    expect(segment.occurrences.map(o => o.id)).toEqual(['s1', 'b', 's2', 's3']);
    expect(segment2ties(segment)).toEqual([]);
  });
  test('a leg from the sighting before the bout is used for the sighting after it', () => {
    const leg: [number, number][] = [[-123.20, 48.5], [-123.17, 48.45], [-123.14, 48.5]];
    const line = segment2travelLine(segmentOf(s1, b, {...s2, leg}, s3))!;
    expect(line.geometry.coordinates).toEqual([[-123.20, 48.5], [-123.17, 48.45], [-123.14, 48.5], [-123.10, 48.5]]);
  });
  test('a leg that starts at the bout, as an older file wrote it, is not used: that hop is straight', () => {
    const line = segment2travelLine(segmentOf(s1, b, {...s2, leg: [[-123.17, 48.55], [-123.16, 48.5], [-123.14, 48.5]]}, s3))!;
    expect(line.geometry.coordinates).toEqual([[-123.20, 48.5], [-123.14, 48.5], [-123.10, 48.5]]);
  });
  test('a segment with no area is drawn exactly as before', () => {
    const plain = segmentOf(s1, s2, s3);
    expect(coords(segment2travelLine(plain))).toEqual([[-123.20, 48.5], [-123.14, 48.5], [-123.10, 48.5]]);
    expect(placeInSegment(plain).map(o => [o.isFirst, o.isLast])).toEqual([[true, undefined], [undefined, undefined], [undefined, true]]);
  });
});

describe('2. a tie runs from the last sighting to the edge of the range of the bout that ends the track', () => {
  const s1 = sighting('s1', 0, -123.30), s2 = sighting('s2', 30, -123.25);
  const edge: [number, number] = [-123.19, 48.5];
  const tie: [number, number][] = [[-123.25, 48.5], [-123.22, 48.51], edge];

  test('a track ending in a bout whose tie starts at the last sighting draws the tie', () => {
    const segment = segmentOf(s1, s2, bout('b', 60, -123.10, 48.5, {tie}));
    expect(coords(segment2travelLine(segment))).toEqual([[-123.30, 48.5], [-123.25, 48.5]]);
    const [drawn] = segment2ties(segment);
    expect(drawn!.geometry.coordinates).toEqual(tie);
    expect(drawn!.properties.end).toBe('end');
  });

  test('two bouts at different hydrophones: the tie is the latest bout\'s', () => {
    const earlier = bout('b1', 45, -123.00, 48.6);
    const latest = bout('b2', 60, -123.10, 48.5, {tie});
    const segment = segmentOf(s1, s2, earlier, latest);
    expect(segment2ties(segment).map(f => f.geometry.coordinates)).toEqual([tie]);
    expect(head(segment).id).toBe('b2');
  });

  test('a tie on a bout that is not the last report is not drawn', () => {
    const segment = segmentOf(s1, s2, bout('b1', 45, -123.00, 48.6, {tie}), bout('b2', 60, -123.10));
    expect(segment2ties(segment)).toEqual([]);
  });

  test('the last sighting inside the range: the build wrote no tie, and none is drawn', () => {
    const segment = segmentOf(s1, s2, bout('b', 60, -123.26));
    expect(segment2ties(segment)).toEqual([]);
  });
});

describe('2. the same at the start of a track', () => {
  const s1 = sighting('s1', 60, -123.20), s2 = sighting('s2', 90, -123.15);
  const tie: [number, number][] = [[-123.27, 48.5], [-123.24, 48.49], [-123.20, 48.5]];

  test('a track beginning with a bout draws the tie from the range to the first sighting', () => {
    const segment = segmentOf(bout('b', 0, -123.35, 48.5, {tie_start: tie}), s1, s2);
    expect(coords(segment2travelLine(segment))).toEqual([[-123.20, 48.5], [-123.15, 48.5]]);
    const [drawn] = segment2ties(segment);
    expect(drawn!.geometry.coordinates).toEqual(tie);
    expect(drawn!.properties.end).toBe('start');
  });

  test('the line\'s start is the first sighting, not the bout', () => {
    const placed = placeInSegment(segmentOf(bout('b', 0, -123.35, 48.5, {tie_start: tie}), s1, s2));
    expect(placed.map(o => [o.id, !!o.isFirst, !!o.isLast])).toEqual([['b', false, false], ['s1', true, false], ['s2', false, true]]);
  });

  test('a track with a bout at each end has a tie at each', () => {
    const endTie: [number, number][] = [[-123.15, 48.5], [-123.10, 48.5]];
    const segment = segmentOf(bout('b0', 0, -123.35, 48.5, {tie_start: tie}), s1, s2, bout('b9', 120, -123.0, 48.5, {tie: endTie}));
    expect(segment2ties(segment).map(f => f.properties.end)).toEqual(['start', 'end']);
  });
});

describe('3. the label sits at the end of what is drawn', () => {
  const s1 = sighting('s1', 0, -123.30), s2 = sighting('s2', 30, -123.25);
  const tie: [number, number][] = [[-123.25, 48.5], [-123.19, 48.5]];

  test('with a tie, the head is the latest bout, drawn at the tie\'s end; its own point stays a dot', () => {
    const placed = placeInSegment(segmentOf(s1, s2, bout('b', 60, -123.10, 48.5, {tie})));
    const h = placed.find(o => o.isLast)!;
    expect(h.id).toBe('b');
    expect(h.headAt).toEqual([-123.19, 48.5]);
    expect(h.segmentLength).toBe(3);
  });

  test('without a tie, the head is the last sighting, though the latest report is a bout', () => {
    const placed = placeInSegment(segmentOf(s1, s2, bout('b', 60, -123.26)));
    expect(placed.map(o => !!o.isLast)).toEqual([false, true, false]);
    const h = placed.find(o => o.isLast)!;
    expect(h.headAt).toBeUndefined();
    // the label still speaks for the three reports, the bout included, over its hour
    expect(h.segmentLength).toBe(3);
    expect(h.segmentSpanHours).toBeCloseTo(1);
  });
});

describe('4. fewer than two sightings: no line and no tie', () => {
  test('one sighting and bouts: dots and rings, the label on the sighting', () => {
    const segment = segmentOf(bout('b0', 0, -123.35, 48.5, {tie_start: [[-123.3, 48.5], [-123.2, 48.5]]}), sighting('s', 30, -123.20), bout('b1', 60, -123.0, 48.5, {tie: [[-123.2, 48.5], [-123.1, 48.5]]}));
    expect(segment2travelLine(segment)).toBeNull();
    expect(segment2ties(segment)).toEqual([]);
    const placed = placeInSegment(segment);
    expect(placed.find(o => o.isLast)!.id).toBe('s');
    expect(placed.find(o => o.isLast)!.headAt).toBeUndefined();
  });

  test('only bouts: no line, no tie, the label on the latest bout', () => {
    const segment = segmentOf(bout('b0', 0, -123.35), bout('b1', 60, -123.30));
    expect(segment2travelLine(segment)).toBeNull();
    expect(segment2ties(segment)).toEqual([]);
    expect(head(segment).id).toBe('b1');
  });
});

describe('a tab\'s own sighting joining a track (decision 111)', () => {
  const s1 = sighting('s1', 0, -123.30), s2 = sighting('s2', 30, -123.25);
  const tie: [number, number][] = [[-123.25, 48.5], [-123.19, 48.5]];
  const published = [s1, s2, bout('b', 60, -123.10, 48.5, {tie})];

  test('after the bout: the bout is not the last report, so its tie is dropped and the line runs on straight', () => {
    const own = sighting('own', 90, -123.05);
    const segment = segmentOf(...published, own);
    expect(segment2ties(segment)).toEqual([]);
    expect(coords(segment2travelLine(segment))).toEqual([[-123.30, 48.5], [-123.25, 48.5], [-123.05, 48.5]]);
    expect(head(segment).id).toBe('own');
  });

  test('before the bout but after the last sighting: the tie no longer starts at the last sighting, so it is dropped', () => {
    const segment = segmentOf(s1, s2, sighting('own', 45, -123.22), published[2]!);
    expect(segment2ties(segment)).toEqual([]);
    // the head falls to the last sighting, with no tie to speak for the bout
    expect(head(segment).id).toBe('own');
  });

  test('before the first sighting of a track that begins with a bout: the start tie is dropped', () => {
    const startTie: [number, number][] = [[-123.35, 48.5], [-123.30, 48.5]];
    const segment = segmentOf(bout('b0', 0, -123.4, 48.5, {tie_start: startTie}), sighting('own', 5, -123.33), sighting('s1', 10, -123.30), sighting('s2', 40, -123.25));
    expect(segment2ties(segment)).toEqual([]);
  });

  test('in the middle: the published tie still holds', () => {
    const segment = segmentOf(s1, sighting('own', 15, -123.28), s2, published[2]!);
    expect(segment2ties(segment)).toHaveLength(1);
  });

  test('daySegments keeps a published bout\'s area and tie, and puts the own sighting where its time says', () => {
    const rows = published.map(o => ({...o, segment: 's1'}));
    const own = sighting('own', 45, -123.22);
    const [segment] = daySegments([...rows, own]);
    expect(segment!.occurrences.map(o => o.id)).toEqual(['s1', 's2', 'own', 'b']);
    expect(segment!.occurrences[3]!.tie).toEqual(tie);
  });
});

describe('the half-hour ring of a track whose latest report is an area (decision 126)', () => {
  const s1 = sighting('s1', 0, -123.30), s2 = sighting('s2', 30, -123.25);
  const tie: [number, number][] = [[-123.25, 48.5], [-123.19, 48.5]];
  const minutes = (m: number) => new Date(T0 + m * 60_000).toISOString();
  // 20 minutes after the bout ended, which is at +60 minutes; the species goes 6 km/h
  const nowMs = T0 + 80 * 60_000;
  const north = (ring: ReturnType<typeof imputedPositions>[number]) => (ring.geometry.coordinates as [number, number][])[0]!;
  const radiusKm = (ring: ReturnType<typeof imputedPositions>[number]) => (north(ring)[1] - 48.5) * 111.195;

  test('the hearing range grown by the swim since it ended, centred on the hydrophone, with a tie', () => {
    const rings = imputedPositions(segmentOf(s1, s2, bout('b', 60, -123.10, 48.5, {tie})), nowMs);
    expect(rings).toHaveLength(4);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.10, 4);
    expect(radiusKm(rings[0]!)).toBeCloseTo(6 + 6 / 3, 1);          // 6 km range + 20 minutes at 6 km/h
    expect(radiusKm(rings[2]!)).toBeCloseTo(6 + 6 * (1 / 3 + 0.5), 1); // and half an hour on
    expect(rings[1]!.properties).toEqual({label: 'heard here, now within 8 km'});
    expect(rings[3]!.properties).toEqual({label: 'in 30min'});
  });

  test('the same without a tie (the last sighting inside the range), still centred on the hydrophone', () => {
    const rings = imputedPositions(segmentOf(s1, s2, bout('b', 60, -123.26)), nowMs);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.26, 4);
    expect(radiusKm(rings[0]!)).toBeCloseTo(8, 1);
  });

  test('a track of one sighting and a bout, or of bouts only, has the ring too', () => {
    expect(radiusKm(imputedPositions(segmentOf(s1, bout('b', 60, -123.26)), nowMs)[0]!)).toBeCloseTo(8, 1);
    expect(radiusKm(imputedPositions(segmentOf(bout('b0', 0, -123.35), bout('b1', 60, -123.26)), nowMs)[0]!)).toBeCloseTo(8, 1);
  });

  test('the time is from the end of the bout, not its start', () => {
    const long = bout('long', 40, -123.26, 48.5, {observed_until: minutes(70)});
    expect(radiusKm(imputedPositions(segmentOf(s1, s2, long), nowMs)[0]!)).toBeCloseTo(6 + 6 * (10 / 60), 1);
  });

  test('of several areas, the one at the track\'s end: the one that ends latest', () => {
    const early = bout('early', 40, -123.0, 48.5, {observed_until: minutes(200)});
    const late = bout('late', 60, -123.26, 48.5, {observed_until: minutes(70)});
    // the earlier-starting one ends later, so it is the end area: its centre, and 20 minutes on its own end
    const rings = imputedPositions(segmentOf(s1, s2, early, late), T0 + 210 * 60_000);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.0, 4);
  });

  test('a track whose latest report is a sighting is as before: centred on it, aged from it, no range', () => {
    const rings = imputedPositions(segmentOf(s1, s2), T0 + 50 * 60_000);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.25, 4);
    expect(radiusKm(rings[0]!)).toBeCloseTo(2, 1);
    // a bout that ended before the last sighting started is not at the track's end
    expect(radiusKm(imputedPositions(segmentOf(s1, bout('early', 10, -123.0, 48.5, {observed_until: minutes(20)}), s2), T0 + 50 * 60_000)[0]!)).toBeCloseTo(2, 1);
  });

  test('a bout still being heard (it ends after now) has the range as it is, not a negative age', () => {
    const ongoing = bout('b', 60, -123.26, 48.5, {observed_until: minutes(120)});
    const rings = imputedPositions(segmentOf(s1, s2, ongoing), nowMs);
    expect(radiusKm(rings[0]!)).toBeCloseTo(6, 1);
    expect(rings[0]!.properties).toEqual({opacity: 1});
  });

  test('a track whose latest report is a sighting is as before for any time, one before its last sighting included', () => {
    const before = imputedPositions(segmentOf(s1, s2), T0 + 10 * 60_000);   // 20 minutes before the last sighting
    // not clamped: an age below zero makes rings of no size, as it always did
    expect(radiusKm(before[0]!)).toBeCloseTo(0, 2);
    expect(radiusKm(before[2]!)).toBeCloseTo(0.5 * 6 - 20 / 60 * 6, 1);
    expect(before[2]!.properties['opacity' as never]).toBeGreaterThan(1);
  });

  test('a bout that ended, then one sighting: the ring is round that sighting, as on main; one sighting alone has none', () => {
    const early = bout('early', 0, -123.0, 48.5, {observed_until: minutes(20)});
    const one = sighting('one', 60, -123.25);
    const rings = imputedPositions(segmentOf(early, one), T0 + 90 * 60_000);
    expect(rings).toHaveLength(4);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.25, 4);
    expect(radiusKm(rings[0]!)).toBeCloseTo(3, 1);     // 30 minutes at 6 km/h
    expect(rings[1]!.properties).toEqual({label: 'now at 6km/h'});
    expect(imputedPositions(segmentOf(one), T0 + 90 * 60_000)).toEqual([]);
  });

  test('the label rounds the radius up, so that "within" stays true', () => {
    const label = (hours: number) => imputedPositions(segmentOf(s1, s2, bout('b', 60, -123.10, 48.5, {tie})), T0 + 60 * 60_000 + hours * 3_600_000)[1]!.properties;
    expect(label(0.4 / 6)).toEqual({label: 'heard here, now within 7 km'});    // 6.4 km
    expect(label(1.47 / 6)).toEqual({label: 'heard here, now within 8 km'});   // 7.47 km
    expect(label(2 / 6)).toEqual({label: 'heard here, now within 8 km'});     // exactly 8 km
  });

  test('the label of a ring that is a hearing range grown by the swim says so, in whole kilometres; a sighting\'s ring keeps its wording', () => {
    const rings = imputedPositions(segmentOf(s1, s2, bout('b', 60, -123.10, 48.5, {tie})), nowMs);
    expect(rings[1]!.properties).toEqual({label: 'heard here, now within 8 km'});
    expect(rings[3]!.properties).toEqual({label: 'in 30min'});
    expect(imputedPositions(segmentOf(s1, s2), T0 + 50 * 60_000)[1]!.properties).toEqual({label: 'now at 6km/h'});
  });

  test('six hours after the bout ended there is no ring, as for a sighting', () => {
    expect(imputedPositions(segmentOf(s1, s2, bout('b', 60, -123.26)), T0 + 60 * 60_000 + 6 * 3_600_000)).toEqual([]);
  });
});

describe('which bout is at which end of a track (decision 126)', () => {
  const minutes = (m: number) => new Date(T0 + m * 60_000).toISOString();
  // a bout from 18:00 to 22:00 with sightings at 18:30, 20:00 and 21:20
  const long = bout('long', 0, -123.10, 48.5, {observed_until: minutes(240)});
  const sightings = [sighting('s1', 30, -123.30), sighting('s2', 120, -123.25), sighting('s3', 200, -123.20)];

  test('a long bout that starts before the first sighting and ends after the last is at both ends', () => {
    const areas = tieAreas([long, ...sightings]);
    expect(areas.start?.id).toBe('long');
    expect(areas.end?.id).toBe('long');
  });

  test('a bout that ends before the last sighting starts is at the end only if nothing else follows: it is not', () => {
    const early = bout('early', 10, -123.10, 48.5, {observed_until: minutes(60)});
    const areas = tieAreas([early, ...sightings]);
    expect(areas.start?.id).toBe('early');
    expect(areas.end).toBeUndefined();
  });

  test('of several at an end, the one that ends latest; at the start, the one that starts earliest', () => {
    const endsLate = bout('late', 100, -123.0, 48.5, {observed_until: minutes(400)});
    const endsSoon = bout('soon', 150, -123.0, 48.5, {observed_until: minutes(230)});
    const startsFirst = bout('first', 0, -123.0, 48.5, {observed_until: minutes(10)});
    const startsNext = bout('next', 5, -123.0, 48.5, {observed_until: minutes(100)});
    const areas = tieAreas([startsFirst, startsNext, ...sightings, endsSoon, endsLate].sort((a, b) => a.observed_at_ms - b.observed_at_ms));
    expect(areas.end?.id).toBe('late');
    expect(areas.start?.id).toBe('first');
  });

  test('the tie and the label follow: the long bout carries both ties, the label goes to its tie\'s end', () => {
    const endTie: [number, number][] = [[-123.20, 48.5], [-123.16, 48.5]];
    const startTie: [number, number][] = [[-123.34, 48.5], [-123.30, 48.5]];
    const segment = segmentOf(long, ...sightings);
    segment.occurrences[0] = {...long, tie: endTie, tie_start: startTie};
    expect(segment2ties(segment).map(f => [f.properties.end, f.geometry.coordinates])).toEqual([['start', startTie], ['end', endTie]]);
    const placed = placeInSegment(segment);
    expect(placed.find(o => o.isLast)).toMatchObject({id: 'long', headAt: [-123.16, 48.5]});
    expect(headOf(segment.occurrences)!.id).toBe('long');
  });

  test('a bout that starts after the last sighting starts, with the sighting\'s tie, is the end', () => {
    const after = bout('after', 250, -123.1);
    expect(tieAreas([...sightings, after]).end?.id).toBe('after');
  });

  test('the card focuses the head as the map draws it: the last sighting when no tie speaks for the bout', () => {
    expect(headOf([...sightings, bout('b', 250, -123.1)])!.id).toBe('s3');
  });
});

// The cases the preview card's drawing runs too (infra/lib/card-renderer/caption.test.ts).
import shared from '../test/track-drawing.json' with { type: 'json' };

type SharedReport = {id: string, at: number, until?: number, lon: number, lat: number, area_m?: number, relays?: string, leg?: number[][], tie?: number[][], tie_start?: number[][], gap?: boolean,
  segment?: string, follows?: string, meets?: string, meet_leg?: number[][], own?: boolean};
type SharedCase = {name: string, track?: string, lines: number[][][], arrows?: number, ties: number[][][], head: string, headAt?: number[], ring?: string, first?: string, reports: SharedReport[]};
const cases = shared as unknown as {cases: SharedCase[]};

/** The links the build writes under today's rule: each published report follows the one before it in its segment, oldest first and then by id. */
function withTodaysLinks(reports: SharedReport[]): SharedReport[] {
  const before = new Map<string, string>();
  const bySegment = new Map<string, SharedReport[]>();
  for (const r of reports) if (!r.own) bySegment.set(r.segment ?? 's', [...bySegment.get(r.segment ?? 's') ?? [], r]);
  for (const members of bySegment.values()) {
    const sorted = members.toSorted((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sorted.forEach((r, i) => { if (i > 0) before.set(r.id, sorted[i - 1]!.id); });
  }
  return reports.map(r => before.has(r.id) ? {...r, follows: before.get(r.id)!} : r);
}

describe('the shared drawing cases (test/track-drawing.json)', () => {
  for (const c of cases.cases) {
    const linked = c.reports.some(r => r.follows !== undefined || r.meets !== undefined);
    for (const [how, given] of linked ? [['', c.reports]] as const : [['', c.reports], [", with today's links", withTodaysLinks(c.reports)]] as const) {
      test(c.name + how, () => {
        const reports = given.map(r => report(r.id, r.at, r.lon, r.lat, {
          ...(!r.own && {segment: r.segment ?? 's'}),
          ...(r.until !== undefined && {observed_until: new Date(T0 + r.until * 60_000).toISOString()}),
          ...(r.area_m && {area_m: r.area_m, provider_slug: 'orcasound'}),
          ...(r.relays && {relays: r.relays}),
          ...('gap' in r && {gap: true as const}),
          ...('leg' in r && {leg: r.leg as [number, number][]}),
          ...('tie' in r && {tie: r.tie as [number, number][]}),
          ...('tie_start' in r && {tie_start: r.tie_start as [number, number][]}),
          ...(r.follows !== undefined && {follows: r.follows}),
          ...(r.meets !== undefined && {meets: r.meets}),
          ...('meet_leg' in r && {meet_leg: r.meet_leg as [number, number][]}),
        }));
        const track = c.track ?? 's';
        const segment = daySegments(reports).find(s => s.occurrences.some(o => o.segment === track))!;
        const line = segment2travelLine(segment);
        const pieces = !line ? [] : line.geometry.type === 'MultiLineString' ? line.geometry.coordinates : [line.geometry.coordinates];
        expect(pieces).toEqual(c.lines);
        expect(segment2ties(segment).map(f => f.geometry.coordinates)).toEqual(c.ties);
        if (c.arrows !== undefined) expect(travelArrows(segment)).toHaveLength(c.arrows);
        const placed = placeInSegment(segment).find(o => o.isLast)!;
        expect(placed.id).toBe(c.head);
        expect(placed.headAt).toEqual('headAt' in c ? c.headAt : undefined);
        if (c.first !== undefined) expect(placeInSegment(segment).filter(o => o.isFirst).map(o => o.id)).toEqual([c.first]);
        // A card that focuses the head finds the one the map labels.
        expect(headOf(segment.occurrences, segment.links)!.id).toBe(c.head);
        if (c.ring !== undefined) {
          // Ten minutes after the last report ends, the ring is round the head's chain's end: its northernmost point is due north of the centre.
          const rings = imputedPositions(segment, T0 + (Math.max(...given.map(r => r.until ?? r.at)) + 10) * 60_000);
          expect(rings).not.toHaveLength(0);
          expect((rings[0]!.geometry.coordinates as [number, number][])[0]![0]).toBeCloseTo(given.find(r => r.id === c.ring)!.lon, 6);
        }
      });
    }
  }
});

test("a day no report of which has a segment (a tab's own sightings, before the day's first build) is joined and drawn in time order", () => {
  const [segment, ...rest] = daySegments([report('c', 20, -123.2, 48.5), report('a', 0, -123.3, 48.5), report('b', 10, -123.25, 48.5)]);
  expect(rest).toEqual([]);
  expect(segment2travelLine(segment!)!.geometry.coordinates).toEqual([[-123.3, 48.5], [-123.25, 48.5], [-123.2, 48.5]]);
});

describe('a report that only relays a hydrophone (decision 128)', () => {
  const relayed = (id: string, minutes: number, lon: number, lat = 48.56) => sighting(id, minutes, lon, lat, {relays: 'sunset-bay'});
  const s1 = sighting('s1', 0, -123.30), s2 = sighting('s2', 30, -123.25);
  const north = (ring: ReturnType<typeof imputedPositions>[number]) => (ring.geometry.coordinates as [number, number][])[0]!;

  test('it is neither a sighting nor an area, and stays in the track', () => {
    expect(isRelayed(relayed('r', 10, -123.27))).toBe(true);
    expect(isRelayed(sighting('s', 0, -123.2))).toBe(false);
    expect(isRelayed({})).toBe(false);
    expect(isArea(relayed('r', 10, -123.27))).toBe(false);
    const segment = segmentOf(s1, relayed('r', 10, -123.27), s2);
    expect(segment.occurrences).toHaveLength(3);
    expect(head(segment).segmentLength).toBe(3);
  });

  test('the half-hour ring follows the reports that remain: the last sighting, aged from its own time', () => {
    const late = relayed('r', 100, -123.10);
    const rings = imputedPositions(segmentOf(s1, s2, late), T0 + 80 * 60_000);
    expect(rings).toHaveLength(4);
    expect(north(rings[0]!)[0]).toBeCloseTo(-123.25, 4);
    // 50 minutes after the last sighting at 6 km/h, not 20 minutes after the relayed report would be
    expect((north(rings[0]!)[1] - 48.5) * 111.195).toBeCloseTo(6 * 50 / 60, 1);
    expect(rings[1]!.properties).toEqual({label: 'now at 6km/h'});
  });

  test('a sighting and a relayed report have no ring: the track has one report that remains', () => {
    expect(imputedPositions(segmentOf(s1, relayed('r', 10, -123.27)), T0 + 40 * 60_000)).toEqual([]);
  });

  test('a bout later than the relayed report is still the end area, and a relayed report makes no tie of its own', () => {
    const b = bout('b', 60, -123.10, 48.5, {tie: [[-123.25, 48.5], [-123.19, 48.5]]});
    const segment = segmentOf(s1, s2, relayed('r', 45, -123.2), b);
    expect(tieAreas(segment.occurrences).end?.id).toBe('b');
    expect(segment2ties(segment).map(f => f.geometry.coordinates)).toEqual([[[-123.25, 48.5], [-123.19, 48.5]]]);
    expect(head(segment)).toMatchObject({id: 'b', headAt: [-123.19, 48.5]});
  });

  test('without a published tie the label stays on the last sighting, not on a relayed report after it', () => {
    expect(head(segmentOf(s1, s2, relayed('r', 45, -123.2))).id).toBe('s2');
  });

  test('a track of a bout and a relayed report after it has the label on the bout; of relayed reports only, on the last', () => {
    expect(head(segmentOf(bout('b', 0, -123.26), relayed('r', 30, -123.2))).id).toBe('b');
    expect(head(segmentOf(relayed('r1', 0, -123.26), relayed('r2', 30, -123.2))).id).toBe('r2');
    expect(headOf([bout('b', 0, -123.26), relayed('r', 30, -123.2)])!.id).toBe('b');
  });

  test('a tab\'s own sighting is read as the build reads it: no accuracy of its own, no direction chosen, near the hydrophone', () => {
    const own = (extra: Record<string, unknown>) => ownOccurrence({id: 'own', observed_at: '2026-11-20T19:00:00Z', location: {lon: -122.34, lat: 47.87}, observed_from: null,
      body: '[Orcasound] J pod calls on Sunset Bay hydrophone', count: null, direction: null, url: null, entity_id: 'SSA:1', accuracy: null,
      photos: [], contributor_id: 1, updated_at: '2026-11-20T19:00:00Z', ...extra}, {name: 'Ann'}, undefined);
    expect(own({}).relays).toBe('sunset-bay');
    expect(own({accuracy: 290})).not.toHaveProperty('relays');
    // the direction its author chose in the form is a position of its own
    expect(own({direction: 'north'})).not.toHaveProperty('relays');
    expect(own({location: {lon: -123.2, lat: 48.5}})).not.toHaveProperty('relays');
  });
});
