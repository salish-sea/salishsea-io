// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';

import { readerReading, readingPlace, type Corrections } from './review-decision.ts';
import { reportsOf, standingTextsOf, type ReportTime } from './facebook-reports.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';
import { addressId, correctDay, duration, GROUP_COLOURS, groupDay, groupsOf, listedRows, mergePosts, nearTown, NONE, postLabel, readDay, readPosts, refreshed,
  rowIds, speedStep, SPEED_STEPS, timeSource, type ReviewDay } from './review-day.ts';
import { at, BIGGS, comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, FIXTURE_SEAL, line, post, published } from './review-fixture.ts';
import { facebookUrl, type SeenPost } from './facebook-merged-post.ts';
import type { Occurrence } from './types.ts';
import { chosenPlace, reportEntity, reportToOccurrence } from './review-occurrence.ts';
import { clockText, excerpt, marked, onTrack, parseTime, sharedZone, timeOn, trackLines } from './review-text.ts';

const place = (name: string, kind: string, lon: number, lat: number): FinderPlace => ({name, kind, lon, lat, zoom: 11, otherNames: []});
const places = [
  place('Kayak Point', 'point', -122.367, 48.133), place('Camano Head', 'point', -122.368, 48.056),
  place('Camano Head', 'water', -123.0, 48.6), place('Hat Island', 'island', -122.32, 48.02),
  place('Mukilteo', 'town', -122.305, 47.944), place('Clinton', 'town', -122.356, 47.979),
  place('Point No Point', 'point', -122.527, 47.912), place('Double Bluff', 'point', -122.546, 47.968),
  place('Langley', 'town', -122.406, 48.04),
];
const finder = placeFinder(places);
const names = new Map(FIXTURE_NAMES.map(n => [n.entity_id, n]));
const reading = (posts: readonly SeenPost[], others: readonly Occurrence[] = [], date = FIXTURE_DAY) =>
  readDay({date, reads: readPosts(posts, finder), others, places, names});
type Made = Record<string, Corrections>;
const made = (corrections: Made) => new Map(Object.entries(corrections));
/** The day's groups before any correction shows, each report where it would be had no curator moved it. */
const grouped = (posts: readonly SeenPost[], others: readonly Occurrence[] = [], corrections: Made = {}) =>
  groupDay(reading(posts, others), made(corrections));
const build = (posts: readonly SeenPost[], others: readonly Occurrence[] = [], corrections: Made = {}) =>
  correctDay(grouped(posts, others, corrections), made(corrections));
const day = () => build(FIXTURE_POSTS, FIXTURE_PUBLISHED);
/** The reports of each group, in the order shown, by what follows the source in their ids. */
const members = (built: ReviewDay) => built.groups.map(g => g.rows.map(r => r.id.replace('facebook:', '')));
const rowOf = (built: ReviewDay, id: string) => built.groups.flatMap(g => g.rows).find(r => r.id === id)!;
const withThese = (ids: string[], at?: string, not_with: string[] = []) => ({group: {with: ids, not_with, ...(at && {at})}});
/** A post of orcas with these comments, each posted at the clock time it starts with. */
const orcas = (id: string, ...comments: [id: string, text: string][]) => titled(id, 'ORCAS (Port Susan)', ...comments);
const titled = (id: string, title: string, ...comments: [id: string, text: string][]) => post(id,
  [line(`Thursday, November 12th - ${title}`, 0)],
  comments.map(([commentId, text]) => comment(commentId, 'Wren Example', text.slice(0, 5), text)));
const maplify = (id: string, clock: string, lon: number, lat: number, segment = id) =>
  published(id, clock, lon, lat, BIGGS, {segment, body: 'Orcas'});
const groupOf = (built: ReviewDay, id: string) => built.groups.find(g => g.rows.some(r => r.id === id))!.id;
const read = () => reportsOf(FIXTURE_POSTS[0]!, finder, standingTextsOf(FIXTURE_POSTS));

describe('a report as an occurrence', () => {
  test('is put at the first place that says where the animals were', () => {
    const found = (name: string, role: 'animals' | 'destination', lon: number) => ({name, lon, lat: 48, spans: [] as [number, number][], roles: [role]});
    const places = [found('Toward', 'destination', -122.1), found('At', 'animals', -122.2)];
    expect(chosenPlace({places, thread: null})?.name).toBe('At');
    expect(chosenPlace({places: places.slice(0, 1), thread: null})?.name).toBe('Toward');
    expect(chosenPlace({places: [{name: 'Nowhere', unknown: true, spans: [], roles: ['animals']}], thread: null})).toBeNull();
  });

  test('takes its species from its codes, and its time and place from the reading', () => {
    const {reports, title} = read();
    const report = reports.find(r => r.key === '1')!;
    const occurrence = reportToOccurrence(report, title, names)!;
    expect(occurrence.taxon).toMatchObject({species_id: 41521, scientific_name: 'Orcinus orca rectipinnus'});
    expect(occurrence.observed_at_ms).toBe(Date.parse(`${FIXTURE_DAY}T10:25:00-08:00`));
    expect(occurrence.location).toEqual({lat: 48.056, lon: -122.368});
    expect(occurrence.provider_slug).toBe('facebook');
  });

  test('is none without a place or a time', () => {
    const {reports, title} = read();
    const report = reports.find(r => r.key === '1')!;
    expect(reportToOccurrence({...report, places: [], thread: null}, title, names)).toBeNull();
    expect(reportToOccurrence({...report, time: null}, title, names)).toBeNull();
  });

  test('names an entity from what the report or its title says', () => {
    const reading = {claims: [], taxa: []} as unknown as Parameters<typeof reportEntity>[0]['reading'];
    expect(reportEntity({reading, borrowed: {labels: ['J pod'], from: 'post'}, thread: null}, null)).toBe('SSA:0000010');
    expect(reportEntity({reading, borrowed: null, thread: null}, {date: FIXTURE_DAY, kind: 'humpbacks', group: null, region: null})).toBe('SSA:0000901');
    expect(reportEntity({reading, borrowed: null, thread: null}, null)).toBeNull();
  });
});

