// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';

import { readingPlace, type Corrections } from './review-decision.ts';
import { reportsOf, standingTextsOf, type ReportTime } from './facebook-reports.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';
import { buildReviewDay, correctDay, duration, GROUP_COLOURS, mergePosts, nearTown, postLabel, readPosts, speedStep, SPEED_STEPS, timeSource } from './review-day.ts';
import { at, BIGGS, comment, FIXTURE_DAY, FIXTURE_NAMES, FIXTURE_POSTS, FIXTURE_PUBLISHED, line, post, published } from './review-fixture.ts';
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
const build = (posts: readonly SeenPost[], others: readonly Occurrence[] = [], date = FIXTURE_DAY) =>
  buildReviewDay({date, reads: readPosts(posts, finder), others, places, names});
const day = () => build(FIXTURE_POSTS, FIXTURE_PUBLISHED);
/** A post of orcas with these comments, each posted at the clock time it starts with. */
const orcas = (id: string, ...comments: [id: string, text: string][]) => post(id,
  [line('Thursday, November 12th - ORCAS (Port Susan)', 0)],
  comments.map(([commentId, text]) => comment(commentId, 'Wren Example', text.slice(0, 5), text)));
const maplify = (id: string, clock: string, lon: number, lat: number, segment = id) =>
  published(id, clock, lon, lat, BIGGS, {segment, body: 'Orcas'});
const groupOf = (built: ReturnType<typeof build>, id: string) => built.groups.find(g => g.rows.some(r => r.id === id))!.id;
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
  test('groups each Facebook report under its post, and joins a published report in its track', () => {
    const groups = day().groups;
    const orcas = groups.find(g => g.id === 'post:901')!;
    expect(orcas.label).toBe('Orcas · Port Susan');
    expect(orcas.rows.map(r => r.id)).toContain('maplify:1');
    expect(orcas.rows.filter(r => r.facebook).length).toBe(4);
    expect(groups.find(g => g.id === 'post:902')!.label).toBe('Group two · Humpbacks · Admiralty Inlet');
    expect(groups.filter(g => !g.post).map(g => g.id)).toEqual(['track:inaturalist:3']);
    // posts first, then the published reports' own tracks
    expect(groups.map(g => g.post)).toEqual([true, true, false]);
  });

  test('lists each group newest first and keeps what was left out of a post', () => {
    for (const group of day().groups) {
      const times = group.rows.map(r => r.at ?? -Infinity);
      expect(times).toEqual(times.toSorted((a, b) => b - a));
    }
    const left = day().groups.find(g => g.id === 'post:901')!.leftOut;
    expect(left.map(l => l.kind)).toContain('thanks');
  });

  test('lists a post’s reports of another day apart from what was left out', () => {
    const late = post('903', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('21', 'Wren Example', '10:00', '10:00 orcas off Langley'),
      comment('22', 'Robin Sample', '10:00', 'Orcas off Langley', {postedAt: new Date(Date.parse(at('10:00')) + 86_400_000).toISOString()}),
    ]);
    const [group] = build([late]).groups;
    expect(group!.rows.map(r => r.id)).toEqual(['facebook:21']);
    expect(group!.otherDay.map(r => r.key)).toEqual(['22']);
    expect(group!.leftOut.map(l => l.key)).not.toContain('22');
  });

  test('drops a post of another day that has no report of this one', () => {
    expect(build(FIXTURE_POSTS, [], '2026-11-11').groups).toEqual([]);
  });

  test('measures each report from the one before it in its group, in a straight line', () => {
    const {groups, hops} = day();
    const orcas = groups.find(g => g.id === 'post:901')!;
    const oldest = orcas.rows.at(-1)!;
    expect(hops.has(oldest.id)).toBe(false);
    const next = orcas.rows.at(-2)!;
    const hop = hops.get(next.id)!;
    expect(hop.from).toBe(oldest.id);
    expect(hop.minutes).toBe(20);
    expect(hop.km).toBeCloseTo(8.6, 0);
  });

  test('marks the places in the text and numbers the other places of a name', () => {
    const row = day().groups.flatMap(g => g.rows).find(r => r.id === 'facebook:1')!;
    expect(row.marks.map(m => row.text.slice(m.start, m.end))).toEqual(['Camano Head']);
    expect(row.place).toMatchObject({name: 'Camano Head', kind: 'point', role: 'where the animals were'});
    expect(row.others.map(o => o.kind)).toContain('water');
    expect(row.replies.map(r => r.author)).toEqual(['Orca Network', 'Wren Example']);
  });
});

