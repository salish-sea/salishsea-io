/**
 * The rule that turns a day's detections into stretches (decision 125), tested on rows with
 * no database, and the files written from a small snapshot: which day a detection is on,
 * which species a taxon is of by the register's ancestry, and which bouts a stretch overlaps.
 */

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import type { StretchDay } from '../../src/types.ts';
import {
    distanceM, GAP_MS, stretchesOfDay, WHALE_ONLY, writeStretches,
    type BoutRow, type DetectionRow, type HydrophoneRow,
} from './stretches.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901', SR = 'SSA:0000010', BG = 'SSA:0000002';
const SPECIES: Record<string, string> = {[KW]: KW, [HW]: HW, [SR]: KW, [BG]: KW, [WHALE_ONLY]: WHALE_ONLY};
const speciesOf = (taxon: string) => SPECIES[taxon] ?? taxon;

const MIN = 60_000;
const T0 = Date.parse('2026-11-19T20:00:00Z');
const A = 'feed_a', B = 'feed_b', FAR = 'feed_far';
// A and B are 1.3 km apart, FAR is 200 km away: with a 5 km range each, A and B overlap.
const HYDROPHONES: HydrophoneRow[] = [
    {id: A, name: 'A', lat: 48.55, lon: -123.17, rangeM: 5000},
    {id: B, name: 'B', lat: 48.56, lon: -123.18, rangeM: 5000},
    {id: FAR, name: 'Far', lat: 47.0, lon: -122.0, rangeM: 5000},
];

const det = (minutes: number, taxon: string, over: Partial<DetectionRow> = {}): DetectionRow =>
    ({feed: A, atMs: T0 + minutes * MIN, taxon, confirmed: false, ...over});
const day = (detections: DetectionRow[], bouts: BoutRow[] = []): StretchDay =>
    stretchesOfDay(detections, bouts, HYDROPHONES, speciesOf);
const spans = (d: StretchDay) =>
    d.stretches.map(s => [s.species, (Date.parse(s.started_at) - T0) / MIN, (Date.parse(s.ended_at) - T0) / MIN, s.detections, s.whale_only]);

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

    test('between two species\' stretches is counted once, on the nearer', () => {
        // KW ends at 0, HW begins at 40: 12 minutes is 12 from KW and 28 from HW.
        const d = day([det(0, KW), det(40, HW), det(12, WHALE_ONLY)]);
        expect(spans(d)).toEqual([[KW, 0, 0, 1, 1], [HW, 40, 40, 1, 0]]);
        expect(d.stretches.reduce((n, s) => n + s.whale_only, 0)).toBe(1);
    });

    test('equally near two stretches goes to the one that began first', () => {
        const d = day([det(0, HW), det(40, KW), det(20, WHALE_ONLY)]);
        expect(spans(d)).toEqual([[HW, 0, 0, 1, 1], [KW, 40, 40, 1, 0]]);
    });

    test('inside two overlapping stretches counts on one only', () => {
        const d = day([det(0, KW), det(20, KW), det(5, HW), det(15, HW), det(10, WHALE_ONLY)]);
        expect(d.stretches.reduce((n, s) => n + s.whale_only, 0)).toBe(1);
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
        expect(d.stretches.map(s => [s.hydrophone, s.species, s.whale_only])).toEqual([[A, KW, 0], [B, WHALE_ONLY, 0]]);
    });
});

describe('a stretch\'s bouts', () => {
    const bout = (id: string, species: string, startMin: number, endMin: number | null, feed = A): BoutRow =>
        ({id, feed, species, startMs: T0 + startMin * MIN, endMs: endMin === null ? null : T0 + endMin * MIN});

    test('are those of its own species and hydrophone that overlap it in time', () => {
        const d = day([det(10, KW), det(20, KW), det(50, HW)], [
            bout('overlaps', KW, 15, 30), bout('before', KW, 0, 9), bout('touches', KW, 0, 10),
            bout('other species', HW, 0, 100), bout('other hydrophone', KW, 0, 100, B),
            bout('contains', KW, -60, 60), bout('open', KW, 20, null),
        ]);
        expect(d.stretches.find(s => s.species === KW)!.bouts).toEqual(['contains', 'open', 'overlaps', 'touches']);
        expect(d.stretches.find(s => s.species === HW)!.bouts).toEqual(['other species']);
    });

    test('are not named on a stretch of a species that only overlaps in time', () => {
        // a humpback bout at the hydrophone while only killer whales were detected
        expect(day([det(10, KW)], [bout('humpback', HW, 0, 60)]).stretches[0]!.bouts).toEqual([]);
    });
});

