/**
 * The rule that lets a day's tracks branch, separate and meet (`branchingTracks`, decision 134),
 * one rule at a time. Most cases are laid out on a flat plane where a report's `lon` and `lat`
 * are kilometres east and north, so the distances are plain to read; 7 December 2026 is the
 * labelled day, measured by sea as the build would.
 */
import { describe, expect, test } from 'vitest';
import fs from 'node:fs';
import { branchingTracks, ecotypesOf, segmentIds, type DistanceM } from './segments.ts';
import { seaDistanceFor } from './sea-distance.ts';
import { areaRadiusM } from './segments.ts';
import { relaysHydrophone } from './relayed.ts';
import { loadWaterGrid } from '../scripts/read-path/water-mask.ts';
import type { Occurrence } from './types.ts';

/** Distance on the plane, coordinates read as kilometres. */
const flat: DistanceM = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 1000;

const ORCA = {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null};
const HUMPBACK = {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41244, entity_id: null};
const T0 = Date.parse('2026-12-07T18:00:00Z');

/** A report `minutes` after T0, `east` and `north` kilometres from the origin. */
function report(id: string, minutes: number, east: number, north: number, extra: Partial<Occurrence> = {}): Occurrence {
  const observed_at_ms = T0 + minutes * 60_000;
  return {
    id, url: null, attribution: null, body: null, count: null, direction: null,
    location: {lon: east, lat: north}, accuracy: null, photos: [],
    observed_at: new Date(observed_at_ms).toISOString(), observed_at_ms,
    observed_from: null, observed_until: null, certainty: null, confirmation: null, disagreements: null,
    vitality: null, taxon: ORCA, identifiers: [], contributor_id: null, observer: null,
    collection: null, source_url: null, organization: null, organization_url: null,
    provider: 'test', provider_slug: 'test',
    ...extra,
  } as Occurrence;
}

const run = (reports: Occurrence[], options = {}, distance: DistanceM = flat) => branchingTracks(reports, distance, options);
const place = (answer: ReturnType<typeof run>, id: string) => answer.reports.get(id)!;

// A track heading north fast, a at the origin and b 13 km north 45 minutes on; then c, 7.5 km south
// of a five minutes after b. b is 20.5 km from c, past the join's 20 km, so it refuses c; a is
// 7.5 km away and 50 minutes back, within the fork's 8 km and hour.
const a = report('a', 0, 0, 0), b = report('b', 45, 0, 13);
const forkingAt = (minutes: number, north: number, extra: Partial<Occurrence> = {}) => report('c', minutes, 0, north, extra);

describe('a fork', () => {
  test('a sighting the newest report refuses follows an earlier sighting of the branch', () => {
    const answer = run([a, b, forkingAt(50, -7.5)]);
    expect(place(answer, 'c')).toEqual({segment: 'a', follows: 'a'});
    expect(place(answer, 'b')).toEqual({segment: 'a', follows: 'a'});
    expect(answer.forks).toEqual([{report: 'c', follows: 'a', reports: 1}]);
  });

  test('not where the newest report takes it, even when an older one is nearer', () => {
    // From b: 4 km in 10 minutes; from a, 1 km in 30 minutes, which scores lower, but b takes it.
    const answer = run([report('a', 0, 0, 0), report('b', 20, 0, 5), report('c', 30, 0, 1)]);
    expect(place(answer, 'c')).toEqual({segment: 'a', follows: 'b'});
    expect(answer.forks).toEqual([]);
  });

  test('no further back than 8 km and 60 minutes', () => {
    expect(place(run([a, b, forkingAt(50, -8.2)]), 'c')).toEqual({segment: 'c'});
    expect(place(run([a, b, forkingAt(61, -7.5)]), 'c')).toEqual({segment: 'c'});
    expect(place(run([a, b, forkingAt(60, -7.5)]), 'c')).toEqual({segment: 'a', follows: 'a'});
  });

  test('killer whales only', () => {
    const humpbacks = [a, b, forkingAt(50, -7.5)].map(r => ({...r, taxon: HUMPBACK}));
    expect(run(humpbacks).forks).toEqual([]);
    expect(place(run(humpbacks), 'c')).toEqual({segment: 'c'});
  });

  test('never to or from a bout or a relayed report', () => {
    expect(run([a, b, forkingAt(50, -7.5, {relays: 'orcasound-lab'})]).forks).toEqual([]);
    expect(run([a, b, forkingAt(50, -7.5, {area_m: 2000})]).forks).toEqual([]);
    expect(run([{...a, area_m: 2000}, b, forkingAt(50, -7.5)]).forks).toEqual([]);
  });
});