describe('the day', () => {
  test('groups reports as the join does, whatever post or source they are from', () => {
    const {groups} = day();
    expect(groups.map(g => g.label)).toEqual(['Biggs · Hat Island', 'Humpback · Double Bluff']);
    expect(groups[0]!.rows.map(r => r.id)).toEqual(['facebook:5', 'maplify:2', 'facebook:4', 'maplify:1', 'facebook:1',
      'facebook:901:0:10:05 - Orcas off Kayak Point heading south.']);
    expect(groups.map(g => g.colour)).toEqual(GROUP_COLOURS.slice(0, 2));
  });

  test('lists each group newest first and keeps what was left out of a post', () => {
    for (const group of day().groups) {
      const times = group.rows.map(r => r.at ?? -Infinity);
      expect(times).toEqual(times.toSorted((a, b) => b - a));
    }
    const left = day().posts.find(p => p.id === '901')!;
    expect(left.label).toBe('Orcas · Port Susan');
    expect(left.leftOut.map(l => l.kind)).toContain('thanks');
  });

  test('lists a post’s reports of another day apart from what was left out', () => {
    const late = post('903', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('21', 'Wren Example', '10:00', '10:00 orcas off Langley'),
      comment('22', 'Robin Sample', '10:00', 'Orcas off Langley', {postedAt: new Date(Date.parse(at('10:00')) + 86_400_000).toISOString()}),
    ]);
    const built = build([late]), [fold] = built.posts;
    expect(rowIds(built)).toEqual(['facebook:21']);
    expect(fold!.otherDay.map(r => r.key)).toEqual(['22']);
    expect(fold!.leftOut.map(l => l.key)).not.toContain('22');
    expect(fold!.reportIds).toEqual(['facebook:21', 'facebook:22']);
  });

  test('drops a post of another day that has no report of this one', () => {
    const other = reading(FIXTURE_POSTS, [], '2026-11-11');
    expect([other.rows, other.posts]).toEqual([[], []]);
  });

  test('lists only whales, and reports that may be of one, unless a curator has decided on another', () => {
    const seal = published('maplify:9', '10:00', -122.368, 48.056, FIXTURE_SEAL);
    const posts = [post('a', [line('Thursday, November 12th - SEA LIFE (Port Susan)', 0)], [
      comment('1', 'Wren Example', '10:00', '10:00 blows off Langley'), comment('2', 'Robin Sample', '11:00', '11:00 harbor seal off Langley')])];
    const read = reading(posts, [seal]);
    expect(listedRows(read, new Set()).map(r => r.id)).toEqual(['facebook:1']);
    expect(listedRows(read, new Set(['facebook:2'])).map(r => r.id)).toEqual(['facebook:1', 'facebook:2']);
    const built = groupDay(read);
    expect(built.posts[0]!.leftOut.filter(l => l.kind === 'not a whale').map(l => l.key)).toEqual(['2']);
    // what a poll brings keeps what the day's first showing left out, in its latest words, and once
    expect(refreshed(built, read).posts).toEqual(built.posts);
    const seals = (...comments: ReturnType<typeof comment>[]) =>
      refreshed(built, reading([{...posts[0]!, comments: [posts[0]!.comments[0]!, ...comments]}], [seal])).posts[0]!.leftOut.filter(l => l.kind === 'not a whale' || l.key === '2').map(l => [l.key, l.text]);
    expect(seals(comment('2', 'Robin Sample', '11:00', '11:00 two harbor seals off Langley'))).toEqual([['2', '11:00 two harbor seals off Langley']]);
    expect(seals()).toEqual([]);
  });

  test('measures each report from the one before it in its group, in a straight line', () => {
    const {groups, hops} = day();
    const orcas = groups[0]!;
    const oldest = orcas.rows.at(-1)!;
    expect(hops.has(oldest.id)).toBe(false);
    const next = orcas.rows.at(-2)!;
    const hop = hops.get(next.id)!;
    expect(hop.from).toBe(oldest.id);
    expect(hop.minutes).toBe(20);
    expect(hop.km).toBeCloseTo(8.6, 0);
  });

  test('marks the places in the text and numbers the other places of a name', () => {
    const row = rowOf(day(), 'facebook:1');
    expect(row.marks.map(m => row.text.slice(m.start, m.end))).toEqual(['Camano Head']);
    expect(row.place).toMatchObject({name: 'Camano Head', kind: 'point', role: 'where the animals were'});
    expect(row.others.map(o => o.kind)).toContain('water');
    expect(row.replies.map(r => r.author)).toEqual(['Orca Network', 'Wren Example']);
  });
});

