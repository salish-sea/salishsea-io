/**
 * The rule that turns a day's detections into stretches (decision 125), tested on rows with
 * no database, and the files written from a small snapshot: which day a detection is on,
 * which species a taxon is of by the register's ancestry, which bouts a stretch overlaps, and
 * which files a run writes.
 */

import { afterEach, describe, expect, test } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { WaterGrid } from '../../src/sea-distance.ts';
import type { StretchDay } from '../../src/types.ts';
import {
    BUILT_FILE, distanceM, GAP_MS, seaApart, stretchesOfDay, WHALE_ONLY, writeChanged, writeStretches,
    type BoutRow, type DayWindow, type DetectionRow, type HydrophoneRow,
} from './stretches.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901', SR = 'SSA:0000010', BG = 'SSA:0000002';
const SPECIES: Record<string, string> = {[KW]: KW, [HW]: HW, [SR]: KW, [BG]: KW, [WHALE_ONLY]: WHALE_ONLY};
const speciesOf = (taxon: string) => SPECIES[taxon] ?? taxon;

const MIN = 60_000;
const T0 = Date.parse('2026-11-19T20:00:00Z');
// Pacific midnight, in PST, on the day of T0 and the next.
const WINDOW: DayWindow = {startMs: Date.parse('2026-11-19T08:00:00Z'), endMs: Date.parse('2026-11-20T08:00:00Z')};
const A = 'feed_a', B = 'feed_b', FAR = 'feed_far';
// A and B are 1.3 km apart, FAR is 200 km away: with a 5 km range each, A and B overlap.
const HYDROPHONES: HydrophoneRow[] = [
    {id: A, slug: 'a-slug', name: 'A', lat: 48.55, lon: -123.17, rangeM: 5000},
    {id: B, slug: 'b-slug', name: 'B', lat: 48.56, lon: -123.18, rangeM: 5000},
    {id: FAR, slug: 'far-slug', name: 'Far', lat: 47.0, lon: -122.0, rangeM: 5000},
];

const det = (minutes: number, taxon: string, over: Partial<DetectionRow> = {}): DetectionRow =>
    ({feed: A, atMs: T0 + minutes * MIN, taxon, confirmed: false, ...over});
const day = (detections: DetectionRow[], bouts: BoutRow[] = [], apartM?: (a: HydrophoneRow, b: HydrophoneRow) => number): StretchDay =>
    stretchesOfDay(detections, bouts, HYDROPHONES, speciesOf, WINDOW, apartM);
const spans = (d: StretchDay) =>
    d.stretches.map(s => [s.species, (Date.parse(s.started_at) - T0) / MIN, (Date.parse(s.ended_at) - T0) / MIN, s.detections, s.whale_only.detections]);
const bout = (id: string, taxon: string, startMs: number, endMs: number | null, feed = A): BoutRow => ({id, feed, taxon, startMs, endMs});
const boutAt = (id: string, taxon: string, startMin: number, endMin: number | null, feed = A): BoutRow =>
    bout(id, taxon, T0 + startMin * MIN, endMin === null ? null : T0 + endMin * MIN, feed);