describe('a meet', () => {
  // Two tracks: p heading north, then quiet; q 12 km east of it. m is 8 km from p's last report
  // and 4 km from q's, so it joins q, and p's quiet end meets it.
  const p1 = report('p1', 0, 0, 0), p2 = report('p2', 20, 0, 2);
  const q1 = report('q1', 10, 12, 2), m = report('m', 50, 8, 2);

  test("where a branch is quiet for an hour after a sighting, the next sighting of another within reach follows it too", () => {
    const answer = run([p1, p2, q1, m]);
    expect(place(answer, 'm')).toEqual({segment: 'p1', follows: 'q1', meets: 'p2'});
    expect(answer.meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: false}]);
    expect(place(answer, 'q1')).toEqual({segment: 'p1'});
  });

  test('not where the branch goes on within the hour', () => {
    const answer = run([p1, p2, q1, m, report('p3', 70, -1, 2)]);
    expect(place(answer, 'p3')).toEqual({segment: 'p1', follows: 'p2'});
    expect(answer.meets).toEqual([]);
    expect(place(answer, 'm').segment).toBe('q1');
  });

  test('not at a bout or a relayed report', () => {
    expect(run([p1, p2, q1, {...m, relays: 'orcasound-lab'}]).meets).toEqual([]);
    expect(run([p1, {...p2, area_m: 2000}, q1, m]).meets).toEqual([]);
  });

  test('only within the hour after the quiet branch\'s last report', () => {
    // m, 70 minutes after p2, joins q, and is too late to meet p.
    const late = report('m', 90, 8, 2);
    expect(place(run([p1, p2, q1, late]), 'm')).toEqual({segment: 'q1', follows: 'q1'});
    expect(run([p1, p2, q1, late]).meets).toEqual([]);
  });

  test('the first sighting in reach, not a later one', () => {
    // m2 follows m on q's track, a kilometre nearer p2 ten minutes on.
    const answer = run([p1, p2, q1, m, report('m2', 60, 7, 2)]);
    expect(place(answer, 'm2').follows).toBe('m');
    expect(answer.meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: false}]);
  });

  test('a branch quiet for an hour and then going on is met all the same', () => {
    // p3, 80 minutes after p2, follows it.
    const answer = run([p1, p2, q1, m, report('p3', 100, -1, 2)]);
    expect(place(answer, 'p3').follows).toBe('p2');
    expect(answer.meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: true}]);
  });

  test("names are read from the quiet branch as it stood, so a report after it doesn't bar the meet", () => {
    const answer = run([p1, p2, q1, m, report('p3', 100, -1, 2)], {animals: naming({m: [1], p3: [2]})});
    expect(answer.meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: true}]);
  });

  test("with the build's clock, only once an hour has passed since the quiet branch's last report", () => {
    const hour = 60 * 60_000;
    expect(run([p1, p2, q1, m], {now: p2.observed_at_ms + hour}).meets).toEqual([]);
    expect(run([p1, p2, q1, m], {now: p2.observed_at_ms + hour + 1}).meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: false}]);
    // A later report of the day shows the hour has passed, whatever the clock says.
    expect(run([p1, p2, q1, m, report('q2', 81, 12, 3)], {now: 0}).meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: false}]);
  });

  test('not between tracks naming different ecotypes', () => {
    const answer = run([{...p1, identifiers: ['J pod']}, p2, {...q1, identifiers: ["Bigg's"]}, m]);
    expect(answer.meets).toEqual([]);
    expect(place(answer, 'm').segment).toBe('q1');
  });

  test('not with a dead animal', () => {
    const answer = run([p1, p2, q1, {...m, vitality: 'dead'}]);
    expect(answer.meets).toEqual([]);
    expect(place(answer, 'm')).toEqual({segment: 'm'});
  });

  test("an offer a claim bars doesn't hold back another branch's meet", () => {
    // At 19:15 p2's hour is not up, but a cannot-link bars its offer to m, so r2, quiet since 18:10, meets m2 at 19:05.
    // s1 is 7 km from r2 two minutes after it, too fast to follow it, and m2 follows s1.
    const day = [p1, p2, q1, m, report('r1', 0, -20, 0), report('r2', 10, -20, 1), report('s1', 12, -27, 2), report('m2', 65, -24, 2)];
    const answer = run(day, {now: T0 + 75 * 60_000, cannotLinks: [['p2', 'm']]});
    expect(place(answer, 'm2').follows).toBe('s1');
    expect(answer.meets).toEqual([{report: 'm2', meets: 'r2', joinsTracks: true, resumes: false}]);
  });

  test('a sighting meets one quiet branch, the one with the lowest score', () => {
    // s is a second quiet track, 7 km west of p's end; n is between the two, and its own track (r, which
    // the plane's distance cuts off from the others, as land would) takes it. From p2, n scores
    // 3.5 km + 30 minutes; from s2, 3.5 km + 29 minutes.
    const s1 = report('s1', 0, -12, 2), s2 = report('s2', 21, -7, 2);
    const r1 = report('r1', 45, -3.5, 2.5), n = report('n', 50, -3.5, 2);
    // No route by sea between r1 and any report but n.
    const land: DistanceM = (x, y) => {
      const r1At = (z: readonly number[]) => z[0] === -3.5 && z[1] === 2.5;
      const nAt = (z: readonly number[]) => z[0] === -3.5 && z[1] === 2;
      return r1At(x) !== r1At(y) && !nAt(x) && !nAt(y) ? null : flat(x, y);
    };
    const answer = run([p1, p2, s1, s2, r1, n], {}, land);
    expect(place(answer, 'n')).toEqual({segment: 's1', follows: 'r1', meets: 's2'});
    expect(answer.meets).toEqual([{report: 'n', meets: 's2', joinsTracks: true, resumes: false}]);
    expect(place(answer, 'p1').segment).toBe('p1');
  });
});