describe('the groups', () => {
  test('a report joins the track it fits, not its post’s, and a track may hold several posts’', () => {
    const built = build([orcas('a', ['1', '11:00 orcas off Camano Head'], ['2', '11:10 orcas off Point No Point']), orcas('b', ['3', '11:30 orcas off Hat Island'])],
      [maplify('maplify:1', '11:10', -122.32, 48.02)]);
    expect(members(built)).toEqual([['3', 'maplify:1', '1'], ['2']]);
  });

  test('the same sighting entered at the same minute joins, within what the join allows for placing', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head'])], [maplify('maplify:1', '10:00', -122.368, 48.08)]);
    expect(members(built)).toEqual([['1', 'maplify:1']]);
    // and the hop is coloured with the same allowance, not as past what the join allows
    expect([...built.hops.values()].map(h => h.step)).toEqual([0]);
  });

  test('a published report on its own is a group, named by its animals', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head'])], [maplify('maplify:1', '10:00', -123.2, 48.5)]);
    expect(built.groups.map(g => g.label)).toEqual(['Killer whale · Camano Head', 'Biggs']);
  });

  test('a report with only its posted time is put in the group it fits best, and links no two', () => {
    const posts = [post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('1', 'Wren Example', '10:00', '10:00 orcas off Kayak Point'),
      comment('2', 'Robin Sample', '10:20', 'Orcas off Langley'),
      comment('3', 'Kit Placeholder', '10:40', '10:40 orcas off Clinton'),
    ])];
    const built = build(posts);
    // 1 and 3 are 17 km and 40 minutes apart: too fast to be one group.
    expect(members(built)).toEqual([['3', '2'], ['1']]);
    expect(rowOf(built, 'facebook:2').guess).toBe('time');
    expect(built.hops.get('facebook:3')).toMatchObject({from: 'facebook:2', step: null, approximate: true});
  });

  test('a report the join can’t place goes to its thread’s group, then its post’s nearest in time, saying so', () => {
    const posts = [post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('1', 'Wren Example', '10:00', '10:00 orcas off Camano Head'),
      comment('2', 'Robin Sample', '12:30', '12:30 still there, heading south', {replyTo: '1', replyToName: 'Wren Example'}),
      comment('3', 'Kit Placeholder', '12:31', '12:31 orcas off Point No Point'),
      comment('4', 'Lee Fictional', '12:32', '12:32 orcas heading north'),
      comment('5', 'Ash Madeup', '19:00', '19:00 orcas heading north'),
    ])];
    const built = build(posts);
    const guesses = Object.fromEntries(built.groups.flatMap(g => g.rows.map(r => [r.id, [groupOf(built, r.id), r.guess]])));
    expect(guesses['facebook:4']).toEqual([groupOf(built, 'facebook:3'), 'post']);
    expect(guesses['facebook:5']).toEqual([NONE, undefined]);
    const last = built.groups.at(-1)!;
    expect([last.id, last.label]).toEqual([NONE, 'Not in a group yet']);
  });

  test('a report of another species than its post isn’t guessed into the post’s group', () => {
    const built = build([titled('a', 'ORCAS (Port Susan)', ['1', '10:00 orcas off Camano Head'], ['2', '10:10 humpback heading south'])]);
    expect([groupOf(built, 'facebook:1'), groupOf(built, 'facebook:2')]).toEqual(['track:facebook:1', NONE]);
  });

  test('a corrected place or time is what the join goes by', () => {
    const posts = [orcas('a', ['1', '10:00 orcas off Camano Head'], ['2', '10:10 orcas off Point No Point'])];
    expect(members(build(posts))).toEqual([['2'], ['1']]);
    const near = {place: {kind: 'dragged' as const, lon: -122.37, lat: 48.05, radius_m: 1500, reason: 'text' as const}};
    expect(members(build(posts, [], {'facebook:2': near}))).toEqual([['2', '1']]);
    expect(members(build(posts, [], {'facebook:2': {time: {at: Date.parse(at('14:00')) / 1000, about: false}}}))).toEqual([['2', '1']]);
    // and until the day is grouped again, a correction moves nothing
    expect(members(correctDay(grouped(posts), made({'facebook:2': near})))).toEqual([['2'], ['1']]);
  });
});