describe('a stretch', () => {
    test('breaks where two detections are more than 30 minutes apart, not at exactly 30', () => {
        const d = day([det(0, KW), det(30, KW), det(60.5, KW)]);
        expect(spans(d)).toEqual([[KW, 0, 30, 2, 0], [KW, 60.5, 60.5, 1, 0]]);
        expect(GAP_MS).toBe(30 * MIN);
    });

    test('is one species at one hydrophone: another species or hydrophone is a stretch of its own', () => {
        const d = day([det(0, KW), det(1, HW), det(2, KW, {feed: B})]);
        expect(d.stretches.map(s => [s.hydrophone, s.species])).toEqual([[A, KW], [A, HW], [B, KW]]);
    });

    test('puts the ecotypes under the killer whale, counting each taxon and its confirmed ones', () => {
        const d = day([
            det(0, SR, {confirmed: true}), det(1, SR), det(2, BG, {confirmed: true}), det(3, KW),
            det(4, HW),
        ]);
        const kw = d.stretches.find(s => s.species === KW)!;
        expect(kw.detections).toBe(4);
        expect(kw.confirmed).toBe(2);
        expect(kw.taxa).toEqual({
            [BG]: {detections: 1, confirmed: 1}, [KW]: {detections: 1, confirmed: 0}, [SR]: {detections: 2, confirmed: 1},
        });
        expect(d.species).toEqual({[BG]: KW, [HW]: HW, [KW]: KW, [SR]: KW});
    });

    test('is a stretch of one hydrophone: a detection elsewhere does not join it', () => {
        const d = day([det(0, KW), det(10, KW, {feed: B}), det(20, KW)]);
        expect(d.stretches.map(s => [s.hydrophone, s.detections])).toEqual([[A, 2], [B, 1]]);
    });

    test('has bounds in whole seconds, and every tick of it is inside them', () => {
        const ms = (m: number, extra: number) => det(m, KW, {atMs: T0 + m * MIN + extra});
        const d = day([ms(0, 700), ms(1, 999), ms(2, 1)]);
        const [stretch] = d.stretches;
        expect(stretch!.started_at).toBe('2026-11-19T20:00:00.000+00:00');
        expect(stretch!.ended_at).toBe('2026-11-19T20:02:00.000+00:00');
        for (const [at] of d.hydrophones[0]!.detections)
            expect(at * 1000).toBeGreaterThanOrEqual(Date.parse(stretch!.started_at));
        for (const [at] of d.hydrophones[0]!.detections) expect(at * 1000).toBeLessThanOrEqual(Date.parse(stretch!.ended_at));
    });
});

describe('a detection of only a whale', () => {
    test('inside a species stretch is counted on it, not as one of its detections', () => {
        const d = day([det(0, KW), det(10, WHALE_ONLY), det(20, KW)]);
        expect(spans(d)).toEqual([[KW, 0, 20, 2, 1]]);
        expect(d.stretches[0]!.taxa).toEqual({[KW]: {detections: 2, confirmed: 0}});
    });

    test('within 30 minutes of a stretch counts on it, and the stretch does not grow', () => {
        const d = day([det(0, KW), det(30, WHALE_ONLY), det(-30, WHALE_ONLY)]);
        expect(spans(d)).toEqual([[KW, 0, 0, 1, 2]]);
    });

    test('counts every one, a confirmed one separately, whoever made it', () => {
        const d = day([det(0, KW), det(1, WHALE_ONLY), det(2, WHALE_ONLY, {confirmed: true}), det(3, WHALE_ONLY, {confirmed: true})]);
        expect(d.stretches[0]!.whale_only).toEqual({detections: 3, confirmed: 2});
    });

    test('between two species\' stretches is counted once, on the nearer', () => {
        // KW ends at 0, HW begins at 40: 12 minutes is 12 from KW and 28 from HW.
        const d = day([det(0, KW), det(40, HW), det(12, WHALE_ONLY)]);
        expect(spans(d)).toEqual([[KW, 0, 0, 1, 1], [HW, 40, 40, 1, 0]]);
        expect(d.stretches.reduce((n, s) => n + s.whale_only.detections, 0)).toBe(1);
    });

    test('equally near two stretches goes to the one that began first', () => {
        const d = day([det(0, HW), det(40, KW), det(20, WHALE_ONLY)]);
        expect(spans(d)).toEqual([[HW, 0, 0, 1, 1], [KW, 40, 40, 1, 0]]);
    });

    test('equally near two stretches that began together goes to the lower species id', () => {
        const d = day([det(0, HW), det(0, KW), det(10, WHALE_ONLY)]);
        expect(d.stretches.map(s => [s.species, s.whale_only.detections])).toEqual([[KW, 1], [HW, 0]]);
    });

    test('inside two overlapping stretches counts on one only', () => {
        const d = day([det(0, KW), det(20, KW), det(5, HW), det(15, HW), det(10, WHALE_ONLY)]);
        expect(d.stretches.reduce((n, s) => n + s.whale_only.detections, 0)).toBe(1);
    });

    test('near no species\' stretch makes stretches of its own, whose species is Cetacea', () => {
        const d = day([
            det(0, KW), det(31, WHALE_ONLY),
            det(100, WHALE_ONLY, {confirmed: true}), det(120, WHALE_ONLY), det(151, WHALE_ONLY),
        ]);
        expect(spans(d)).toEqual([
            [KW, 0, 0, 1, 0], [WHALE_ONLY, 31, 31, 1, 0], [WHALE_ONLY, 100, 120, 2, 0], [WHALE_ONLY, 151, 151, 1, 0],
        ]);
        expect(d.stretches[2]).toMatchObject({detections: 2, confirmed: 1, taxa: {[WHALE_ONLY]: {detections: 2, confirmed: 1}}});
    });

    test('is not counted on a stretch at another hydrophone', () => {
        const d = day([det(0, KW), det(5, WHALE_ONLY, {feed: B})]);
        expect(d.stretches.map(s => [s.hydrophone, s.species, s.whale_only.detections])).toEqual([[A, KW, 0], [B, WHALE_ONLY, 0]]);
    });
});