describe('published tracks under posts', () => {
  test('a track goes under the post it fits best, not the one nearest in time', () => {
    const built = build(
      [orcas('a', ['1', '11:00 orcas off Camano Head']), orcas('b', ['2', '11:30 orcas off Hat Island'])],
      [maplify('maplify:1', '11:10', -122.32, 48.02)]);
    expect(groupOf(built, 'maplify:1')).toBe('post:b');
    expect(built.groups.map(g => g.id).toSorted()).toEqual(['post:a', 'post:b']);
  });

  test('a track stays whole', () => {
    const built = build([orcas('a', ['1', '10:08 orcas off Langley'])], [
      maplify('maplify:1', '10:10', -122.406, 48.08),
      maplify('maplify:2', '10:40', -122.41, 48.13, 'maplify:1'),
      maplify('maplify:3', '11:10', -122.42, 48.18, 'maplify:1'),
    ]);
    expect(built.groups.map(g => g.id)).toEqual(['post:a']);
    expect(built.groups[0]!.rows).toHaveLength(4);
  });

  test('the same sighting entered at the same minute joins, within the place’s radius', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head'])], [maplify('maplify:1', '10:00', -122.368, 48.092)]);
    expect(groupOf(built, 'maplify:1')).toBe('post:a');
    // and the hop is coloured with the same allowance, not as past what the join allows
    expect([...built.hops.values()].map(h => h.step)).toEqual([0]);
  });

  test('between two Facebook reports only area a curator added is forgiven in a hop', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head'], ['2', '10:10 orcas off Kayak Point'])]);
    const [kayak, camano] = built.groups[0]!.rows;
    // Over 8 km in ten minutes, as each place's own area doesn't excuse.
    expect(built.hops.get('facebook:2')!.step).toBe(3);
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

  test('a track that fits no post is its own group, named by its source and animals', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head'])], [maplify('maplify:1', '10:00', -123.2, 48.5)]);
    const track = built.groups.find(g => !g.post)!;
    expect(track.label).toMatch(/^Orca Network · /);
    expect(track.label).not.toContain('maplify:');
  });

  test('two posts whose reports the join would put in one track stay two groups', () => {
    const built = build([orcas('a', ['1', '10:00 orcas off Camano Head']), orcas('b', ['2', '10:20 orcas off Hat Island'])],
      [maplify('maplify:1', '10:00', -122.368, 48.056)]);
    expect(built.groups.map(g => [g.id, g.rows.length]).toSorted()).toEqual([['post:a', 2], ['post:b', 1]]);
  });

  test('a time that is only when it was posted joins nothing and colours no hop', () => {
    const rough = post('a', [line('Thursday, November 12th - ORCAS (Port Susan)', 0)], [
      comment('1', 'Wren Example', '10:00', '10:00 orcas off Camano Head'),
      comment('2', 'Robin Sample', '11:00', 'Orcas off Hat Island', {exact: false, ago: '1 hour ago'}),
    ]);
    const built = build([rough]);
    expect(built.hops.get('facebook:2')).toMatchObject({step: null, approximate: true});
    const alone = build([post('a', rough.lines, [rough.comments[1]!])], [maplify('maplify:1', '11:00', -122.32, 48.02)]);
    expect(groupOf(alone, 'maplify:1')).toBe('track:maplify:1');
  });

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
    const row = build([added]).groups[0]!.rows.find(r => r.id === 'facebook:1')!;
    expect(row.occurrence!.identifiers).toHaveLength(2);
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
    const row = day().groups.flatMap(g => g.rows).find(r => r.id === 'facebook:1')!;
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
    const built = day();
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

describe('a report moved to another post', () => {
  const moved = (post_id: string | null) => {
    const built = day(), row = built.groups[0]!.rows.find(r => r.id === 'facebook:1')!;
    return {built, row, after: correctDay(built, new Map([[row.id, {group: {post_id}}]]))};
  };

  test('still rests on its old title, which its clock time’s day is read from', () => {
    const {row, after} = moved('902');
    const report = after.groups.flatMap(g => g.rows).find(r => r.id === row.id)!.facebookReport!.report;
    expect(report.time!.clock).not.toBeNull();
    expect(report.restsOn.filter(w => w.kind === 'title').map(w => w.post_id)).toEqual(['902', undefined]);
  });

  test('has no hop where its new post isn’t on the day', () => {
    const {row, after} = moved('999');
    expect(after.hops.has(row.id)).toBe(false);
    expect([...after.hops.values()].map(h => h.from)).not.toContain(row.id);
  });
});

describe('where a report is on Facebook', () => {
  const post901 = 'https://www.facebook.com/groups/1/posts/901/';

  test('a post, a comment, and a reply under the comment that heads its thread', () => {
    expect(facebookUrl('1', '901')).toBe(post901);
    expect(facebookUrl('1', '901', {id: '42', replyTo: null})).toBe(`${post901}?comment_id=42`);
    expect(facebookUrl('1', '901', {id: '43', replyTo: '42'})).toBe(`${post901}?comment_id=42&reply_comment_id=43`);
  });

  test('a line links to its post, a comment and a reply to themselves, and the post’s group to the post', () => {
    const built = build([post('901', [
      line('Thursday, November 12th - ORCAS (Port Susan)', 0),
      line('10:05 - Orcas off Kayak Point heading south.', 1),
    ], [
      comment('42', 'Wren Example', '10:30', '10:25 they are passing Camano Head'),
      comment('43', 'Robin Sample', '11:00', '10:55 orcas off Langley heading south', {replyTo: '42', replyToName: 'Wren Example'}),
    ])]);
    const group = built.groups.find(g => g.id === 'post:901')!;
    expect(group.url).toBe(post901);
    const urls = Object.fromEntries(group.rows.map(r => [r.facebookReport!.report.row, r.url]));
    expect(urls).toEqual({line: post901, comment: `${post901}?comment_id=42`, reply: `${post901}?comment_id=42&reply_comment_id=43`});
  });
});
