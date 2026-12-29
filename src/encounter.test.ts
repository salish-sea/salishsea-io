import { expect, test } from 'vitest';
import { dayEncounters, type DayOccurrence, type Encounter } from './encounter.ts';

const report = (id: string, observed_at: string, lon: number, lat: number, identifiers: string[], segment = 'a') => ({
  id, observed_at, segment, url: null, body: null, count: null, identifiers, vitality: null, location: {lon, lat}, photos: [],
  provider: 'Maplify', provider_slug: 'maplify', collection: 'Orca Network', direction: null, confirmation: 'confirmed',
  taxon: {scientific_name: 'Orcinus orca rectipinnus', vernacular_name: "Bigg's killer whale", species_id: 1, entity_id: null},
}) as unknown as DayOccurrence;

test("a calf first named on a track marks the encounter of each subject that wants it, its matriline's too (salish-fwyt.4.2)", () => {
  // newest first, as a day's file holds them: one track, the group named first, the calf later
  const rows = [report('b', '2026-10-01T17:30:00+00:00', -122.51, 47.34, ['T065A6']),
                report('a', '2026-10-01T17:00:00+00:00', -122.50, 47.33, ['T65As'])];
  const reportsOf = (id: string) => id === 'a' ? [{subject: 'T065As', via_group: null}, {subject: 'T065A6', via_group: 'T065A'}]
    : [{subject: 'T065A6', via_group: null}];
  const firstsOf = (id: string) => id === 'b' ? [{label: 'T065A6', born: 2026, subjects: ['T065A6', 'T065As']}] : [];
  const encounters = new Map(dayEncounters('2026-10-01', rows, reportsOf, firstsOf));
  expect(encounters.get('T065As')!.firsts).toEqual([{label: 'T065A6', born: 2026}]);
  expect(encounters.get('T065A6')!.firsts).toEqual([{label: 'T065A6', born: 2026}]);
  // and none without one
  expect(new Map(dayEncounters('2026-10-01', rows, reportsOf)).get('T065As')).not.toHaveProperty('firsts');
});

test("a day's groups are the day file's, by the segment the build gave each report, oldest report first", () => {
  // two reports at one spot that the file says are two groups, and a third that it puts with the first
  const rows = [report('c', '2026-10-01T18:00:00+00:00', -122.50, 47.33, [], 'a'),
                report('b', '2026-10-01T17:30:00+00:00', -122.50, 47.33, [], 'b'),
                report('a', '2026-10-01T17:00:00+00:00', -122.50, 47.33, [], 'a')];
  const encounters = dayEncounters('2026-10-01', rows, () => [{subject: 'x', via_group: null}]);
  expect(encounters.map(([, e]) => e.ids)).toEqual([['a', 'c'], ['b']]);
  expect(encounters.map(([, e]) => [e.start, e.end])).toEqual([
    ['2026-10-01T17:00:00+00:00', '2026-10-01T18:00:00+00:00'], ['2026-10-01T17:30:00+00:00', '2026-10-01T17:30:00+00:00']]);
});

test('a day file from before the build wrote segments is refused', () => {
  const {segment: _segment, ...bare} = report('a', '2026-10-01T17:00:00+00:00', -122.50, 47.33, []) as unknown as Record<string, unknown>;
  expect(() => dayEncounters('2026-10-01', [bare as unknown as DayOccurrence], () => [])).toThrow(/no segment/);
});

test('reports made at the same moment are in the order of their ids, whatever order the file gives them', () => {
  // Production has 1,183 segments with reports made at the same moment; their order sets an
  // encounter's ids and identifiers, and the order of two groups whose oldest reports tie.
  const rows = [report('b', '2026-10-01T17:00:00+00:00', -122.50, 47.33, ['T65A'], 'a'),
                report('a', '2026-10-01T17:00:00+00:00', -122.50, 47.33, ['T65B'], 'a'),
                report('d', '2026-10-01T18:00:00+00:00', -123.50, 48.33, [], 'd'),
                report('c', '2026-10-01T18:00:00+00:00', -123.50, 48.33, [], 'c')];
  for (const order of [rows, [...rows].reverse()]) {
    const encounters = dayEncounters('2026-10-01', order, () => [{subject: 'x', via_group: null}]);
    expect(encounters.map(([, e]) => e.ids)).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(encounters[0]![1].identifiers).toEqual([['T65B'], ['T65A']]);
  }
});

test("a picture two of an encounter's reports carry is one of its photos, with the first report's page (decision 156)", () => {
  const picture = (n: number) => ({src: `https://example.org/${n}.jpg`, thumb: null, attribution: null});
  const carrying = (id: string, observed_at: string, ...photos: number[]) =>
    ({...report(id, observed_at, -122.5, 47.33, []), url: `https://example.org/${id}`, photos: photos.map(picture)}) as unknown as DayOccurrence;
  const rows = [carrying('b', '2026-10-01T17:30:00+00:00', 1, 2), carrying('a', '2026-10-01T17:00:00+00:00', 1)];
  const [[, encounter]] = dayEncounters('2026-10-01', rows, () => [{subject: 'x', via_group: null}]) as [[string, Encounter]];
  expect(encounter.photos.map(p => [p.src, p.href])).toEqual(
    [['https://example.org/1.jpg', 'https://example.org/a'], ['https://example.org/2.jpg', 'https://example.org/b']]);
});