describe('a tick', () => {
    test('names its own stretch, or for a whale-only detection the one it was counted on', () => {
        const d = day([det(0, KW), det(5, WHALE_ONLY), det(100, HW), det(200, WHALE_ONLY, {feed: B})]);
        expect(d.stretches.map(s => [s.hydrophone, s.species])).toEqual([[A, KW], [A, HW], [B, WHALE_ONLY]]);
        expect(d.hydrophones.map(h => h.detections.map(t => [t[1], t[3]]))).toEqual([
            [[KW, 0], [WHALE_ONLY, 0], [HW, 1]], [[WHALE_ONLY, 2]],
        ]);
    });
});

describe('a stretch\'s bouts', () => {
    test('are those of its own species and hydrophone that overlap it in time', () => {
        const d = day([det(10, KW), det(20, KW), det(50, HW)], [
            boutAt('overlaps', KW, 15, 30), boutAt('before', KW, 0, 9), boutAt('touches', KW, 0, 10),
            boutAt('other species', HW, 0, 100), boutAt('other hydrophone', KW, 0, 100, B),
            boutAt('contains', KW, -60, 60),
        ]);
        expect(d.stretches.find(s => s.species === KW)!.bouts).toEqual(['contains', 'overlaps', 'touches']);
        expect(d.stretches.find(s => s.species === HW)!.bouts).toEqual(['other species']);
    });

    test('are not named on a stretch of a species that only overlaps in time', () => {
        expect(day([det(10, KW)], [boutAt('humpback', HW, 0, 60)]).stretches[0]!.bouts).toEqual([]);
    });

    test('are of the stretch\'s species by the bout\'s taxon: an ecotype\'s bout is a killer whale\'s', () => {
        expect(day([det(10, KW)], [boutAt('srkw', SR, 0, 60)]).stretches[0]!.bouts).toEqual(['srkw']);
    });

    test('with no end yet name no stretch', () => {
        const d = day([det(10, KW), det(20, KW)], [boutAt('open', KW, 0, null), boutAt('closed', KW, 0, 30)]);
        expect(d.stretches[0]!.bouts).toEqual(['closed']);
    });
});