describe('a separation by distance', () => {
  // After the fork at c, the track goes on north and the branch south. From 30 minutes after the
  // fork, each of the branch's reports is paired with the track's nearest in time, within 20 minutes.
  const sides = (south: number) => [
    a, b, forkingAt(50, -7.5),
    report('b2', 80, 0, 15), report('c2', 80, 0, -9),
    report('b3', 112, 0, 17), report('c3', 115, 0, south),
  ];

  test('a branch whose reports stay 10 km and more from the rest for over 30 minutes is a group of its own', () => {
    const answer = run(sides(-11));
    expect(['c', 'c2', 'c3'].map(id => place(answer, id).segment)).toEqual(['c', 'c', 'c']);
    expect(['a', 'b', 'b2', 'b3'].map(id => place(answer, id).segment)).toEqual(['a', 'a', 'a', 'a']);
    // It still follows the report it forked from: the line is drawn from there.
    expect(place(answer, 'c').follows).toBe('a');
    expect(answer.separations).toEqual([{report: 'c', why: 'distance'}]);
  });

  test('not before the pairs span more than 30 minutes', () => {
    expect(run(sides(-11).filter(r => r.id !== 'c3' && r.id !== 'b3')).separations).toEqual([]);
  });

  // Two sides heading north side by side: the trunk t along x = 0, and the branch s, forking at s1 from t0,
  // `west2` and `west3` km west of it. Each report keeps to its own side. Pairs: s2 with t2, s3 with t3.
  const abreast = (west2: number, west3: number, t3: [number, number] = [0, 10], s3: [number, number] = [-west3, 10]) => [
    report('t0', 0, 0, 0), report('t1', 30, 0, 6), report('s1', 35, -7.5, 0),
    report('t2', 70, 0, 8), report('s2', 70, -west2, 8),
    report('t3', 100, ...t3), report('s3', 102, ...s3),
  ];
  const separated = (day: Occurrence[]) => {
    const answer = run(day);
    // Each side keeps to itself, so only the distance test is at stake.
    expect(['s2', 's3', 't2', 't3'].map(id => place(answer, id).follows)).toEqual(['s1', 's2', 't1', 't2']);
    return answer.separations.length > 0;
  };

  test('at 10 km and more, apart; closer than 10 km, not', () => {
    expect(separated(abreast(11, 11))).toBe(true);
    expect(separated(abreast(9.5, 9.5))).toBe(false);
  });

  test('every pair must be 10 km apart, not some', () => {
    expect(separated(abreast(11, 9.5))).toBe(false);
  });

  test('only pairs made within 20 minutes of each other count', () => {
    // s3 is 8 km from t2, but 32 minutes after it; t3, two minutes before s3, has gone 12 km north.
    expect(separated(abreast(11, 0, [0, 20], [-8, 9]))).toBe(true);
  });

  test('only pairs of reports both made from 30 minutes after the fork count', () => {
    // tx, on the trunk at 64 minutes, a minute before the 30 minutes after s1 are up, is 7 km from s2, six minutes after it.
    const answer = run([...abreast(11, 11), report('tx', 64, -4, 7.5)]);
    expect(['tx', 't2', 's2'].map(id => place(answer, id).follows)).toEqual(['t1', 'tx', 's1']);
    expect(answer.separations).toEqual([{report: 's1', why: 'distance'}]);
  });

  test('every pair counts, not only each report with the nearest in time', () => {
    // x1 is 11 km from o1, two minutes before it, but 8 km from o2, twelve minutes after.
    const day = [report('a', 0, 0, 0), report('b', 40, 0, 2), report('c', 45, 0, -7), report('o1', 78, 0, 2), report('x1', 80, 0, -9),
      report('o2', 92, 0, -1), report('x2', 116, 0, -12), report('o3', 118, 0, 0)];
    const answer = run(day);
    expect(['c', 'x1', 'x2'].map(id => place(answer, id).follows)).toEqual(['a', 'c', 'x1']);
    expect(answer.separations).toEqual([]);
  });

  test("a meet with a third track doesn't join the two sides", () => {
    // t, a track to the south-east, falls quiet at t2; c3, 6 km from it a quarter of an hour on, meets it.
    const answer = run([...sides(-11), report('t1', 60, 6, -16), report('t2', 100, 5, -14)]);
    expect(answer.meets).toEqual([{report: 'c3', meets: 't2', joinsTracks: true, resumes: false}]);
    expect(answer.separations).toEqual([{report: 'c', why: 'distance'}]);
    expect(['c', 'c2', 'c3', 't1', 't2'].map(id => place(answer, id).segment)).toEqual(['c', 'c', 'c', 'c', 'c']);
    expect(['a', 'b', 'b2', 'b3'].map(id => place(answer, id).segment)).toEqual(['a', 'a', 'a', 'a']);
  });

  test('a fork whose sides only meets joined is tested again once the meets are cut', () => {
    // The sides abreast, 11 km apart: apart by distance. u, a track between them, starts at u0, which the claim
    // keeps off both sides; s3 meets u1, and t3 meets u2, so the sides are joined and the test is skipped.
    // The claim between t0 and u0 cuts both meets, and then the sides are apart.
    const day = [...abreast(11, 11), report('u0', 104, -5.5, 10), report('u1', 112, -7.5, 10), report('u2', 120, -3.5, 10)];
    const answer = run(day, {cannotLinks: [['t0', 'u0']]});
    expect(['u1', 'u2'].map(id => place(answer, id))).toEqual([{segment: 'u0', follows: 'u0', meets: 's3'}, {segment: 'u0', follows: 'u1', meets: 't3'}]);
    expect(answer.separations).toEqual([{report: 'u2', why: 'cannot-link'}, {report: 'u1', why: 'cannot-link'}, {report: 's1', why: 'distance'}]);
    expect(['s1', 's2', 's3', 't3'].map(id => place(answer, id).segment)).toEqual(['s1', 's1', 's1', 't0']);
  });

  test('a meet between the two sides joins them', () => {
    // t4 is 7 km from s3, the branch's quiet end, 28 minutes after it: too late to pair with it, near enough to meet it.
    const answer = run([...abreast(11, 11), report('t4', 130, -4, 12)]);
    expect(place(answer, 't4').follows).toBe('t3');
    expect(answer.meets).toEqual([{report: 't4', meets: 's3', joinsTracks: false, resumes: false}]);
    expect(answer.separations).toEqual([]);
  });

  test('7 December 2026: L pod, forking at 13:01 from the 12:18 report, is apart once the 14:40 report is in', () => {
    const at = (name: string) => new URL(`../scripts/read-path/fixtures/${name}`, import.meta.url).pathname;
    const bySea = seaDistanceFor(loadWaterGrid(at('water-mask/water-mask.png'), at('water-mask/water-mask.json')));
    const rows = (JSON.parse(fs.readFileSync(at('tracks/2026-12-07.json'), 'utf-8')) as Record<string, unknown>[]).map(row => {
      const area = areaRadiusM(row), relays = area === null ? relaysHydrophone(row) : null;
      return {...row, observed_at_ms: Date.parse(row['observed_at'] as string), ...(area !== null && {area_m: area}), ...(relays !== null && {relays})} as unknown as Occurrence;
    }).sort((x, y) => x.observed_at_ms - y.observed_at_ms);
    const fork = 'maplify:whale_alert:263945', from = 'maplify:whale_alert:263941', at1440 = rows.findIndex(r => r.id === 'maplify:whale_alert:263958');
    const day = branchingTracks(rows, bySea);
    expect(place(day, fork)).toMatchObject({segment: fork, follows: from});
    expect(day.separations).toEqual([{report: fork, why: 'distance'}]);
    const before = branchingTracks(rows.slice(0, at1440), bySea);
    expect(place(before, fork).segment).toBe(place(before, from).segment);
    expect(before.separations).toEqual([]);
    expect(branchingTracks(rows.slice(0, at1440 + 1), bySea).separations).toEqual([{report: fork, why: 'distance'}]);
  });
});