describe('a hop', () => {
  test('between two Facebook reports only area a curator added is forgiven in a hop', () => {
    const built = grouped([orcas('a', ['1', '10:00 orcas off Camano Head'], ['2', '10:10 orcas off Kayak Point'])],
      [maplify('maplify:1', '09:50', -122.38, 48.095)]);
    const [kayak, camano] = ['facebook:2', 'facebook:1'].map(id => rowOf(built, id));
    // Over 8 km in ten minutes, as each place's own area doesn't excuse.
    expect(correctDay(built, new Map()).hops.get('facebook:2')!.step).toBe(3);
    const step = (corrections: [string, Corrections][]) => correctDay(built, new Map(corrections)).hops.get('facebook:2')!.step;
    const chosen = (row: typeof kayak, radius_m?: number) => ({place: {kind: 'place' as const, place: readingPlace(row!.place!), radius_m}});
    // Choosing a place with its own area, or narrowing it, forgives nothing.
    expect(step([['facebook:1', chosen(camano)]])).toBe(3);
    expect(step([['facebook:1', chosen(camano, 500)], ['facebook:2', chosen(kayak, 500)]])).toBe(3);
    // Widening forgives only what was added: 5 km round each is not 10 km forgiven.
    expect(step([['facebook:1', chosen(camano, 5000)], ['facebook:2', chosen(kayak, 5000)]])).toBe(2);
    expect(step([['facebook:1', chosen(camano, 10_000)], ['facebook:2', chosen(kayak, 10_000)]])).toBe(0);
    // A moved point's area is forgiven where the curator set it wider than the default.
    const moved = (lat: number, radius_m: number) => ({place: {kind: 'dragged' as const, lon: -122.368, lat, radius_m,
      ...(radius_m !== 1500 && {area_set: true as const}), reason: 'text' as const}});
    const both = (first: number, second: number) => step([['facebook:1', moved(48.056, first)], ['facebook:2', moved(48.156, second)]]);
    expect([both(1500, 1500), both(500, 500), both(5000, 500), both(5000, 5000)]).toEqual([3, 3, 2, 0]);
  });

});

describe('a row', () => {
  test('a published report’s character references are read, and its markup is not run', () => {
    const built = build([], [{...maplify('maplify:1', '10:00', -122.368, 48.056),
      body: 'Whales &amp; seals &#8211; <script>alert(1)</script><img src=x onerror=alert(1)>&lt;b&gt;'}]);
    expect(built.groups[0]!.rows[0]!.text).toBe('Whales & seals – <b>');
  });

  test('animals the observer adds in a reply are carried with the report’s own', () => {
    const added = post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('1', 'Wren Example', '10:00', '10:00 J pod off Camano Head'),
      comment('2', 'Wren Example', '10:05', 'K pod too', {replyTo: '1'}),
    ]);
    const row = rowOf(build([added]), 'facebook:1');
    const {report, title} = row.facebookReport!;
    expect(reportToOccurrence(report, title, names)!.identifiers).toHaveLength(2);
    expect(row.read.join(' ')).toContain('(from a reply)');
  });

  test('a published report’s paragraphs stay apart', () => {
    const built = build([], [{...maplify('maplify:1', '10:00', -122.368, 48.056), body: '<p>Orcas off Clinton</p><p>Heading <b>south</b></p>'}]);
    expect(built.groups[0]!.rows[0]!.text).toBe('Orcas off Clinton Heading south');
  });
});

describe('the API’s two answers', () => {
  test('are one list of posts, keeping the copy seen later', () => {
    const [first, second] = FIXTURE_POSTS as [SeenPost, SeenPost];
    const newer = {...first, commentsSeenAt: at('17:00'), comments: []};
    expect(mergePosts([first, second], [newer])).toEqual([newer, second]);
    expect(mergePosts([newer], [first])).toEqual([newer]);
  });

  test('a null time of lines or comments seen doesn’t outrank a later copy', () => {
    const [first] = FIXTURE_POSTS as [SeenPost];
    const older = {...first, lastSeenAt: at('09:00'), linesSeenAt: null, commentsSeenAt: null};
    const newer = {...first, lastSeenAt: at('17:00')};
    expect(mergePosts([newer], [older])).toEqual([newer]);
  });

  test('a row keeps what the reader made and when its wording was first seen', () => {
    const row = rowOf(day(), 'facebook:1');
    expect(row.facebookReport?.report.key).toBe('1');
    expect(row.facebookReport?.wordingFirstSeenAt).toBe(at('10:30'));
  });
});