describe('the hydrophones', () => {
    test('are those with a detection that day, with their overlaps among themselves', () => {
        const d = day([det(0, KW), det(1, KW, {feed: B}), det(2, KW, {feed: FAR})]);
        expect(d.hydrophones.map(h => [h.id, h.name, h.hearing_range_m, h.overlaps])).toEqual([
            [A, 'A', 5000, [B]], [B, 'B', 5000, [A]], [FAR, 'Far', 5000, []],
        ]);
        expect(d.hydrophones[0]!.location).toEqual({lat: 48.55, lon: -123.17});
    });

    test('overlap when less than the sum of their ranges apart, not at it', () => {
        const apart = distanceM(HYDROPHONES[0]!, HYDROPHONES[1]!);
        const at = (range: number): string[] => stretchesOfDay(
            [det(0, KW), det(0, KW, {feed: B})], [],
            [{...HYDROPHONES[0]!, rangeM: range}, {...HYDROPHONES[1]!, rangeM: range}], speciesOf,
        ).hydrophones[0]!.overlaps;
        expect(at(apart / 2 + 1)).toEqual([B]);
        expect(at(apart / 2)).toEqual([]);
    });

    test('carry every detection, oldest first, as seconds, taxon and whether confirmed', () => {
        const d = day([det(5, SR), det(0, KW, {confirmed: true}), det(1, WHALE_ONLY)]);
        const s = (m: number) => (T0 + m * MIN) / 1000;
        expect(d.hydrophones[0]!.detections).toEqual([[s(0), KW, 1], [s(1), WHALE_ONLY, 0], [s(5), SR, 0]]);
    });

    test('are left out with their detections when the build has no row for them', () => {
        expect(day([det(0, KW, {feed: 'feed_unknown'})])).toEqual({hydrophones: [], stretches: [], species: {}});
    });
});

describe('writeStretches', () => {
    let dir: string;
    let snapshot: string;
    let exportDir: string;

    beforeAll(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'read-path-stretches-'));
        snapshot = path.join(dir, 'snapshot.duckdb');
        exportDir = path.join(dir, 'export');
        await mkdir(path.join(dir, 'mirrors'));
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
        await conn.run(`INSERT INTO store.public.hydrophones VALUES ('${A}', 'a', 'A', 5000)`);
        await conn.run(`CREATE TABLE store.build.detections (id VARCHAR, observed_at TIMESTAMPTZ, feed_id VARCHAR,
            location STRUCT(lat DOUBLE, lon DOUBLE), taxon_entity VARCHAR, confirmation VARCHAR)`);
        const loc = '{lat: 48.55, lon: -123.17}';
        await conn.run(`INSERT INTO store.build.detections VALUES
            -- Pacific midnight on 2026-11-20 is 08:00 UTC: these two are 10 minutes apart, on two days
            ('d1', '2026-11-20T07:55:00Z', '${A}', ${loc}, '${SR}', 'confirmed'),
            ('d2', '2026-11-20T08:05:00Z', '${A}', ${loc}, '${KW}', 'unconfirmed'),
            ('d3', '2026-11-20T08:06:00Z', '${A}', ${loc}, '${KW}', 'rejected'),
            -- a day whose only detection was rejected has no file
            ('d4', '2026-11-25T20:00:00Z', '${A}', ${loc}, '${KW}', 'rejected'),
            -- a hydrophone public.hydrophones does not list is left out
            ('d5', '2026-11-26T20:00:00Z', 'feed_unlisted', ${loc}, '${KW}', 'confirmed')`);
        await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
        const bout = JSON.stringify({taxon: {entity_id: KW}, location: {lat: 48.5500001, lon: -123.1700001}, observed_until: '2026-11-20T08:30:00Z'});
        await conn.run(`INSERT INTO store.build.occurrences VALUES
            ('orcasound:bout_x:${KW}', '2026-11-20T08:00:00Z', '${bout}'),
            ('maplify:whale_alert:1', '2026-11-20T08:00:00Z', '{"taxon": {"entity_id": "${KW}"}}')`);
        await conn.run('DETACH store');
        conn.closeSync();
        db.closeSync();
    });

    afterAll(() => rm(dir, {recursive: true, force: true}));

    test('writes a file for each Pacific day that has a detection that counts, and nothing else', async () => {
        expect(await writeStretches(snapshot, exportDir)).toEqual({files: 2, detections: 2, skipped: 1});
        expect((await readdir(path.join(exportDir, 'stretches'))).sort()).toEqual(['2026-11-19.json', '2026-11-20.json']);
        expect(await readdir(exportDir)).toEqual(['stretches']);
    });

    test('puts each side of Pacific midnight on its own day, and the Southern Resident under the killer whale', async () => {
        const read = async (name: string) => JSON.parse(await readFile(path.join(exportDir, 'stretches', name), 'utf8')) as StretchDay;
        const before = await read('2026-11-19.json');
        const after = await read('2026-11-20.json');
        expect(before.stretches).toMatchObject([{species: KW, detections: 1, confirmed: 1, taxa: {[SR]: {detections: 1, confirmed: 1}}, bouts: []}]);
        expect(after.stretches).toMatchObject([{species: KW, detections: 1, confirmed: 0, bouts: ['orcasound:bout_x:' + KW]}]);
        expect(before.species).toEqual({[SR]: KW});
        expect(before.stretches[0]!.ended_at).toBe('2026-11-20T07:55:00.000+00:00');
    });
});