/** The `animals` option for the registered animals each report id names; a report not listed names none. */
const naming = (names: Record<string, number[]>) => (r: Occurrence) => names[r.id] ?? [];

describe('names choose between links, given the registered animals each report names', () => {
  // q is 10 km east of c, 50 minutes before it: q's track takes c (10 km + 50 minutes), but the
  // fork from a scores lower (7.5 km + 50 minutes), as on 22 March 2024 and 30 March 2025.
  const q = report('q', 0, 10, -7.5);
  const day = [a, q, b, forkingAt(50, -7.5)];

  test('without names, the fork wins', () => {
    expect(place(run(day), 'c')).toEqual({segment: 'a', follows: 'a'});
  });

  test("a fork loses to a branch's newest report that takes the report, where that branch names one of its animals and the fork's names others", () => {
    const answer = run(day, {animals: naming({a: [2], b: [2], q: [1], c: [1]})});
    expect(place(answer, 'c')).toEqual({segment: 'q', follows: 'q'});
    expect(answer.forks).toEqual([]);
  });

  test("the fork still wins where the newest report's branch names nobody", () => {
    const answer = run(day, {animals: naming({a: [2], b: [2], c: [1]})});
    expect(place(answer, 'c')).toEqual({segment: 'a', follows: 'a'});
    expect(answer.forks).toEqual([{report: 'c', follows: 'a', reports: 1}]);
  });

  test("a fork whose branch names nobody loses too", () => {
    const answer = run(day, {animals: naming({q: [1], c: [1]})});
    expect(place(answer, 'c')).toEqual({segment: 'q', follows: 'q'});
  });

  test('any branch end naming one of its animals counts, not only the lowest-scoring, and then the scores decide among the ends', () => {
    // n1, naming nobody, is 9 km from c, nearer than q's 10 km, so it scores lowest of the ends; the fork from a scores lower still.
    const answer = run([...day, report('n1', 0, -9, -7.5)], {animals: naming({a: [2], b: [2], q: [1], c: [1]})});
    expect(place(answer, 'c')).toEqual({segment: 'n1', follows: 'n1'});
    expect(answer.forks).toEqual([]);
  });

  test('every fork is considered: one whose branch names one of its animals may still win', () => {
    // u1 names c's animal; the fork from it (7.8 km) scores lower than q's end (10 km), though higher than a's (7.5 km).
    // u2 is u's newest, 15 km from c five minutes before it, so it refuses c.
    const forkingFromU = [...day, report('u1', 0, -7.8, -7.5), report('u2', 45, -7.8, 5.5)];
    const answer = run(forkingFromU, {animals: naming({a: [2], b: [2], q: [1], c: [1], u1: [1]})});
    expect(place(answer, 'c')).toEqual({segment: 'u1', follows: 'u1'});
    expect(answer.forks).toEqual([{report: 'c', follows: 'u1', reports: 1}]);
    // Where u names nobody, neither fork may win, and q's end takes c.
    expect(place(run(forkingFromU, {animals: naming({q: [1], c: [1]})}), 'c')).toEqual({segment: 'q', follows: 'q'});
  });

  // As in 'a meet': m joins q, and p's quiet end would meet it.
  const p1 = report('p1', 0, 0, 0), p2 = report('p2', 20, 0, 2);
  const q1 = report('q1', 10, 12, 2), m = report('m', 50, 8, 2);

  test('no meet between a sighting and a quiet branch that each name registered animals and share none', () => {
    const answer = run([p1, p2, q1, m], {animals: naming({p1: [2], m: [1]})});
    expect(answer.meets).toEqual([]);
    expect(place(answer, 'm')).toEqual({segment: 'q1', follows: 'q1'});
  });

  test('a meet where one side names nobody', () => {
    const answer = run([p1, p2, q1, m], {animals: naming({m: [1]})});
    expect(answer.meets).toEqual([{report: 'm', meets: 'p2', joinsTracks: true, resumes: false}]);
  });
});