describe('the bouts of the day at a hydrophone', () => {
    const at = (iso: string) => Date.parse(iso);

    test('are all of the day\'s whether or not a stretch overlaps, in the order they began', () => {
        const d = day([det(0, KW)], [
            boutAt('later', HW, 100, 200), boutAt('first', HW, 50, 60), boutAt('elsewhere', HW, 50, 60, B),
        ]);
        expect(d.hydrophones[0]!.bouts.map(b => b.id)).toEqual(['first', 'later']);
        expect(d.stretches[0]!.bouts).toEqual([]);
    });

    test('include one from the day before with its real start, and exclude those wholly outside the day', () => {
        const d = day([det(0, KW)], [
            bout('from-yesterday', HW, at('2026-11-18T23:00:00Z'), at('2026-11-19T10:00:00.900Z')),
            bout('ends-at-midnight', HW, at('2026-11-18T20:00:00Z'), WINDOW.startMs),
            bout('yesterday', HW, at('2026-11-18T10:00:00Z'), at('2026-11-18T11:00:00Z')),
            bout('tomorrow', HW, WINDOW.endMs, WINDOW.endMs + MIN),
            bout('into-tomorrow', HW, at('2026-11-20T07:00:00Z'), at('2026-11-20T09:00:00Z')),
        ]);
        expect(d.hydrophones[0]!.bouts).toEqual([
            {id: 'from-yesterday', species: HW, started_at: '2026-11-18T23:00:00.000+00:00', ended_at: '2026-11-19T10:00:00.000+00:00'},
            {id: 'into-tomorrow', species: HW, started_at: '2026-11-20T07:00:00.000+00:00', ended_at: '2026-11-20T09:00:00.000+00:00'},
        ]);
    });

    test('include one with no end only on the day it began', () => {
        const open = bout('open', KW, at('2026-11-19T12:00:00Z'), null);
        expect(day([det(0, KW)], [open]).hydrophones[0]!.bouts).toEqual([
            {id: 'open', species: KW, started_at: '2026-11-19T12:00:00.000+00:00', ended_at: null},
        ]);
        const next = stretchesOfDay([{...det(0, KW), atMs: WINDOW.endMs + MIN}], [open], HYDROPHONES, speciesOf,
            {startMs: WINDOW.endMs, endMs: WINDOW.endMs + 24 * 60 * MIN});
        expect(next.hydrophones[0]!.bouts).toEqual([]);
    });

    test('add their taxa to the species map', () => {
        const d = day([det(0, HW)], [boutAt('srkw', SR, 0, 60)]);
        expect(d.species).toEqual({[HW]: HW, [SR]: KW});
    });
});

describe('the hydrophones', () => {
    test('are those with a detection that day, sorted by name then id, with their slugs and overlaps among themselves', () => {
        const d = day([det(0, KW, {feed: FAR}), det(1, KW, {feed: B}), det(2, KW)]);
        expect(d.hydrophones.map(h => [h.id, h.slug, h.name, h.hearing_range_m, h.overlaps])).toEqual([
            [A, 'a-slug', 'A', 5000, [B]], [B, 'b-slug', 'B', 5000, [A]], [FAR, 'far-slug', 'Far', 5000, []],
        ]);
        expect(d.hydrophones[0]!.location).toEqual({lat: 48.55, lon: -123.17});
    });

    test('with the same name come in the order of their ids', () => {
        const twins: HydrophoneRow[] = [{...HYDROPHONES[1]!, name: 'Same'}, {...HYDROPHONES[0]!, name: 'Same'}];
        const d = stretchesOfDay([det(0, KW), det(0, KW, {feed: B})], [], twins, speciesOf, WINDOW);
        expect(d.hydrophones.map(h => h.id)).toEqual([A, B]);
    });

    test('overlap when less than the sum of their ranges apart, not at it', () => {
        const apart = distanceM(HYDROPHONES[0]!, HYDROPHONES[1]!);
        const at = (range: number): string[] => stretchesOfDay(
            [det(0, KW), det(0, KW, {feed: B})], [],
            [{...HYDROPHONES[0]!, rangeM: range}, {...HYDROPHONES[1]!, rangeM: range}], speciesOf, WINDOW,
        ).hydrophones[0]!.overlaps;
        expect(at(apart / 2 + 1)).toEqual([B]);
        expect(at(apart / 2)).toEqual([]);
    });

    test('overlap by the distance the caller measures, not the straight line', () => {
        const d = day([det(0, KW), det(0, KW, {feed: B})], [], () => Infinity);
        expect(d.hydrophones.map(h => h.overlaps)).toEqual([[], []]);
    });

    test('carry every detection, oldest first, as whole seconds, taxon, whether confirmed and stretch', () => {
        const d = day([det(5, SR), det(0, KW, {confirmed: true}), det(1, WHALE_ONLY)]);
        const s = (m: number) => (T0 + m * MIN) / 1000;
        expect(d.hydrophones[0]!.detections).toEqual([[s(0), KW, 1, 0], [s(1), WHALE_ONLY, 0, 0], [s(5), SR, 0, 0]]);
    });

    test('are left out with their detections when the build has no row for them', () => {
        expect(day([det(0, KW, {feed: 'feed_unknown'})])).toEqual({hydrophones: [], stretches: [], species: {}});
    });
});