describe('speeds, times and text', () => {
  test('a hop past the join rule’s distance or time is the last step, however slow', () => {
    expect(speedStep(25, 360, 6)).toBe(3);
    expect(speedStep(5, 13 * 60, 6)).toBe(3);
    expect([speedStep(4, 0, 6), speedStep(4, 0, 6, 3.7), speedStep(24, 120, 6, 3.7), speedStep(23, 120, 6, 3.7)]).toEqual([3, 0, 3, 1]);
  });

  test('no group colour is a speed colour', () => {
    expect(GROUP_COLOURS.filter(c => SPEED_STEPS.some(s => s.colour === c))).toEqual([]);
  });

  test('a speed is a step of the usual, after 3 km of placing', () => {
    expect(speedStep(3, 1, 6)).toBe(0);
    expect(speedStep(9, 60, 6)).toBe(0);
    expect(speedStep(10, 60, 6)).toBe(1);
    expect(speedStep(16, 60, 6)).toBe(2);
    expect(speedStep(22, 60, 6)).toBe(3);
    expect(speedStep(4, 0, 6)).toBe(3);
  });

  test('where a time came from', () => {
    const time = (from: ReportTime['from'], clock: string | null, exact: boolean): ReportTime => ({at: 0, until: null, from, clock, exact});
    expect(timeSource(time('text', '10:00', true))).toBe('in the text');
    expect(timeSource(time('reply', '10:00', true))).toBe("observer's reply");
    expect(timeSource(time('posted', '10:00', true))).toBe('posted');
    expect(timeSource(time('posted', null, true))).toBe('posted');
    expect(timeSource(time('posted', null, false))).toBe("Facebook's rough time");
  });

  test('a duration, a clock time and a nearby town', () => {
    expect([duration(3), duration(60), duration(65)]).toEqual(['3 min', '1 h', '1 h 5 min']);
    const at = Date.parse(`${FIXTURE_DAY}T10:05:00-08:00`) / 1000;
    expect(clockText(at, at + 900)).toBe('10:05–10:20');
    expect(nearTown(places)({name: 'Camano Head', lon: -122.368, lat: 48.056})).toMatch(/of Langley$/);
    expect(postLabel(null)).toBe('Post with no dated title');
    expect(excerpt('a'.repeat(200))).toHaveLength(140);
    expect(excerpt('Orcas! 🐋🐋', 9)).toBe('Orcas!…');
    expect(marked('off Hat Island now', [{start: 4, end: 14, animals: true, role: ''}]).map(p => p.text)).toEqual(['off ', 'Hat Island', ' now']);
  });

  test('times on a day the clock changes each name their clock', () => {
    const before = Date.parse('2026-11-01T08:30:00Z') / 1000, after = Date.parse('2026-11-01T09:30:00Z') / 1000;
    expect(sharedZone([before])).toBe('PDT');
    expect(sharedZone([before, after])).toBeNull();
    expect(clockText(before, null, true)).toBe('01:30 PDT');
    expect(clockText(before, after, true)).toBe('01:30 PDT–01:30 PST');
  });

  test('the track line runs down a group and past a report with no place', () => {
    const row = (id: string, placed: boolean) => ({id, at: 1, place: placed ? {} : null}) as never;
    const hops = new Map([['c', {from: 'a', km: 1, minutes: 1, step: 2 as const, approximate: false}]]);
    const lines = trackLines([row('c', true), row('b', false), row('a', true)], hops);
    expect(lines.get('c')).toEqual({up: undefined, down: 2});
    expect(lines.get('b')).toEqual({up: 2, down: 2});
    expect(lines.get('a')).toEqual({up: 2, down: undefined});
  });
});

describe('times a curator types', () => {
  test.each([['13:05', '13:05'], ['9.30', '09:30'], ['1:05 pm', '13:05'], ['1:05PM', '13:05'], ['12:00 a.m.', '00:00'], ['12:10 p', '12:10'],
    ['24:00', null], ['13:00 pm', null], ['10:60', null], ['ten', null]])('%s is %s', (typed, read) => {
    expect(parseTime(typed)).toBe(read);
  });

  test('on the days the clocks change', () => {
    expect(timeOn('2026-03-08', '02:30')).toBeNull();
    expect(timeOn('2026-03-08', '03:30')).toBe(Date.parse('2026-03-08T10:30:00Z') / 1000);
    // 01:30 comes twice on the first of November: the first is taken, still on summer time
    expect(timeOn('2026-11-01', '01:30')).toBe(Date.parse('2026-11-01T08:30:00Z') / 1000);
  });
});

describe('a row listed out of time order', () => {
  test('is measured by time, and no line joins it to a row it isn’t measured from', () => {
    const built = grouped(FIXTURE_POSTS, FIXTURE_PUBLISHED);
    const group = built.groups[0]!;
    const oldest = group.rows.findLast(r => r.facebook && r.place && r.at !== null)!;
    const listed = new Map(built.groups.flatMap(g => g.rows.map(r => [r.id, {at: r.at, group: g.id}] as const)));
    const later = correctDay(built, new Map([[oldest.id, {time: {at: group.rows[0]!.at! + 60, about: false}}]]), listed);
    const rows = later.groups[0]!.rows;
    expect(rows.map(r => r.id)).toEqual(group.rows.map(r => r.id));
    // no hop runs backwards, and the row now newest is measured from the one that was
    for (const hop of later.hops.values()) expect(hop.minutes).toBeGreaterThanOrEqual(0);
    expect(later.hops.get(oldest.id)!.from).toBe(group.rows[0]!.id);
    const lines = trackLines(rows, later.hops);
    const track = rows.filter(onTrack);
    for (const [i, r] of track.entries()) {
      const joined = later.hops.get(r.id)?.from === track[i + 1]?.id && i + 1 < track.length;
      expect(lines.get(r.id)!.down === undefined).toBe(!joined);
    }
    expect(lines.get(oldest.id)!.down).toBeUndefined();
  });
});

