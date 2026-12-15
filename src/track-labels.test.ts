/**
 * The join rule against the hand-labelled days (salish-2rki.1): for each day, the
 * parties it splits across tracks, the tracks on which it mixes parties, and how many
 * reports share a track with another party: for the rule the build runs (`dayTracks`, since
 * salish-2rki.12 the rule that lets tracks branch, separate and meet, decision 134), by the
 * groups it makes, and for today's rule before it (decision 063), for comparison.
 * The labels are the truth; this list changes when the rule does, as a reviewed edit.
 * The rule runs as the build runs it, measuring by sea on the water mask. Where a day's
 * labels record a party as divided (divisions.json, decision 133), a track holding two of
 * its parts while it was divided is mixed.
 */
import { describe, expect, test } from 'vitest';
import fs from 'node:fs';

import { areaRadiusM, todaysPlaces } from './segments.ts';
import { dayTracks } from './day-tracks.ts';
import { relaysHydrophone } from './relayed.ts';
import { seaDistanceFor } from './sea-distance.ts';
import type { Occurrence } from './types.ts';
import { loadWaterGrid } from '../scripts/read-path/water-mask.ts';
import { partyOf, scoreDay, type DayScore, type Division, type Labelled } from '../scripts/gold/tracks.ts';

const at = (name: string) => new URL(`../scripts/read-path/fixtures/${name}`, import.meta.url).pathname;
const bySea = seaDistanceFor(loadWaterGrid(at('water-mask/water-mask.png'), at('water-mask/water-mask.json')));

type Row = Labelled & {observed_at: string, note: string | null};
const days = fs.readdirSync(at('tracks')).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map(f => ({day: f.slice(0, -5), rows: JSON.parse(fs.readFileSync(at(`tracks/${f}`), 'utf-8')) as Row[]}));
// When a party divided into its parts, or its parts met (decision 133).
const divisions = JSON.parse(fs.readFileSync(at('tracks/divisions.json'), 'utf-8')) as Record<string, Division[]>;

const WRONG_TODAY: Record<string, DayScore> = {
    // A report 25 km by sea from the last, past the rule's 20 km; two humpbacks named again 37 km on.
    '2025-07-14': {split: {'BCX1856-BCZ0338': 2, J: 2, T69s: 2}, mixed: [], misjoined: 0},
    // K pod, very spread: a report 8 km north six minutes after the last.
    '2025-12-11': {split: {K: 2}, mixed: [], misjoined: 0},
    // Two gray whales feeding 5 km apart, each named in the reports, drawn as one and then as two.
    '2026-01-02': {split: {CRC531: 2}, mixed: [['CRC53', 'CRC531']], misjoined: 3},
    '2026-01-23': {split: {}, mixed: [['CRC53', 'CRC531']], misjoined: 1},
    '2026-03-29': {split: {J: 2}, mixed: [['T46B1s-T65Bs', 'T86A1s-T124A4s']], misjoined: 1},
    '2026-09-03': {split: {J: 2, KL: 3}, mixed: [], misjoined: 0},
    // The day that began this (salish-2rki): leaders and trailers, a bout placed at its hydrophone,
    // and one report filed twice at two places.
    '2026-11-10': {split: {JK: 3, 'JK/possession-sound': 2}, mixed: [], misjoined: 0},
    // K and L pods divide at 12:18 and the rule keeps K and L apart after; but a Bigg's report
    // that names K pod starts L pod's track, a report at the Narrows that names Bigg's joins the
    // Bigg's track, and a ferry's report of the Bigg's joins the morning's leaders, 20 km by sea
    // from the Bigg's track's last report.
    '2026-12-07': {split: {KL: 3, 'KL/L': 2, 'biggs-colvos': 3}, mixed: [['KL', 'biggs-colvos'], ['KL', 'biggs-colvos'], ['KL', 'biggs-colvos']], misjoined: 3},
};