describe('seaApart', () => {
    // A cell is 0.01 degrees: about 0.7 km north-south and 0.8 km east-west here. Two points 4 cells
    // apart on row 5, a wall of land between them from row 1 down, the sea open along row 0.
    const rows = (wall: boolean) => Array.from({length: 10}, (_, y) =>
        Array.from({length: 20}, (_, x) => (wall && x === 10 && y > 0 ? '#' : '~')).join(''));
    const grid = (wall: boolean) => {
        const text = rows(wall), stride = 3, bits = new Uint8Array(stride * 10);
        text.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '~') bits[y * stride + (x >> 3)]! |= 0x80 >> (x & 7); }));
        return new WaterGrid(bits, {bbox: [-123, 48, -122.8, 48.1], width: 20, height: 10, cell: [0.01, 0.01]});
    };
    const at = (g: WaterGrid, col: number, row: number, id: string): HydrophoneRow =>
        ({id, slug: id, name: id, lat: g.latOf(row), lon: g.lonOf(col), rangeM: 2000});

    test('is the straight line over open water, and too far when land is between', () => {
        const open = grid(false), walled = grid(true);
        const [a, b] = [at(open, 8, 5, 'a'), at(open, 12, 5, 'b')];
        expect(seaApart(open)(a, b)).toBeCloseTo(distanceM(a, b), -1);
        expect(seaApart(open)(a, b)).toBeLessThan(4000);
        expect(seaApart(walled)(a, b)).toBe(Infinity);
        // and a hydrophone outside the mask is measured in a straight line
        const outside: HydrophoneRow = {...b, lon: -100};
        expect(seaApart(open)(a, outside)).toBeCloseTo(distanceM(a, outside), 0);
    });
});

/** A small snapshot, and the register beside it: the files a writer test runs on. */
type SnapshotRows = {
    detections?: [id: string, at: string, feed: string, taxon: string, confirmation: string][];
    bouts?: [id: string, feed: string, taxon: string, start: string, end: string | null][];
};
const loc = '{lat: 48.55, lon: -123.17}';

async function makeSnapshot(dir: string, {detections = [], bouts = []}: SnapshotRows): Promise<string> {
    const snapshot = path.join(dir, 'snapshot.duckdb');
    await mkdir(path.join(dir, 'mirrors'), {recursive: true});
    // the register: Southern Resident is a group under the killer whale taxon
    let db = await DuckDBInstance.create(':memory:');
    let conn = await db.connect();
    await conn.run(`ATTACH '${path.join(dir, 'mirrors', 'register.duckdb')}' AS register`);
    await conn.run('CREATE TABLE register.entities (entity_id VARCHAR, kind VARCHAR, label VARCHAR)');
    await conn.run('CREATE TABLE register.ancestor (entity_id VARCHAR, ancestor_id VARCHAR, depth INTEGER, ancestor_kind VARCHAR)');
    await conn.run(`INSERT INTO register.entities VALUES
        ('${KW}', 'taxon', 'Orcinus orca'), ('${HW}', 'taxon', 'Megaptera'), ('${WHALE_ONLY}', 'taxon', 'Cetacea'),
        ('${SR}', 'group', 'Southern Resident'), ('SSA:0000003', 'group', 'Resident')`);
    await conn.run(`INSERT INTO register.ancestor VALUES
        ('${SR}', 'SSA:0000003', 1, 'group'), ('${SR}', '${KW}', 2, 'taxon')`);
    await conn.run('DETACH register');
    conn.closeSync();
    db.closeSync();

    db = await DuckDBInstance.create(':memory:');
    conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.build; CREATE SCHEMA store.public');
    await conn.run('CREATE TABLE store.public.hydrophones (feed_id VARCHAR, slug VARCHAR, name VARCHAR, hearing_range_m INTEGER)');
    await conn.run(`INSERT INTO store.public.hydrophones VALUES ('${A}', 'a-slug', 'A', 5000)`);
    await conn.run(`CREATE TABLE store.build.detections (id VARCHAR, observed_at TIMESTAMPTZ, feed_id VARCHAR,
        location STRUCT(lat DOUBLE, lon DOUBLE), taxon_entity VARCHAR, confirmation VARCHAR)`);
    for (const [id, at, feed, taxon, confirmation] of detections)
        await conn.run(`INSERT INTO store.build.detections VALUES ('${id}', '${at}', '${feed}', ${loc}, '${taxon}', '${confirmation}')`);
    await conn.run(`CREATE TABLE store.build.orcasound_bouts (id VARCHAR, feed_id VARCHAR, taxon_entity VARCHAR,
        started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ)`);
    for (const [id, feed, taxon, start, end] of bouts)
        await conn.run(`INSERT INTO store.build.orcasound_bouts VALUES ('${id}', '${feed}', '${taxon}', '${start}', ${end ? `'${end}'` : 'NULL'})`);
    await conn.run('DETACH store');
    conn.closeSync();
    db.closeSync();
    return snapshot;
}

