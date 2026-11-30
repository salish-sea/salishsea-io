import { describe, expect, test } from 'vitest';
import type { AnimalName } from './catalog.ts';
import {
  ago, animalsLabel, axisLabels, findStretch, latestStretch, markSide, insertStretches, markLines, parseStretchParam, stretchClock, stretchesWithin, stretchParam,
  LABEL_GAP_PX, stripSpan, taxonLabel, taxonParts, type Names,
} from './stretches.ts';
import type { Stretch, StretchDay, StretchHydrophone } from './types.ts';

const name = (entity_id: string, common_name: string, sci: string): [string, AnimalName] =>
  [entity_id, {entity_id, common_name, taxon_entity_id: entity_id, taxon_common_name: common_name, inaturalist_scientific_name: sci}];
const names: Names = new Map([
  name('SSA:0000900', 'Killer whale', 'Orcinus orca'),
  name('SSA:0000010', 'Southern Resident killer whale', 'Orcinus orca ater'),
  name('SSA:0000002', "Bigg's killer whale", 'Orcinus orca rectipinnus'),
  name('SSA:0000901', 'Humpback whale', 'Megaptera novaeangliae'),
  name('SSA:0000934', 'Cetacean', 'Cetacea'),
]);

const stretch = (over: Partial<Stretch>): Stretch => ({
  hydrophone: 'feed_A', species: 'SSA:0000900', started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T13:00:00+00:00',
  detections: 10, confirmed: 0, taxa: {'SSA:0000010': {detections: 10, confirmed: 0}}, whale_only: {detections: 0, confirmed: 0},
  ...over,
});
const hydrophone = (over: Partial<StretchHydrophone> = {}): StretchHydrophone => ({
  id: 'feed_A', slug: 'andrews-bay', name: 'Andrews Bay', location: {lon: -123.17, lat: 48.55}, hearing_range_m: 5000, overlaps: [], detections: [], ...over,
});
const dayOf = (stretches: Stretch[], hydrophones = [hydrophone()]): StretchDay => ({hydrophones, stretches, species: {}});

describe('what a stretch is called', () => {
  test('a confirmed ecotype first, the detectors\' unanswered claims after it with a question mark', () => {
    const s = stretch({taxa: {'SSA:0000002': {detections: 30, confirmed: 0}, 'SSA:0000010': {detections: 5, confirmed: 2}}});
    expect(taxonParts(s, names).map(p => p.label)).toEqual(['Southern Resident', "Bigg's"]);
    expect(animalsLabel(s, names)).toBe("Killer whale: Southern Resident, Bigg's?");
  });
  test('with no ecotype named, the species', () => {
    expect(animalsLabel(stretch({species: 'SSA:0000901', taxa: {'SSA:0000901': {detections: 3, confirmed: 3}}}), names)).toBe('Humpback whale');
  });
  test('a whale-only stretch is "Whale", not Cetacean (decision 125)', () => {
    expect(animalsLabel(stretch({species: 'SSA:0000934', taxa: {'SSA:0000934': {detections: 3, confirmed: 0}}}), names)).toBe('Whale');
  });
  test('times are on the Pacific clock', () => {
    expect(stretchClock(stretch({}))).toBe('04:00–05:00');
    expect(stretchClock(stretch({ended_at: '2026-11-19T12:00:00+00:00'}))).toBe('04:00');
  });
});