// The branching rule's faults, beside today's: 12 extra tracks, not 17; 5 mixed, not 6; 7 reports misjoined,
// not 8. Forks and meets mend J's splits on 2025-07-14, 2026-03-29 and 2026-09-03, and one of KL's on
// 2026-09-03. On 2026-12-07 L pod's report at 13:01 forks from 12:18, and the distance test makes its branch
// a group of its own once its reports are 10 km and more from K pod's; two of today's three tracks mixing KL
// with the Bigg's in Colvos remain.
const WRONG_BRANCHING: Record<string, DayScore> = {
    '2025-07-14': {split: {'BCX1856-BCZ0338': 2, T69s: 2}, mixed: [], misjoined: 0},
    // At 8 km the fork does not reach K pod's report; at 10 km it would.
    '2025-12-11': {split: {K: 2}, mixed: [], misjoined: 0},
    '2026-01-02': {split: {CRC531: 2}, mixed: [['CRC53', 'CRC531']], misjoined: 3},
    '2026-01-23': {split: {}, mixed: [['CRC53', 'CRC531']], misjoined: 1},
    '2026-03-29': {split: {}, mixed: [['T46B1s-T65Bs', 'T86A1s-T124A4s']], misjoined: 1},
    '2026-09-03': {split: {KL: 2}, mixed: [], misjoined: 0},
    '2026-11-10': {split: {JK: 3, 'JK/possession-sound': 2}, mixed: [], misjoined: 0},
    '2026-12-07': {split: {KL: 2, 'KL/L': 2, 'biggs-colvos': 3}, mixed: [['KL', 'biggs-colvos'], ['KL', 'biggs-colvos']], misjoined: 2},
};

/** A day's labelled rows as the build would pass them: each marked, as the day file marks it, if it is a bout or a relayed report. */
const occurrencesOf = (rows: Row[]): Occurrence[] => rows.map(row => {
    const area = areaRadiusM(row as unknown as Record<string, unknown>);
    const relays = area === null ? relaysHydrophone(row as unknown as Record<string, unknown>) : null;
    return {...row, observed_at_ms: Date.parse(row.observed_at), ...(area !== null && {area_m: area}), ...(relays !== null && {relays})} as unknown as Occurrence;
});

describe('the join rule on the hand-labelled days', () => {
    const faults = (group: (occurrences: Occurrence[]) => Map<string, string>) => {
        const wrong: Record<string, DayScore> = {};
        for (const {day, rows} of days) {
            const score = scoreDay(rows, group(occurrencesOf(rows)), divisions[day]);
            if (Object.keys(score.split).length || score.mixed.length) wrong[day] = score;
        }
        return wrong;
    };
    // The labelled rows carry no register numbers, so the build's rule runs without `animals` here; with
    // them, as the build runs it, its groups on these days are the same (compare.ts, over every day since 2022).
    test('which parties the build splits and which tracks mix parties, by day: the branching rule (decision 134)', () => {
        // The groups the build writes (src/day-tracks.ts), from the rows as a day file lists them.
        expect(faults(occurrences => new Map(dayTracks(occurrences as unknown as Record<string, unknown>[], bySea)
            .flatMap(s => s.occurrences.map(o => [o.id, o.segment!] as const))))).toEqual(WRONG_BRANCHING);
    });
    test("the same for today's rule (decision 063), which the build ran before", () => {
        expect(faults(occurrences => new Map([...todaysPlaces(occurrences, bySea)].map(([id, place]) => [id, place.segment])))).toEqual(WRONG_TODAY);
    });

    test('the labels are well formed', () => {
        expect(days.map(d => d.day)).toHaveLength(12);
        for (const {day, rows} of days) {
            expect(new Set(rows.map(r => r.id)).size, day).toBe(rows.length);
            for (const row of rows) {
                // A report left unlabelled says why.
                if (row.track === null) expect(row.note, `${day} ${row.id}`).toBeTruthy();
                else expect(row.track, `${day} ${row.id}`).toMatch(/^[A-Za-z0-9-]+(\/[A-Za-z0-9-]+)?$/);
            }
            // A part is a part of a party that has more than one, or that is also reported whole.
            const labels = new Set(rows.flatMap(r => r.track ?? []));
            for (const label of labels) if (label.includes('/'))
                expect([...labels].filter(l => l !== label && partyOf(l) === partyOf(label)).length, `${day} ${label}`).toBeGreaterThan(0);
        }
        // A division names a labelled day, a party that has at least two parts that day, and a time.
        for (const [day, list] of Object.entries(divisions)) {
            const labels = new Set(days.find(d => d.day === day)?.rows.flatMap(r => r.track ?? []));
            expect(labels.size, day).toBeGreaterThan(0);
            for (const d of list) {
                expect([...labels].filter(l => l.startsWith(`${d.party}/`)).length, `${day} ${d.party}`).toBeGreaterThan(1);
                expect(d.from !== null || d.until !== null, `${day} ${d.party}`).toBe(true);
                for (const t of [d.from, d.until]) if (t !== null) expect(Number.isNaN(Date.parse(t)), `${day} ${t}`).toBe(false);
            }
        }
    });
});