describe('a report a curator moved', () => {
  // Orcas off Camano Head and off Point No Point at once: two groups.
  const two = () => [orcas('a', ['1', '10:00 orcas off Camano Head'], ['2', '10:20 orcas off Hat Island']),
    orcas('b', ['3', '10:00 orcas off Point No Point'], ['4', '10:20 orcas off Double Bluff'], ['5', '10:25 orcas off Langley'])];

  test('is listed in the group of the reports it was said to be with, and says where from', () => {
    expect(members(build(two()))).toEqual([['5', '2', '1'], ['4', '3']]);
    const built = build(two(), [], {'facebook:5': withThese(['facebook:3', 'facebook:4'])});
    expect(members(built)).toEqual([['5', '4', '3'], ['2', '1']]);
    expect(rowOf(built, 'facebook:5').movedFrom).toBe('Killer whale · Hat Island');
    expect(rowOf(built, 'facebook:5').guess).toBeUndefined();
  });

  test('until the page lists it there, says so and is measured from nothing', () => {
    const before = grouped(two()), order = new Map(before.groups.flatMap(g => g.rows.map(r => [r.id, {at: r.at, group: g.id}] as const)));
    const built = correctDay(before, made({'facebook:5': withThese(['facebook:3'])}), order);
    expect(members(built)).toEqual(members(before));
    expect(rowOf(built, 'facebook:5').movingTo).toEqual({id: 'track:facebook:3', label: 'Killer whale · Double Bluff'});
    expect(built.hops.has('facebook:5')).toBe(false);
    expect([...built.hops.values()].map(h => h.from)).not.toContain('facebook:5');
  });

  test('goes where most of those reports now are, and of as many, with the first named', () => {
    const to = (...ids: string[]) => groupOf(build(two(), [], {'facebook:5': withThese(ids)}), 'facebook:5');
    expect(to('facebook:1', 'facebook:3', 'facebook:4')).toBe('track:facebook:3');
    expect(to('facebook:3', 'facebook:1')).toBe('track:facebook:3');
    expect(to('facebook:1', 'facebook:3')).toBe('track:facebook:1');
  });

  test('moves are replayed in the order they were made, the one being saved last', () => {
    const moves = (first: string | undefined, second: string | undefined) => build(two(), [],
      {'facebook:5': withThese(['facebook:4'], first), 'facebook:4': withThese(['facebook:1', 'facebook:2'], second)});
    const early = at('18:00'), late = at('19:00');
    expect(groupOf(moves(late, early), 'facebook:5')).toBe('track:facebook:1');
    // 4 has moved on since 5 was put with it, and where it was then isn't kept: 5 is back with the rule.
    const since = moves(early, late);
    expect([groupOf(since, 'facebook:5'), rowOf(since, 'facebook:5').moveLost, rowOf(since, 'facebook:4').moveLost])
      .toEqual(['track:facebook:1', true, undefined]);
    expect(groupOf(moves(undefined, early), 'facebook:5')).toBe('track:facebook:1');
  });

  test('put with a report that has since been moved again goes with the others it was put with', () => {
    // 2 was in a group of its own when 5 was put with it, and was then moved to 3 and 4.
    const again = (...ids: string[]) => build(two(), [],
      {'facebook:5': withThese(ids, at('18:00')), 'facebook:2': withThese(['facebook:3', 'facebook:4'], at('19:00'))});
    expect(groupOf(again('facebook:2', 'facebook:1'), 'facebook:5')).toBe('track:facebook:1');
    expect(rowOf(again('facebook:2', 'facebook:1'), 'facebook:5').moveLost).toBeUndefined();
    expect(groupOf(again('facebook:2', 'facebook:3'), 'facebook:5')).toBe('track:facebook:3');
    expect(rowOf(again('facebook:2'), 'facebook:5').moveLost).toBe(true);
  });

  test('put with a report that is only likely in its group, or in none, is not placed by it', () => {
    const posts = [...two(), post('c', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [comment('6', 'Lee Fictional', '10:22', 'orcas off Hat Island'),
      comment('7', 'Lee Fictional', '20:00', '20:00 orcas')])];
    expect([rowOf(build(posts), 'facebook:6').guess, groupOf(build(posts), 'facebook:7')]).toEqual(['time', 'none']);
    for (const id of ['facebook:6', 'facebook:7']) {
      const built = build(posts, [], {'facebook:4': withThese([id])});
      expect([groupOf(built, 'facebook:4'), rowOf(built, 'facebook:4').moveLost]).toEqual([groupOf(build(posts), 'facebook:4'), true]);
    }
  });

  test('to a group of its own is listed alone, and others can join it there', () => {
    const own = build(two(), [], {'facebook:5': withThese([])});
    // just below the group it left
    expect(members(own)).toEqual([['2', '1'], ['5'], ['4', '3']]);
    expect(groupOf(own, 'facebook:5')).toBe('own:facebook:5');
    const joined = build(two(), [], {'facebook:5': withThese([], at('18:00')), 'facebook:2': withThese(['facebook:5'], at('19:00'))});
    expect(groupOf(joined, 'facebook:2')).toBe('own:facebook:5');
    // A move names reports, not a group: of reports since moved elsewhere, it follows them.
    const after = build(two(), [], {'facebook:5': withThese(['facebook:3'], at('18:00')), 'facebook:2': withThese(['facebook:5'], at('19:00'))});
    expect(groupOf(after, 'facebook:2')).toBe('track:facebook:3');
  });

  test('to reports none of which is on the day stays put and says so', () => {
    const built = build(two(), [], {'facebook:5': withThese(['maplify:77'])});
    expect([groupOf(built, 'facebook:5'), rowOf(built, 'facebook:5').moveLost]).toEqual(['track:facebook:1', true]);
  });

  test('is no longer what the join goes by, so that it can’t pull its old group along', () => {
    // 2 links 1 and 3.
    const posts = [orcas('a', ['1', '10:00 orcas off Kayak Point'], ['2', '10:20 orcas off Camano Head'], ['3', '10:40 orcas off Clinton'])];
    expect(members(build(posts))).toEqual([['3', '2', '1']]);
    expect(build(posts, [], {'facebook:2': withThese([])}).groups.map(g => g.rows.length).toSorted()).toEqual([1, 1, 1]);
    // but a move with no report left to go with leaves it linking them, as if it were never made
    const lost = build(posts, [], {'facebook:2': withThese(['maplify:77'])});
    expect([members(lost), rowOf(lost, 'facebook:2').moveLost]).toEqual([[['3', '2', '1']], true]);
  });

  test('named by a line is found by the line’s opaque name', () => {
    const posts = [post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0), line('10:00 - Orcas off Point No Point', 1)],
      [comment('1', 'Wren Example', '10:00', '10:00 orcas off Kayak Point')])];
    const own = rowOf(build(posts), 'facebook:a:0:10:00 - Orcas off Point No Point');
    expect(addressId(own)).toMatch(/^facebook:line:[0-9a-f]{8}$/);
    expect(build(posts, [], {'facebook:1': withThese([addressId(own)])}).groups).toHaveLength(1);
  });

  test('is put by `groupsOf` where the day shows it', () => {
    const corrections = made({'facebook:5': withThese(['facebook:3'])});
    expect(groupsOf(grouped(two()), corrections).get('facebook:5')).toBe('track:facebook:3');
  });
});