describe('the lines of a hydrophone\'s mark', () => {
  const killer = (hour: number, confirmed: number) => stretch({
    started_at: `2026-11-19T${hour}:00:00+00:00`, ended_at: `2026-11-19T${hour}:30:00+00:00`, detections: 4, confirmed,
  });
  const humpback = (hour: number, confirmed: number) => stretch({
    species: 'SSA:0000901', taxa: {'SSA:0000901': {detections: 4, confirmed}},
    started_at: `2026-11-19T${hour}:00:00+00:00`, ended_at: `2026-11-19T${hour}:30:00+00:00`, detections: 4, confirmed,
  });

  test('one line for each species, speaking for its latest stretch, with its unconfirmed detections counted', () => {
    const [line] = markLines(dayOf([killer(10, 1), killer(12, 0), killer(14, 0)]), 'feed_A', names);
    expect(line).toMatchObject({species: 'SSA:0000900', unconfirmed: 11, confirmed: true});
    expect(line!.stretch.started_at).toBe('2026-11-19T14:00:00+00:00');
  });
  test('confirmed lines first, then the most recently heard, at most three', () => {
    const lines = markLines(dayOf([killer(10, 0), humpback(11, 0), humpback(9, 2),
      stretch({species: 'SSA:0000934', taxa: {'SSA:0000934': {detections: 1, confirmed: 0}}, started_at: '2026-11-19T15:00:00+00:00', ended_at: '2026-11-19T15:00:00+00:00'}),
      stretch({species: 'SSA:0000905', taxa: {'SSA:0000905': {detections: 1, confirmed: 0}}, started_at: '2026-11-19T08:00:00+00:00', ended_at: '2026-11-19T08:00:00+00:00'})]), 'feed_A', names);
    expect(lines.map(l => l.species)).toEqual(['SSA:0000901', 'SSA:0000934', 'SSA:0000900']);
  });
  test('a line with no confirmed detection is unconfirmed', () => {
    expect(markLines(dayOf([killer(10, 0)]), 'feed_A', names)[0]!.confirmed).toBe(false);
  });
  test('another hydrophone\'s stretches are not on the line', () => {
    expect(markLines(dayOf([stretch({hydrophone: 'feed_B'})]), 'feed_A', names)).toEqual([]);
  });
});