describe('scoreDay', () => {
    const rows: Labelled[] = [
        {id: 'a', track: 'J'}, {id: 'b', track: 'J'}, {id: 'c', track: 'J/north'},
        {id: 'd', track: 'T18s'}, {id: 'e', track: null},
    ];
    test('a label on two tracks is split; a part on another track is not', () => {
        expect(scoreDay(rows, new Map([['a', '1'], ['b', '2'], ['c', '3'], ['d', '4'], ['e', '1']])))
            .toEqual({split: {J: 2}, mixed: [], misjoined: 0});
    });
    test('while a party is divided, a track with two of its parts mixes them; before, it does not', () => {
        const parted: Labelled[] = [
            {id: 'a', track: 'KL', observed_at: '2026-12-07T19:00:00Z'},
            {id: 'b', track: 'KL/K', observed_at: '2026-12-07T19:30:00Z'},
            {id: 'c', track: 'KL/L', observed_at: '2026-12-07T19:40:00Z'},
            {id: 'd', track: 'KL/K', observed_at: '2026-12-07T21:00:00Z'},
            {id: 'e', track: 'KL/L', observed_at: '2026-12-07T21:10:00Z'},
        ];
        const oneTrack = new Map(parted.map(r => [r.id, '1']));
        const division: Division = {party: 'KL', from: '2026-12-07T20:18:00Z', until: null};
        expect(scoreDay(parted, oneTrack)).toEqual({split: {}, mixed: [], misjoined: 0});
        expect(scoreDay(parted, oneTrack, [division])).toEqual({split: {}, mixed: [['KL/K', 'KL/L']], misjoined: 1});
        // The whole party's track carried on by one part, and the other part on its own track: no fault.
        const fork = new Map([['a', '1'], ['b', '1'], ['c', '1'], ['d', '1'], ['e', '2']]);
        expect(scoreDay(parted, fork, [division])).toEqual({split: {'KL/L': 2}, mixed: [], misjoined: 0});
        // Two parts meeting: apart until the time they met, together after.
        expect(scoreDay(parted, oneTrack, [{party: 'KL', from: null, until: '2026-12-07T20:00:00Z'}]))
            .toEqual({split: {}, mixed: [['KL/K', 'KL/L']], misjoined: 1});
        expect(scoreDay(parted.slice(3), oneTrack, [{party: 'KL', from: null, until: '2026-12-07T20:00:00Z'}]))
            .toEqual({split: {}, mixed: [], misjoined: 0});
    });
    test('merging two mixed tracks shortens the list of mixed tracks but counts more reports misjoined', () => {
        const day: Labelled[] = [
            {id: 'k1', track: 'K'}, {id: 'k2', track: 'K'}, {id: 'b1', track: 'Ts'},
            {id: 'l1', track: 'L'}, {id: 'l2', track: 'L'}, {id: 'b2', track: 'Ts'},
        ];
        expect(scoreDay(day, new Map([['k1', '1'], ['k2', '1'], ['b1', '1'], ['l1', '2'], ['l2', '2'], ['b2', '2']])))
            .toEqual({split: {Ts: 2}, mixed: [['K', 'Ts'], ['L', 'Ts']], misjoined: 2});
        expect(scoreDay(day, new Map(day.map(r => [r.id, '1']))))
            .toEqual({split: {}, mixed: [['K', 'L', 'Ts']], misjoined: 4});
    });
    test('a report of the whole party counts with each of its parts, and against another party', () => {
        const day: Labelled[] = [
            {id: 'a', track: 'KL', observed_at: '2026-12-07T19:00:00Z'},
            {id: 'b', track: 'KL', observed_at: '2026-12-07T19:10:00Z'},
            {id: 'k', track: 'KL/K', observed_at: '2026-12-07T21:00:00Z'},
            {id: 'l', track: 'KL/L', observed_at: '2026-12-07T21:10:00Z'},
            {id: 't1', track: 'Ts'}, {id: 't2', track: 'Ts'}, {id: 't3', track: 'Ts'},
        ];
        const division: Division = {party: 'KL', from: '2026-12-07T20:18:00Z', until: null};
        // The largest group is KL/K with the two whole-party reports, or KL/L with them, or the Ts: 3 of 7.
        expect(scoreDay(day, new Map(day.map(r => [r.id, '1'])), [division]).misjoined).toBe(4);
    });
    test('a track with two parties is mixed; an unlabelled report mixes nothing', () => {
        expect(scoreDay(rows, new Map([['a', '1'], ['b', '1'], ['c', '1'], ['d', '1'], ['e', '1']])))
            .toEqual({split: {}, mixed: [['J', 'T18s']], misjoined: 1});
    });
});