describe('the names a post lends', () => {
  // Most of this post's reports are off Camano Head; one is not of the post's animals.
  const posts = () => [post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0), line('EDIT W/ IDs - T137s', 1)], [
    comment('1', 'Wren Example', '10:00', '10:00 blows off Camano Head'),
    comment('2', 'Robin Sample', '10:20', '10:20 blows off Hat Island'),
    comment('3', 'Kit Placeholder', '10:10', '10:10 blows off Point No Point'),
  ])];
  const readAs = (built: ReviewDay, id: string) => rowOf(built, id).read[0];

  test('go only to the group most of its reports are in; elsewhere a report has the title’s kind', () => {
    const built = build(posts());
    expect(['1', '2', '3'].map(id => readAs(built, `facebook:${id}`)))
      .toEqual(['T137s (from the post)', 'T137s (from the post)', 'Killer whale (from the title)']);
    const {report, own} = rowOf(built, 'facebook:3').facebookReport!;
    expect([report.borrowed, own!.report.borrowed!.labels]).toEqual([null, ['T137s']]);
    // and an approval of it doesn't rest on the line that names them
    expect(report.restsOn.map(w => w.kind)).toEqual(['comment', 'title']);
  });

  test('go to no group where two have as many of its reports', () => {
    const [p] = posts();
    const built = build([{...p!, comments: p!.comments.filter(c => c.id !== '2')}]);
    expect(['1', '3'].map(id => readAs(built, `facebook:${id}`))).toEqual(Array(2).fill('Killer whale (from the title)'));
  });

  test('a report moved into that group gets them, one moved to others of the kind has the kind, and one set apart has none', () => {
    const more = [...posts(), titled('b', 'HUMPBACKS (Admiralty Inlet)', ['7', '10:12 humpback off Double Bluff'])];
    const moved = (ids: string[]) => readAs(build(more, [], {'facebook:3': withThese(ids)}), 'facebook:3');
    expect(moved(['facebook:1'])).toBe('T137s (from the post)');
    expect(moved([])).toBeUndefined();
    expect(moved(['facebook:7'])).toBeUndefined();
    const [p] = posts();
    const own = {...p!, comments: p!.comments.map(c => c.id === '2' ? {...c, texts: [{...c.texts[0]!, text: '10:20 blows off Point No Point'}]} : c)};
    expect(readAs(build([own, orcas('c', ['8', '10:30 orcas off Camano Head'])], [], {'facebook:1': withThese(['facebook:8'])}), 'facebook:1'))
      .toBe('Killer whale (from the title)');
  });

  test('a report approved with them keeps them when most of its post is found elsewhere', () => {
    const before = build(posts()), 
      approved = new Map([['facebook:1', {reading: readerReading(rowOf(before, 'facebook:1')), corrections: {}}]]);
    const [p] = posts();
    const grown = groupDay(reading([{...p!, comments: [...p!.comments, ...[['4', '10:20 blows off Double Bluff'], ['5', '10:30 blows off Double Bluff']]
      .map(([id, text]) => comment(id!, 'Lee Fictional', text!.slice(0, 5), text!))]}]));
    expect(readAs(correctDay(grown, new Map()), 'facebook:1')).toBe('Killer whale (from the title)');
    const shownAs = (corrections: Corrections) => readAs(correctDay(grown, new Map([['facebook:1', corrections]]), new Map(), approved), 'facebook:1');
    expect(shownAs({})).toBe('T137s (from the post)');
    // a corrected time keeps the approval, so the names it is approved with; a move ends it
    expect(shownAs({time: {at: Date.parse(at('10:05')) / 1000, about: false}})).toBe('T137s (from the post)');
    expect(shownAs(withThese([]))).toBeUndefined();
  });
});