describe('a separation by registered animals, an option', () => {
  // The two sides stay within 10 km, so only the names can separate them.
  const named = [a, b, forkingAt(50, -7.5), report('b2', 80, 0, 6), report('c2', 80, 0, -1)];
  const names: Record<string, number[]> = {b: [1], b2: [1, 2], c: [3], c2: [3]};
  const animals = naming(names);

  test('off unless asked for', () => {
    expect(run(named, {animals}).separations).toEqual([]);
    expect(place(run(named, {animals}), 'c2').segment).toBe('a');
  });

  test('a branch naming registered animals the rest do not, where both sides name some, is a group of its own', () => {
    const answer = run(named, {animals, namesSeparation: true});
    expect(answer.separations).toEqual([{report: 'c', why: 'names'}]);
    expect(place(answer, 'c2').segment).toBe('c');
  });

  test("the other side's reports from before the fork don't count", () => {
    // a, the report c forks from, names c's animal.
    expect(run(named, {animals: naming({...names, a: [3]}), namesSeparation: true}).separations).toEqual([{report: 'c', why: 'names'}]);
  });

  test('not where the sides share one', () => {
    expect(run(named, {animals: naming({...names, c2: [3, 2]}), namesSeparation: true}).separations).toEqual([]);
  });
});

describe('a dead animal', () => {
  test('joins no track, and no track joins it', () => {
    expect(place(run([a, report('d', 20, 0, 2, {vitality: 'dead'})]), 'd')).toEqual({segment: 'd'});
    expect(place(run([report('d', 0, 0, 0, {vitality: 'dead'}), report('e', 20, 0, 2)]), 'e')).toEqual({segment: 'e'});
  });

  test('does not fork', () => {
    const answer = run([a, b, forkingAt(50, -7.5, {vitality: 'dead'})]);
    expect(answer.forks).toEqual([]);
    expect(place(answer, 'c')).toEqual({segment: 'c'});
  });
});