test('the stretch heard most recently at a hydrophone, whatever its species', () => {
  const a = stretch({started_at: '2026-11-19T10:00:00+00:00', ended_at: '2026-11-19T11:00:00+00:00'});
  const b = stretch({species: 'SSA:0000901', started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T12:30:00+00:00'});
  const other = stretch({hydrophone: 'feed_B', ended_at: '2026-11-19T20:00:00+00:00'});
  expect(latestStretch(dayOf([a, b, other]), 'feed_A')).toBe(b);
  expect(latestStretch(dayOf([]), 'feed_A')).toBeUndefined();
});

test('how long ago', () => {
  const now = Date.parse('2026-11-19T12:00:00Z');
  expect(ago(now - 20_000, now)).toBe('just now');
  expect(ago(now - 2 * 60_000, now)).toBe('2 min ago');
  expect(ago(now - 65 * 60_000, now)).toBe('1 h 5 min ago');
  expect(ago(now - 120 * 60_000, now)).toBe('2 h ago');
});

describe('the address of a stretch', () => {
  const s = stretch({started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T13:00:00+00:00'});
  const day = dayOf([s, stretch({species: 'SSA:0000901', started_at: '2026-11-19T12:10:00+00:00', ended_at: '2026-11-19T12:20:00+00:00'})]);

  test('names the hydrophone by its slug, the species by its number and a moment in whole seconds', () => {
    expect(stretchParam(s, hydrophone())).toBe('andrews-bay.0000900.1795089600');
    expect(parseStretchParam('andrews-bay.0000900.1795089600')).toEqual({hydrophone: 'andrews-bay', species: 'SSA:0000900', at: 1795089600});
  });
  test('refuses what is not one', () => {
    for (const bad of [null, '', 'andrews-bay', 'andrews-bay.0000900', 'Andrews Bay.0000900.5', 'a.12.5']) expect(parseStretchParam(bad)).toBeNull();
  });
  test('opens the stretch of that species there that contains the moment, whichever way it has grown since', () => {
    const link = parseStretchParam(stretchParam(s, hydrophone()))!;
    expect(findStretch(day, link)).toBe(s);
    const grown = dayOf([{...s, started_at: '2026-11-19T11:00:00+00:00', ended_at: '2026-11-19T15:00:00+00:00'}]);
    expect(findStretch(grown, link)).toBe(grown.stretches[0]);
  });
  test('finds nothing when no stretch of that species contains it any more', () => {
    const link = parseStretchParam(stretchParam(s, hydrophone()))!;
    expect(findStretch(dayOf([{...s, started_at: '2026-11-19T13:30:00+00:00', ended_at: '2026-11-19T14:00:00+00:00'}]), link)).toBeUndefined();
    expect(findStretch(dayOf([{...s, species: 'SSA:0000901'}]), link)).toBeUndefined();
    expect(findStretch({...day, hydrophones: []}, link)).toBeUndefined();
  });
});

describe('the list', () => {
  test('a stretch goes among the cards by its last detection, newest first', () => {
    const items = [{ms: 30, k: 'a'}, {ms: 20, k: 'b'}, {ms: 10, k: 'c'}];
    const at = (ms: number) => stretch({ended_at: new Date(ms).toISOString()});
    const merged = insertStretches(items, [at(25), at(5), at(35)]);
    expect(merged.map(i => 'stretch' in i ? `s${i.ms}` : i.k)).toEqual(['s35', 'a', 's25', 'b', 'c', 's5']);
  });
  test('a card as new as the stretch comes first', () => {
    const merged = insertStretches([{ms: 20, k: 'a'}], [stretch({ended_at: new Date(20).toISOString()})]);
    expect(merged.map(i => 'stretch' in i ? 's' : i.k)).toEqual(['a', 's']);
  });
});

describe('the region', () => {
  const h2 = hydrophone({id: 'feed_B', slug: 'far', location: {lon: -122.3, lat: 47.3}, detections: [[1, 'SSA:0000900', 1, 0]], overlaps: ['feed_A']});
  const h1 = hydrophone({overlaps: ['feed_B'], detections: [[1, 'SSA:0000900', 0, 1], [2, 'SSA:0000900', 0, 1]]});
  const day = dayOf([stretch({hydrophone: 'feed_B'}), stretch({})], [h1, h2]);

  test('keeps the hydrophones inside it, with their stretches, and renumbers the ticks', () => {
    const inside = stretchesWithin(day, [-124, 48, -122, 49]);
    expect(inside.hydrophones.map(h => h.id)).toEqual(['feed_A']);
    expect(inside.stretches).toHaveLength(1);
    expect(inside.hydrophones[0]!.overlaps).toEqual([]);
    // The stretch the ticks were counted on was the second of two; the first is gone.
    expect(inside.hydrophones[0]!.detections.map(t => t[3])).toEqual([0, 0]);
  });
  test('everywhere keeps all of it', () => {
    expect(stretchesWithin(day, null)).toBe(day);
  });
});

describe('the strip\'s axis', () => {
  const t = (iso: string) => Date.parse(iso);
  test('covers the stretch with a tenth of its length either side', () => {
    const {startMs, endMs} = stripSpan({started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T16:00:00+00:00'});
    expect(startMs).toBe(t('2026-11-19T11:36:00Z'));
    expect(endMs).toBe(t('2026-11-19T16:24:00Z'));
  });
  test('is at least ten minutes, so a single detection can be read', () => {
    const {startMs, endMs} = stripSpan({started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T12:00:00+00:00'});
    expect(endMs - startMs).toBe(10 * 60_000);
    expect(startMs).toBe(t('2026-11-19T11:55:00Z'));
  });
  test('reaches a detection counted on the stretch that lies beyond it', () => {
    const {endMs} = stripSpan({started_at: '2026-11-19T12:00:00+00:00', ended_at: '2026-11-19T13:00:00+00:00'}, [t('2026-11-19T13:20:00Z') / 1000]);
    expect(endMs).toBeGreaterThan(t('2026-11-19T13:20:00Z'));
  });

  const labelsFor = (from: string, to: string, px?: number) => axisLabels(t(from), t(to), px);
  const clocks = (from: string, to: string, px?: number) => labelsFor(from, to, px).map(l => l.label);

  test('is labelled on the Pacific clock at a step that suits the span', () => {
    expect(clocks('2026-11-19T11:55:00Z', '2026-11-19T12:05:00Z')).toEqual(['03:55', '04:00', '04:05']);
    expect(clocks('2026-11-19T11:36:00Z', '2026-11-19T16:24:00Z')).toEqual(['04:00', '06:00', '08:00']);
  });
  test('a whole day has three labels or fewer', () => {
    expect(clocks('2026-11-19T08:00:00Z', '2026-11-20T08:00:00Z')).toEqual(['00:00', '12:00', '00:00']);
    for (const px of [150, 206, 400, 800]) expect(labelsFor('2026-11-19T08:00:00Z', '2026-11-20T08:00:00Z', px).length).toBeLessThanOrEqual(3);
  });

  test('every label fits: none leaves the track or lies within eight pixels of the next, on any width', () => {
    const spans: [string, string][] = [
      ['2026-11-19T12:00:00Z', '2026-11-19T12:01:00Z'], ['2026-11-19T12:00:00Z', '2026-11-19T12:10:00Z'],
      ['2026-11-19T11:49:00Z', '2026-11-19T13:36:00Z'],   // 03:49 to 05:36: a stretch of 04:02 to 05:48's size
      ['2026-11-19T12:02:00Z', '2026-11-19T13:48:00Z'],
      ['2026-11-19T12:00:00Z', '2026-11-19T12:40:00Z'], ['2026-11-19T11:36:00Z', '2026-11-19T16:24:00Z'],
      ['2026-11-19T12:00:00Z', '2026-11-19T23:50:00Z'], ['2026-11-19T08:00:00Z', '2026-11-20T08:00:00Z'],
    ];
    for (const [from, to] of spans) for (const px of [120, 150, 206, 300, 500]) {
      const labels = labelsFor(from, to, px);
      expect(labels.length, `${from} ${to} ${px}`).toBeGreaterThan(0);
      expect(labels.length).toBeLessThanOrEqual(4);
      labels.forEach((l, i) => {
        expect(l.x0, `${from} ${to} ${px}`).toBeGreaterThanOrEqual(-0.5);
        expect(l.x1, `${from} ${to} ${px}`).toBeLessThanOrEqual(px + 0.5);
        if (i) expect(labels[i - 1]!.x1 + LABEL_GAP_PX, `${from} ${to} ${px}`).toBeLessThanOrEqual(l.x0 + 1e-6);
      });
    }
  });

  test('a narrow card gets longer steps than a wide one: 04:02 to 05:48 (with its margin) is every half hour at 300px and every hour at 206px', () => {
    // The stretch's own span, with its tenth on each side.
    const {startMs, endMs} = stripSpan({started_at: '2026-11-19T12:02:00+00:00', ended_at: '2026-11-19T13:48:00+00:00'});
    expect(axisLabels(startMs, endMs, 300).map(l => l.label)).toEqual(['04:00', '04:30', '05:00', '05:30']);
    expect(axisLabels(startMs, endMs, 206).map(l => l.label)).toEqual(['04:00', '05:00']);
  });
  test('names a tick\'s taxon as a row is named', () => {
    const species = {'SSA:0000010': 'SSA:0000900', 'SSA:0000900': 'SSA:0000900', 'SSA:0000934': 'SSA:0000934'};
    expect(taxonLabel(names, species, 'SSA:0000010')).toBe('Southern Resident');
    expect(taxonLabel(names, species, 'SSA:0000900')).toBe('Killer whale');
    expect(taxonLabel(names, species, 'SSA:0000934')).toBe('Whale');
  });
});

describe('which side a hydrophone\'s label is on', () => {
  const west = hydrophone({id: 'feed_W', location: {lon: -123.18, lat: 48.56}, overlaps: ['feed_E']});
  const east = hydrophone({id: 'feed_E', location: {lon: -123.16, lat: 48.54}, overlaps: ['feed_W']});
  test('on the left of a hydrophone with an overlapping neighbour to its east, else on the right', () => {
    const both = dayOf([], [west, east]);
    expect(markSide(both, west)).toBe('left');
    expect(markSide(both, east)).toBe('right');
  });
  test('changes when the neighbour is not in the day, so a kept marker has to be made again', () => {
    expect(markSide(dayOf([], [west]), west)).toBe('right');
  });
});

describe('a link\'s hydrophone and the region', () => {
  const near = hydrophone({id: 'feed_A', slug: 'andrews-bay', location: {lon: -123.17, lat: 48.55}});
  const far = hydrophone({id: 'feed_B', slug: 'far', location: {lon: -122.3, lat: 47.3}});
  const day = dayOf([stretch({}), stretch({hydrophone: 'feed_B'})], [near, far]);
  test('is kept whatever the region, as a linked sighting is', () => {
    const inside = stretchesWithin(day, [-124, 48, -122, 49], 'far');
    expect(inside.hydrophones.map(h => h.id)).toEqual(['feed_A', 'feed_B']);
    expect(inside.stretches).toHaveLength(2);
  });
  test('with no link, the region decides', () => {
    expect(stretchesWithin(day, [-124, 48, -122, 49]).hydrophones.map(h => h.id)).toEqual(['feed_A']);
  });
});