describe('where a report is on Facebook', () => {
  const post901 = 'https://www.facebook.com/groups/1/posts/901/';

  test('a post, a comment, and a reply under the comment that heads its thread', () => {
    expect(facebookUrl('1', '901')).toBe(post901);
    expect(facebookUrl('1', '901', {id: '42', replyTo: null})).toBe(`${post901}?comment_id=42`);
    expect(facebookUrl('1', '901', {id: '43', replyTo: '42'})).toBe(`${post901}?comment_id=42&reply_comment_id=43`);
  });

  test('a line links to its post, a comment and a reply to themselves, and a post’s fold to the post', () => {
    const built = build([post('901', [
      line('Thursday, November 12th - ORCAS (Port Susan)', 0),
      line('10:05 - Orcas off Kayak Point heading south.', 1),
    ], [
      comment('42', 'Wren Example', '10:30', '10:25 they are passing Camano Head'),
      comment('43', 'Robin Sample', '11:00', '10:55 orcas off Langley heading south', {replyTo: '42', replyToName: 'Wren Example'}),
    ])]);
    expect(built.posts[0]!.url).toBe(post901);
    const rows = built.groups.flatMap(g => g.rows);
    expect(new Set(rows.map(r => r.post!.url))).toEqual(new Set([post901]));
    const urls = Object.fromEntries(rows.map(r => [r.facebookReport!.report.row, r.url]));
    expect(urls).toEqual({line: post901, comment: `${post901}?comment_id=42`, reply: `${post901}?comment_id=42&reply_comment_id=43`});
  });
});

describe('a correction of a report already published (160)', () => {
  const PORT_SUSAN = [-122.36, 48.06] as const;
  const two = () => [maplify('maplify:1', '10:00', ...PORT_SUSAN), maplify('maplify:2', '10:30', ...PORT_SUSAN)];
  const far: Corrections = {place: {kind: 'dragged', lon: -123.2, lat: 48.5, radius_m: 1500, reason: 'text'}};

  test('of its place, time or animals puts it where the join then does', () => {
    const together = (corrections: Made) => {
      const built = build([], two(), corrections);
      return groupOf(built, 'maplify:1') === groupOf(built, 'maplify:2');
    };
    expect(together({})).toBe(true);
    expect(together({'maplify:2': far})).toBe(false);
    expect(together({'maplify:2': {animals: {text: 'humpback', identifiers: [], entity: 'SSA:0000901'}}})).toBe(false);
    // an hour later the other animals could have got that far
    const apart = [two()[0]!, maplify('maplify:2', '10:02', -122.37, 47.95)];
    const joined = (corrections: Made) => new Set(build([], apart, corrections).groups.map(g => g.id)).size === 1;
    expect([joined({}), joined({'maplify:2': {time: {at: Date.parse(at('11:30')) / 1000, about: false}}})]).toEqual([false, true]);
  });

  test('shows beside what its source gave, and putting it back shows that again', () => {
    const time = {at: Date.parse(at('11:30')) / 1000, about: false};
    const row = rowOf(build([], two(), {'maplify:2': {...far, time, animals: {text: 'T137s', identifiers: ['T137s'], entity: 'SSA:0000002'}}}), 'maplify:2');
    expect(row).toMatchObject({at: time.at, place: {lon: -123.2, lat: 48.5, radiusKm: 1.5}});
    expect(row.read[0]).toBe('T137s');
    expect(row.was).toMatchObject({animals: ['Bigg’s killer whale'], at: {at: Date.parse(at('10:30')) / 1000}});
    expect(row.others.map(p => [p.lon, p.lat])).toEqual([[...PORT_SUSAN]]);
    // what was published is untouched, for the next change to say
    expect(row.occurrence).toEqual(two()[1]);
    expect(rowOf(build([], two()), 'maplify:2')).toMatchObject({others: [], place: {lon: PORT_SUSAN[0]}});
  });

  test('of its animals names its group', () => {
    const built = build([], [two()[0]!], {'maplify:1': {animals: {text: 'humpback', identifiers: [], entity: 'SSA:0000901'}}});
    expect(built.groups.map(g => g.label)).toEqual([expect.stringMatching(/^Humpback/)]);
  });

  test('codes that say no species keep the source’s', () => {
    const row = rowOf(build([], [two()[0]!], {'maplify:1': {animals: {text: 'CRC53', identifiers: ['CRC53'], entity: BIGGS.entity_id}}}), 'maplify:1');
    expect([row.species, row.speciesId]).toEqual([BIGGS.scientific_name, BIGGS.species_id]);
  });

  test('moves it to a Facebook report’s group, one of its own, and a Facebook report to its', () => {
    const posts = [titled('b', 'HUMPBACKS (Admiralty Inlet)', ['7', '10:12 humpback off Double Bluff'])];
    const built = (corrections: Made) => build(posts, two(), corrections);
    const same = (b: ReviewDay, a: string, c: string) => groupOf(b, a) === groupOf(b, c);
    expect(same(built({}), 'maplify:1', 'facebook:7')).toBe(false);
    expect(same(built({'maplify:1': withThese(['facebook:7'], undefined, ['maplify:2'])}), 'maplify:1', 'facebook:7')).toBe(true);
    expect(same(built({'facebook:7': withThese(['maplify:2'])}), 'maplify:1', 'facebook:7')).toBe(true);
    const alone = built({'maplify:1': withThese([], undefined, ['maplify:2'])});
    expect(alone.groups.find(g => g.rows.some(r => r.id === 'maplify:1'))!.rows).toHaveLength(1);
  });
});