describe('a cannot-link (decision 062)', () => {
  // a, then x following a, then b following x: one chain.
  const chain = [report('a', 10, 0, 0), report('x', 20, 0, 1), report('b', 30, 0, 2)];

  test('bars b from following a or any report after a on its branch', () => {
    expect(place(run(chain), 'b')).toEqual({segment: 'a', follows: 'x'});
    const answer = run(chain, {cannotLinks: [['a', 'b']]});
    expect(place(answer, 'b')).toEqual({segment: 'b'});
    expect(place(answer, 'x')).toEqual({segment: 'a', follows: 'a'});
  });

  test('b may follow a report before a, and then their branches are separate groups', () => {
    // From r, 3 km south of b's place and 25 minutes before it; r's branch went on to a and x.
    const answer = run([report('r', 5, 0, -1), ...chain], {cannotLinks: [['b', 'a']]});
    expect(place(answer, 'b')).toEqual({segment: 'b', follows: 'r'});
    expect(place(answer, 'a').segment).toBe('r');
    expect(answer.separations).toEqual([{report: 'b', why: 'cannot-link'}]);
  });

  test('bars b from following a report on a branch that forked after a', () => {
    // The fork scenario: c forks from a; d, half a kilometre from c ten minutes on, would follow it.
    const day = [a, b, forkingAt(50, -7.5), report('d', 60, 0, -8)];
    expect(place(run(day), 'd')).toEqual({segment: 'a', follows: 'c'});
    expect(place(run(day, {cannotLinks: [['a', 'd']]}), 'd')).toEqual({segment: 'd'});
  });

  test('where two links join them, the latest is cut', () => {
    // p falls quiet at p2. q0's track goes north to q1, and f1 forks from q0 at 18:40; f2 follows f1, and
    // meets p2 at 18:55. The meet is the later link, so it is cut, and f's branch stays with q.
    const day = [report('p1', 0, 0, 0), report('p2', 20, 0, 2), report('q0', 0, 14, 0), report('q1', 30, 14, 12),
      report('f1', 40, 9, 1), report('f2', 55, 7, 2)];
    const joined = run(day);
    expect(joined.forks).toEqual([{report: 'f1', follows: 'q0', reports: 2}]);
    expect(joined.meets).toEqual([{report: 'f2', meets: 'p2', joinsTracks: true, resumes: false}]);
    const answer = run(day, {cannotLinks: [['p1', 'q0']]});
    expect(answer.separations).toEqual([{report: 'f2', why: 'cannot-link'}]);
    expect(['p1', 'p2', 'q0', 'q1', 'f1', 'f2'].map(id => place(answer, id).segment)).toEqual(['p1', 'p1', 'q0', 'q0', 'q0', 'q0']);
  });
});