describe('writeStretches', () => {
    let dirs: string[] = [];
    const fresh = async () => { const d = await mkdtemp(path.join(tmpdir(), 'read-path-stretches-')); dirs.push(d); return d; };
    afterEach(async () => { await Promise.all(dirs.map(d => rm(d, {recursive: true, force: true}))); dirs = []; });
    const read = async (dir: string, name: string) =>
        JSON.parse(await readFile(path.join(dir, 'export', 'stretches', name), 'utf8')) as StretchDay;
    const names = async (dir: string) => (await readdir(path.join(dir, 'export', 'stretches'))).sort();

    const BASIC: SnapshotRows = {
        detections: [
            // Pacific midnight on 2026-11-20 is 08:00 UTC: these two are 10 minutes apart, on two days
            ['d1', '2026-11-20T07:55:00Z', A, SR, 'confirmed'],
            ['d2', '2026-11-20T08:05:00Z', A, KW, 'unconfirmed'],
            ['d3', '2026-11-20T08:06:00Z', A, KW, 'rejected'],
            // a day whose only detection was rejected has no file
            ['d4', '2026-11-25T20:00:00Z', A, KW, 'rejected'],
            // a hydrophone public.hydrophones does not list is left out
            ['d5', '2026-11-26T20:00:00Z', 'feed_unlisted', KW, 'confirmed'],
        ],
        bouts: [
            ['orcasound:bout_x:' + KW, A, KW, '2026-11-20T08:00:00Z', '2026-11-20T08:30:00Z'],
            ['orcasound:bout_y:' + KW, 'feed_unlisted', KW, '2026-11-20T08:00:00Z', '2026-11-20T08:30:00Z'],
        ],
    };

    test('writes a file for each Pacific day that has a detection that counts, and a marker', async () => {
        const dir = await fresh();
        const snapshot = await makeSnapshot(dir, BASIC);
        const counts = await writeStretches(snapshot, path.join(dir, 'export'), undefined, new Date('2026-11-30T12:00:00Z'));
        expect(counts).toMatchObject({files: 2, detections: 2, skipped: 1, skippedBouts: 1, written: 3, removed: 0});
        expect(await names(dir)).toEqual([BUILT_FILE, '2026-11-19.json', '2026-11-20.json'].sort());
        expect(await readdir(path.join(dir, 'export'))).toEqual(['stretches']);
        expect(JSON.parse(await readFile(path.join(dir, 'export', 'stretches', BUILT_FILE), 'utf8'))).toEqual({built_at: '2026-11-30T12:00:00.000Z'});
    });

    test('puts each side of Pacific midnight on its own day, the Southern Resident under the killer whale, and the bout on the later', async () => {
        const dir = await fresh();
        await writeStretches(await makeSnapshot(dir, BASIC), path.join(dir, 'export'));
        const before = await read(dir, '2026-11-19.json');
        const after = await read(dir, '2026-11-20.json');
        expect(before.stretches).toMatchObject([{species: KW, detections: 1, confirmed: 1, taxa: {[SR]: {detections: 1, confirmed: 1}}, bouts: []}]);
        expect(after.stretches).toMatchObject([{species: KW, detections: 1, confirmed: 0, bouts: ['orcasound:bout_x:' + KW]}]);
        expect(before.species).toEqual({[SR]: KW});
        expect(before.stretches[0]!.ended_at).toBe('2026-11-20T07:55:00.000+00:00');
        expect(before.hydrophones[0]).toMatchObject({slug: 'a-slug', bouts: []});
        expect(after.hydrophones[0]!.bouts.map(b => b.id)).toEqual(['orcasound:bout_x:' + KW]);
    });

    test('keeps a bout from another day with its real start, on the day it reaches into', async () => {
        const dir = await fresh();
        const snapshot = await makeSnapshot(dir, {
            detections: [['d1', '2026-11-20T20:00:00Z', A, HW, 'unconfirmed']],
            bouts: [['orcasound:bout_long:' + HW, A, HW, '2026-11-19T22:00:00Z', '2026-11-20T10:00:00Z']],
        });
        await writeStretches(snapshot, path.join(dir, 'export'));
        expect((await read(dir, '2026-11-20.json')).hydrophones[0]!.bouts).toEqual([
            {id: 'orcasound:bout_long:' + HW, species: HW, started_at: '2026-11-19T22:00:00.000+00:00', ended_at: '2026-11-20T10:00:00.000+00:00'},
        ]);
    });

    test('cuts whale-only detections at Pacific midnight: one just before it is on the day before, not counted on a stretch just after', async () => {
        // 2024-12-21 at Sunset Bay: a whale-only stretch ending at 23:59:41 Pacific, a killer whale stretch starting at 00:01:28
        const dir = await fresh();
        const snapshot = await makeSnapshot(dir, {
            detections: [
                ['w1', '2024-12-22T07:59:41Z', A, WHALE_ONLY, 'unconfirmed'],
                ['k1', '2024-12-22T08:01:28Z', A, KW, 'unconfirmed'],
            ],
        });
        await writeStretches(snapshot, path.join(dir, 'export'));
        const before = await read(dir, '2024-12-21.json');
        const after = await read(dir, '2024-12-22.json');
        expect(before.stretches).toMatchObject([{species: WHALE_ONLY, detections: 1, ended_at: '2024-12-22T07:59:41.000+00:00'}]);
        expect(after.stretches).toMatchObject([{species: KW, detections: 1, whale_only: {detections: 0, confirmed: 0}}]);
    });

    test('run again, writes only what differs: a day that went loses its file, the rest keep their bytes and times', async () => {
        const dir = await fresh();
        const out = path.join(dir, 'export');
        const snapshot = await makeSnapshot(dir, BASIC);
        await writeStretches(snapshot, out, undefined, new Date('2026-11-30T12:00:00Z'));
        // age the files, so that a rewrite would show
        const old = new Date('2020-01-01T00:00:00Z');
        for (const name of await names(dir)) await utimes(path.join(out, 'stretches', name), old, old);

        const again = await writeStretches(snapshot, out, undefined, new Date('2026-11-30T12:05:00Z'));
        expect(again).toMatchObject({written: 1, removed: 0});
        for (const name of ['2026-11-19.json', '2026-11-20.json'])
            expect((await stat(path.join(out, 'stretches', name))).mtime).toEqual(old);

        // the detections of 2026-11-19 are all rejected now (a moderator answered "no")
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        await conn.run(`ATTACH '${snapshot}' AS store`);
        await conn.run(`UPDATE store.build.detections SET confirmation = 'rejected' WHERE id = 'd1'`);
        await conn.run('DETACH store');
        conn.closeSync(); db.closeSync();

        const third = await writeStretches(snapshot, out, undefined, new Date('2026-11-30T12:10:00Z'));
        expect(third).toMatchObject({files: 1, written: 1, removed: 1});
        expect(await names(dir)).toEqual([BUILT_FILE, '2026-11-20.json'].sort());
        expect((await stat(path.join(out, 'stretches', '2026-11-20.json'))).mtime).toEqual(old);
    });
});

describe('writeChanged', () => {
    let dir: string;
    afterEach(() => rm(dir, {recursive: true, force: true}));

    test('leaves a killed run\'s partial files and an old swap\'s leftovers out of the directory', async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'read-path-write-changed-'));
        const out = path.join(dir, 'stretches');
        await mkdir(out);
        await writeChanged(out, new Map([['a.json', '1']]));
        await writeFile(path.join(out, 'a.json.partial'), 'half');
        await mkdir(`${out}.staging`);
        await writeChanged(out, new Map([['a.json', '2'], ['b.json', '3']]));
        expect((await readdir(out)).sort()).toEqual(['a.json', 'b.json']);
        expect(await readdir(dir)).toEqual(['stretches']);
    });
});