describe('the ecotype ban along a branch and those it descends from', () => {
  test("a report naming one ecotype joins no branch whose ancestors, up to the fork, name the other", () => {
    const answer = run([{...a, identifiers: ["Bigg's"]}, b, forkingAt(50, -7.5), report('z', 60, 0, -8, {identifiers: ['J pod']})]);
    expect(place(answer, 'z')).toEqual({segment: 'z'});
  });

  test("a fork whose two sides come to name different ecotypes is undone", () => {
    // b names Bigg's after the fork; the branch, which saw only a before it, takes a report naming J pod.
    const answer = run([a, {...b, identifiers: ["Bigg's"]}, forkingAt(50, -7.5), report('z', 60, 0, -8, {identifiers: ['J pod']})]);
    expect(place(answer, 'z')).toEqual({segment: 'c', follows: 'c'});
    expect(place(answer, 'c')).toEqual({segment: 'c'});
    expect(answer.unlinked).toEqual([{report: 'c', follows: 'a'}]);
    expect(answer.forks).toEqual([]);
  });

  test('sibling forks naming different ecotypes: the later ones naming the other ecotype are undone, and the rest stay', () => {
    // Four forks from a, which with b names nobody, each 7.5 km from a and refused by every branch's newest:
    // two naming J pod, then two naming Bigg's.
    const forks = [
      report('j1', 50, 0, -7.5, {identifiers: ['J pod']}), report('j2', 51, 7.5, 0, {identifiers: ['J pod']}),
      report('t1', 52, -7.5, 0, {identifiers: ["Bigg's"]}), report('t2', 53, 5.3, -5.3, {identifiers: ["Bigg's"]}),
    ];
    const answer = run([a, b, ...forks]);
    expect(answer.forks.map(f => f.report)).toEqual(['j1', 'j2']);
    expect(answer.unlinked).toEqual([{report: 't1', follows: 'a'}, {report: 't2', follows: 'a'}]);
    expect(['j1', 'j2', 't1', 't2'].map(id => place(answer, id).segment)).toEqual(['a', 'a', 't1', 't2']);
  });
});

describe('against today\'s rule, on random days', () => {
  // A small seeded generator, so a failure can be replayed.
  const random = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  const day = (next: () => number, taxon: typeof ORCA, n: number, km = 40, minutes = 600) => Array.from({length: n}, (_, i) =>
    report(`r${i}`, Math.floor(next() * minutes), next() * km, next() * km, {taxon, identifiers: next() < 0.15 ? [next() < 0.5 ? 'J pod' : "Bigg's"] : []}));

  test('a day of baleen whales is grouped as today', () => {
    const next = random(1);
    for (let i = 0; i < 200; i++) {
      const reports = day(next, HUMPBACK, 2 + Math.floor(next() * 30));
      const today = segmentIds(reports, flat);
      const groups = run(reports).reports;
      expect(reports.map(r => groups.get(r.id)!.segment), `day ${i}`).toEqual(reports.map(r => today.get(r.id)));
    }
  });

  test("every link runs back in time, and a group's id is its oldest report", () => {
    const next = random(2);
    for (let i = 0; i < 200; i++) {
      const reports = day(next, ORCA, 2 + Math.floor(next() * 30));
      const byId = new Map(reports.map(r => [r.id, r]));
      const answer = run(reports, {cannotLinks: next() < 0.5 ? [[reports[0]!.id, reports[reports.length - 1]!.id]] : []});
      const oldest = new Map<string, Occurrence>();
      for (const r of reports.toSorted((x, y) => x.observed_at_ms - y.observed_at_ms || (x.id < y.id ? -1 : 1))) {
        const {segment, follows, meets} = answer.reports.get(r.id)!;
        if (!oldest.has(segment)) oldest.set(segment, r);
        for (const earlier of [follows, meets]) if (earlier) expect(byId.get(earlier)!.observed_at_ms, `day ${i} ${r.id}`).toBeLessThanOrEqual(r.observed_at_ms);
        if (meets) expect(follows, `day ${i} ${r.id}`).toBeDefined();
      }
      for (const [segment, first] of oldest) expect(segment, `day ${i}`).toBe(first.id);
    }
  });

  test('built report by report, as the build sees a day, nothing once written is withdrawn but by a separation or an undone link', () => {
    // Denser days than above, so that forks and meets are common. Each moment's answer is worked out
    // from the reports so far, with the build's clock at the latest of them. A meet, like a fork, is undone
    // where a later report gives its two sides different ecotypes (decision 134).
    const next = random(3);
    let meetsSeen = 0;
    const ecotypesOfGroup = (reports: Occurrence[], answer: ReturnType<typeof run>, id: string) =>
      new Set(reports.filter(r => answer.reports.get(r.id)?.segment === answer.reports.get(id)!.segment).flatMap(r => [...ecotypesOf(r)]));
    const undoneMeet = (reports: Occurrence[], before: ReturnType<typeof run>, answer: ReturnType<typeof run>) =>
      before.meets.some(m => !answer.meets.some(n => n.report === m.report && n.meets === m.meets) && (() => {
        const [x, y] = [ecotypesOfGroup(reports, answer, m.meets), ecotypesOfGroup(reports, answer, m.report)];
        return x.size > 0 && y.size > 0 && ![...x].some(e => y.has(e));
      })());
    for (let i = 0; i < 150; i++) {
      const reports = day(next, ORCA, 5 + Math.floor(next() * 30), 15, 300).toSorted((x, y) => x.observed_at_ms - y.observed_at_ms || (x.id < y.id ? -1 : 1));
      let before: ReturnType<typeof run> | null = null;
      for (let k = 1; k <= reports.length; k++) {
        const now = reports[k - 1]!.observed_at_ms;
        if (k < reports.length && reports[k]!.observed_at_ms === now) continue;
        const answer = run(reports.slice(0, k), {now});
        meetsSeen += answer.meets.length;
        if (before && JSON.stringify([before.separations, before.unlinked]) === JSON.stringify([answer.separations, answer.unlinked]) &&
          !undoneMeet(reports.slice(0, k), before, answer)) {
          const at = `day ${i}, at ${reports[k - 1]!.id}`;
          // Whether the quiet branch went on after (`resumes`) may change; the meet may not.
          const written = (x: ReturnType<typeof run>) => x.meets.map(({report, meets, joinsTracks}) => ({report, meets, joinsTracks}));
          expect(written(answer), at).toEqual(expect.arrayContaining(written(before)));
          for (const [id, {segment, follows}] of before.reports) {
            // Groups only merge: whatever shared a group still does, and what each report follows stays.
            const mates = [...before.reports].filter(([, p]) => p.segment === segment).map(([other]) => answer.reports.get(other)!.segment);
            expect(new Set(mates).size, at).toBe(1);
            if (follows) expect(answer.reports.get(id)!.follows, at).toBe(follows);
          }
        }
        before = answer;
      }
    }
    expect(meetsSeen).toBeGreaterThan(100);
  });
});
