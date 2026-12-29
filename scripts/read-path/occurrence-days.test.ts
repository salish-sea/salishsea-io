/**
 * The day files agree with the frontend about which day an occurrence is on.
 *
 * The map asks for "the sightings on 2025-03-09" and gets one file, so the
 * build and the browser must draw the midnight line in the same place. The
 * browser draws it with Temporal in America/Los_Angeles (`dateFromObservedAt`); the build
 * draws it in DuckDB. They are two implementations of one rule, and the place
 * they could part is at a daylight-saving change, where Pacific midnight moves
 * from 08:00 to 07:00 UTC. So the fixture sits on both sides of midnight on
 * both change days, and the expected day comes from Temporal, not from a
 * hand-written table that could share the build's mistake.
 */

import { describe, test, expect, beforeAll } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdtemp, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Temporal } from 'temporal-polyfill/implementation';

import { daySegments, tracksFrom, type BranchPlace } from '../../src/segments.ts';
import { dayTracks, markedReport } from '../../src/day-tracks.ts';
import type { Occurrence } from '../../src/types.ts';
import { loadWaterGrid, waterMaskArgs } from './water-mask.ts';
import { distance } from '@turf/distance';
import { seaDistanceFor, seaLegFor, seaTieFor, straightLineInWater } from '../../src/sea-distance.ts';
import { dayContexts, dayFiles, withSegments, withTracks, PARTIAL_LIMIT, rebuildKeys, writeDays } from './occurrence-days.ts';
import { withSnapshot } from './duckdb-budget.ts';

/** The frontend's definition of a day (src/salish-sea.ts, dateFromObservedAt). */
function frontendDay(observedAt: string): string {
    return Temporal.Instant.from(observedAt)
        .toZonedDateTimeISO('America/Los_Angeles')
        .toPlainDate()
        .toString();
}

const ROWS = [
    // Spring forward, 2025-03-09: Pacific midnight is still 08:00 UTC (PST).
    {id: 'spring-before', observed_at: '2025-03-09T07:59:59Z'},
    {id: 'spring-after', observed_at: '2025-03-09T08:00:00Z'},
    // Fall back, 2025-11-02: Pacific midnight is still 07:00 UTC (PDT).
    {id: 'fall-before', observed_at: '2025-11-02T06:59:59Z'},
    {id: 'fall-after', observed_at: '2025-11-02T07:00:00Z'},
    // Two at the same instant: PostgREST ordered them arbitrarily; the file must not.
    {id: 'tie-z', observed_at: '2025-03-09T20:00:00Z'},
    {id: 'tie-y', observed_at: '2025-03-09T20:00:00Z'},
];

/** What the join reads of an occurrence, near enough: one species, one spot. */
function doc(id: string, observed_at: string, over: Record<string, unknown> = {}) {
    return {
        id, observed_at, location: {lon: -123.1, lat: 48.5}, vitality: null, identifiers: null,
        taxon: {scientific_name: 'Orcinus orca', species_id: 1}, ...over,
    };
}

let exportDir: string;
let snapshot: string;

beforeAll(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'read-path-days-'));
    snapshot = path.join(dir, 'snapshot.duckdb');
    // Named snapshot.duckdb on purpose: the file's catalog then shares the
    // schema's name, which is ambiguous unless the reader attaches it by alias.
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.build');
    await conn.run(
        'CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)',
    );
    for (const {id, observed_at} of ROWS) {
        await conn.run(
            `INSERT INTO store.build.occurrences VALUES ('${id}', '${observed_at}', '${JSON.stringify(doc(id, observed_at))}')`,
        );
    }
    // What the build knows of a day beyond its reports (decision 134): one report's animals, one day's clock.
    await conn.run('CREATE TABLE store.build.occurrence_animals (id VARCHAR, observed_at TIMESTAMPTZ, animals VARCHAR[])');
    await conn.run(`INSERT INTO store.build.occurrence_animals VALUES ('spring-after', '2025-03-09T08:00:00Z', ['0000101', '0000102'])`);
    await conn.run('CREATE SCHEMA store.snapshot');
    await conn.run('CREATE TABLE store.snapshot.day_clock (day VARCHAR, now TIMESTAMPTZ)');
    await conn.run(`INSERT INTO store.snapshot.day_clock VALUES ('2025-11-02', '2025-11-02T20:00:00Z')`);
    await conn.run('DETACH store');
    conn.closeSync();

    // A file from an earlier build for a day that no longer has occurrences.
    exportDir = path.join(dir, 'export');
    await mkdir(path.join(exportDir, 'days'), {recursive: true});
    await writeFile(path.join(exportDir, 'days', '2020-01-01.json'), '[]');

    await writeDays(snapshot, exportDir, null);
});

async function day(name: string): Promise<{id: string}[]> {
    return JSON.parse(await readFile(path.join(exportDir, 'days', `${name}.json`), 'utf8'));
}

describe('writeDays', () => {
    test.each(ROWS)('$id lands in the file for the day the frontend puts it on', async ({id, observed_at}) => {
        const ids = (await day(frontendDay(observed_at))).map(o => o.id);
        expect(ids).toContain(id);
    });

    test('each day is newest first, ties broken by id', async () => {
        expect((await day('2025-03-09')).map(o => o.id))
            .toEqual(['tie-y', 'tie-z', 'spring-after']);
    });

    test('a day with no occurrences left loses its file', async () => {
        expect((await readdir(path.join(exportDir, 'days'))).sort())
            .toEqual(['2025-03-08.json', '2025-03-09.json', '2025-11-01.json', '2025-11-02.json']);
    });

    test('the swap leaves nothing beside days/', async () => {
        expect(await readdir(exportDir)).toEqual(['days']);
    });

    test('a run after one that died mid-swap restores the last complete build first', async () => {
        // The state a crash between the two renames leaves: no days/, the last
        // complete build in days.previous. This run then fails on its snapshot,
        // and must still leave that build in place.
        const crashed = path.join(path.dirname(exportDir), 'crashed');
        await mkdir(path.join(crashed, 'days.previous'), {recursive: true});
        await writeFile(path.join(crashed, 'days.previous', '2020-01-01.json'), '[]');
        await expect(writeDays(path.join(crashed, 'no-such.duckdb'), crashed, null)).rejects.toThrow();
        expect(await readdir(path.join(crashed, 'days'))).toEqual(['2020-01-01.json']);
    });
});

// The build names the days that moved (Stelis ADR 0016): only those are rewritten, in
// place; the rest of the directory is not touched; a named day with no rows left loses
// its file; and a key that is not a date is refused.
describe('writeDays, told which days', () => {
    test('writes the named days in place and leaves the others alone', async () => {
        const dir = path.join(path.dirname(exportDir), 'partial');
        await mkdir(path.join(dir, 'days'), {recursive: true});
        await writeFile(path.join(dir, 'days', '2025-03-08.json'), '["stale but not mine to touch"]');
        await writeFile(path.join(dir, 'days', '2025-11-02.json'), '["to be rewritten"]');
        await writeFile(path.join(dir, 'days', '2020-01-01.json'), '["named, but no rows: goes"]');
        await writeFile(path.join(dir, 'days', '2025-03-09.json.partial'), 'left by a killed run');
        const counts = await writeDays(snapshot, dir, ['2025-11-02', '2020-01-01']);
        expect(counts).toEqual({files: 1, occurrences: 1, mode: 'some'});
        expect((await readdir(path.join(dir, 'days'))).sort()).toEqual(['2025-03-08.json', '2025-11-02.json']);
        expect(await readFile(path.join(dir, 'days', '2025-03-08.json'), 'utf8')).toBe('["stale but not mine to touch"]');
        expect(JSON.parse(await readFile(path.join(dir, 'days', '2025-11-02.json'), 'utf8')).map((o: {id: string}) => o.id)).toEqual(['fall-after']);
    });

    test('a day with no file yet gets one; a killed full run\'s leftovers beside the directory are swept', async () => {
        const dir = path.join(path.dirname(exportDir), 'added');
        await mkdir(path.join(dir, 'days'), {recursive: true});
        await mkdir(path.join(dir, 'days.previous'), {recursive: true});
        await writeFile(path.join(dir, 'days.previous', '2020-01-01.json'), '[]');
        const counts = await writeDays(snapshot, dir, ['2025-03-09']);
        expect(counts).toEqual({files: 1, occurrences: 3, mode: 'some'});
        expect(JSON.parse(await readFile(path.join(dir, 'days', '2025-03-09.json'), 'utf8')).map((o: {id: string}) => o.id))
            .toEqual(['tie-y', 'tie-z', 'spring-after']);
        expect((await readdir(dir)).sort()).toEqual(['days']);
    });

    test('told days but given no directory to rewrite into, a run is a full one', async () => {
        const dir = path.join(path.dirname(exportDir), 'fresh');
        await mkdir(dir, {recursive: true});
        expect((await writeDays(snapshot, dir, ['2025-03-09'])).mode).toBe('all');
        expect((await readdir(path.join(dir, 'days'))).length).toBe(4);
    });

    test('an empty list writes nothing and touches nothing', async () => {
        const dir = path.join(path.dirname(exportDir), 'nothing');
        await mkdir(path.join(dir, 'days'), {recursive: true});
        await writeFile(path.join(dir, 'days', 'x.json'), '[]');
        expect(await writeDays(snapshot, dir, [])).toEqual({files: 0, occurrences: 0, mode: 'some'});
        expect(await readdir(path.join(dir, 'days'))).toEqual(['x.json']);
    });

    test('told more days than the partial limit, the directory is replaced whole', async () => {
        const dir = path.join(path.dirname(exportDir), 'many');
        await mkdir(path.join(dir, 'days'), {recursive: true});
        await writeFile(path.join(dir, 'days', '2020-01-01.json'), '["would survive a partial run"]');
        const many = Array.from({length: PARTIAL_LIMIT + 1}, (_, i) => `2000-01-${String(1 + (i % 28)).padStart(2, '0')}`);
        expect((await writeDays(snapshot, dir, many)).mode).toBe('all');
        expect((await readdir(path.join(dir, 'days'))).sort())
            .toEqual(['2025-03-08.json', '2025-03-09.json', '2025-11-01.json', '2025-11-02.json']);
    });

    test('the variable is newline-separated days; absent is every day; a non-date, an empty key included, is refused', () => {
        expect(rebuildKeys({})).toBeNull();
        expect(rebuildKeys({STELIS_REBUILD_KEYS: ''})).toEqual([]);
        expect(rebuildKeys({STELIS_REBUILD_KEYS: '2025-11-02\n2025-03-09\n'})).toEqual(['2025-11-02', '2025-03-09']);
        expect(() => rebuildKeys({STELIS_REBUILD_KEYS: "2025-11-02') OR ('1'='1"})).toThrow(/not a date/);
        expect(() => rebuildKeys({STELIS_REBUILD_KEYS: '2025-11-02\n\n2025-03-09'})).toThrow(/not a date/);
    });
});

describe("what the build knows of a day beyond its reports (decision 134)", () => {
    const contexts = (days: readonly string[] | null) => withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        const of = await dayContexts(conn, days);
        return Object.fromEntries(['2025-03-09', '2025-11-02', '2020-01-01'].map(d => [d, of(d)]));
    });

    test("each day's reports' registered animals, and the build's clock for a day that ended less than an hour ago", async () => {
        const all = await contexts(null);
        expect(all['2025-03-09']).toEqual({animals: new Map([['spring-after', ['0000101', '0000102']]])});
        expect(all['2025-11-02']).toEqual({animals: new Map(), now: Date.parse('2025-11-02T20:00:00Z')});
        expect(all['2020-01-01']).toEqual({});
    });

    test('told which days, only those', async () => {
        const some = await contexts(['2025-11-02']);
        expect(some['2025-03-09']).toEqual({});
        expect(some['2025-11-02']!.now).toBe(Date.parse('2025-11-02T20:00:00Z'));
    });
});

describe('dayFiles', () => {
    // Rows arrive in chunks that don't line up with days; each day's file must
    // still hold all of that day, and come out once its last row has arrived.
    const J = (id: string, at: string) => JSON.stringify(doc(id, at));
    async function* chunks(...cs: [string, string][][]) { yield* cs; }

    test('one file per day across chunk boundaries, counted', async () => {
        const counts = {files: 0, occurrences: 0};
        const files = [];
        for await (const file of dayFiles(chunks(
            [['2026-09-28', J('a', '2026-09-28T20:00:00Z')], ['2026-09-29', J('b', '2026-09-29T21:00:00Z')]],
            [['2026-09-29', J('c', '2026-09-29T20:00:00Z')]],
            [],
            [['2026-09-30', J('d', '2026-09-30T20:00:00Z')]],
        ), counts)) files.push(file);
        expect(files.map(([name, body]) => [name, JSON.parse(body).map((o: {id: string}) => o.id)])).toEqual([
            ['2026-09-28.json', ['a']],
            ['2026-09-29.json', ['b', 'c']],
            ['2026-09-30.json', ['d']],
        ]);
        expect(counts).toEqual({files: 3, occurrences: 4});
    });

    test('a row with no day is on no file and is not counted', async () => {
        const counts = {files: 0, occurrences: 0};
        const out: [string, string][] = [];
        for await (const file of dayFiles((async function* () { yield [['2025-01-01', J('a', '2025-01-01T20:00:00Z')], [null, J('no-day', '2025-01-01T21:00:00Z')]] as [string | null, string][]; })(), counts))
            out.push(file);
        expect(out.map(([name, body]) => [name, JSON.parse(body).map((o: {id: string}) => o.id)])).toEqual([['2025-01-01.json', ['a']]]);
        expect(counts).toEqual({files: 1, occurrences: 1});
    });

    test('no rows, no files', async () => {
        const files = [];
        for await (const file of dayFiles(chunks())) files.push(file);
        expect(files).toEqual([]);
    });
});

// The build decides a day's segments and writes them on the rows (decision 111); the
// browser's grouping of that file must give exactly what the join gives on the rows.
describe('the segment each row carries', () => {
    const asOccurrences = (list: Record<string, unknown>[]) =>
        list.map(o => ({...o, observed_at_ms: Date.parse(o['observed_at'] as string)}) as unknown as Occurrence);
    const shape = (segments: {occurrences: {id: string}[]}[]) => segments.map(s => s.occurrences.map(o => o.id));

    test('a day written to disk has a segment on every row: the oldest report of its track', async () => {
        const rows = await readFile(path.join(exportDir, 'days', '2025-03-09.json'), 'utf8').then(JSON.parse) as {id: string, segment: string}[];
        // all three are the same species at one place within hours: one track, whose oldest is the 08:00 report
        expect(rows.map(r => [r.id, r.segment])).toEqual([['tie-y', 'spring-after'], ['tie-z', 'spring-after'], ['spring-after', 'spring-after']]);
    });

    test('the segment is the last key, and observed_at_ms is not written', () => {
        const [row] = withSegments([doc('a', '2026-09-28T20:00:00Z')]);
        expect(Object.keys(row!).at(-1)).toBe('segment');
        expect(row).not.toHaveProperty('observed_at_ms');
    });

    test('each report but a track\'s first follows the one before it in its track, oldest first and then by id, right after its segment (decision 134)', () => {
        // two at the same instant: the lower id is the older
        const rows = withSegments([doc('c', '2026-09-28T21:00:00Z'), doc('b', '2026-09-28T20:00:00Z'), doc('a', '2026-09-28T20:00:00Z')]);
        expect(rows.map(r => [r['id'], r['follows']])).toEqual([['c', 'b'], ['b', 'a'], ['a', undefined]]);
        expect(Object.keys(rows[0]!).slice(-2)).toEqual(['segment', 'follows']);
        expect(rows[2]).not.toHaveProperty('follows');
    });

    // A fixed-seed generator, so a failure reproduces.
    function rng(seed: number) {
        return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    }

    test("grouping a built day by its field gives the build's join (dayTracks) exactly, for 300 generated days", () => {
        const rand = rng(20261104);
        const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
        const taxa = [
            {scientific_name: 'Orcinus orca', species_id: 1}, {scientific_name: 'Orcinus orca ater', species_id: 1},
            {scientific_name: 'Megaptera novaeangliae', species_id: 2}, {scientific_name: null, species_id: null},
        ];
        for (let n = 0; n < 300; n++) {
            const size = 1 + Math.floor(rand() * 40);
            const list = Array.from({length: size}, (_, i) => doc(
                `r${String(i).padStart(2, '0')}`,
                // quarter-hours, some in the same instant, so the tie rule is exercised
                new Date(Date.UTC(2026, 9, 5, 12) + Math.floor(rand() * 40) * 15 * 60_000 * (rand() < 0.2 ? 0 : 1)).toISOString(),
                {
                    location: {lon: -123.2 + rand() * 0.5, lat: 48.3 + rand() * 0.5},
                    taxon: pick(taxa), vitality: rand() < 0.05 ? 'dead' : null,
                    identifiers: rand() < 0.3 ? [pick(['J35', 'K12', 'T65A', 'L pod', "Bigg's"])] : null,
                },
            )).sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at) || (a.id < b.id ? -1 : 1));
            const joined = dayTracks(list);
            const grouped = daySegments(asOccurrences(withSegments(list)));
            expect(shape(grouped)).toEqual(shape(joined));
            expect(grouped.map(s => [s.expectedTravelSpeedKmph, s.lastOccurrenceAt.valueOf(), s.taxon]))
                .toEqual(joined.map(s => [s.expectedTravelSpeedKmph, s.lastOccurrenceAt.valueOf(), s.taxon]));
        }
    });
});

describe('the day writer with the water mask (salish-20u7.3)', () => {
    const fixture = (name: string) => new URL(`./fixtures/water-mask/${name}`, import.meta.url).pathname;
    const mask = fixture('water-mask');
    // The Saltspring pair of 2025-07-14: 13 km apart in a straight line, 29 km round the island by sea.
    const trincomali = doc('trincomali', '2025-07-14T19:09:00Z', {location: {lon: -123.46, lat: 48.88}});
    const mapleBay = doc('maple-bay', '2025-07-14T20:32:00Z', {location: {lon: -123.60, lat: 48.80}});
    const written = async (distanceM?: ReturnType<typeof seaDistanceFor>) => {
        // the file lists a day newest first
        const rows: [string, string][] = [[ '2025-07-14', JSON.stringify(mapleBay)], ['2025-07-14', JSON.stringify(trincomali)]];
        let body = '';
        for await (const [, text] of dayFiles((async function* () { yield rows; })(), undefined, distanceM)) body = text;
        return JSON.parse(body) as {id: string, segment: string}[];
    };

    test('without a mask the pair share a segment; with it, each has its own', async () => {
        expect((await written()).map(r => [r.id, r.segment])).toEqual([['maple-bay', 'trincomali'], ['trincomali', 'trincomali']]);
        const bySea = await written(seaDistanceFor(loadWaterGrid(`${mask}.png`, `${mask}.json`)));
        expect(bySea.map(r => [r.id, r.segment])).toEqual([['maple-bay', 'maple-bay'], ['trincomali', 'trincomali']]);
    });

    test('--water-mask <png> <json> is taken out of the arguments and loads the grid', () => {
        const none = waterMaskArgs(['snapshot.duckdb']);
        expect(none).toEqual({rest: ['snapshot.duckdb'], distanceM: undefined, legOf: undefined, tieOf: undefined});
        const given = waterMaskArgs(['snapshot.duckdb', '--water-mask', `${mask}.png`, `${mask}.json`]);
        expect(given.rest).toEqual(['snapshot.duckdb']);
        expect(given.distanceM!([-123.46, 48.88], [-123.60, 48.80])).toBeNull();
        expect(() => waterMaskArgs(['snapshot.duckdb', '--water-mask', `${mask}.png`])).toThrow(/two paths/);
    });
});

describe('the leg a routed report carries (salish-20u7.4, decision 113)', () => {
    const base = new URL('./fixtures/water-mask/water-mask', import.meta.url).pathname;
    const grid = loadWaterGrid(`${base}.png`, `${base}.json`);
    const [distanceM, legOf] = [seaDistanceFor(grid), seaLegFor(grid)];
    // Active Pass end to end: 7 km apart in a straight line, a little more by water, and the line crosses Galiano or Mayne.
    const west = doc('west', '2026-09-19T18:00:00Z', {location: {lon: -123.35, lat: 48.85}});
    const east = doc('east', '2026-09-19T18:40:00Z', {location: {lon: -123.27, lat: 48.88}});
    // Two points across open Strait of Georgia.
    const open1 = doc('open-1', '2026-09-19T18:00:00Z', {location: {lon: -123.45, lat: 49.20}});
    const open2 = doc('open-2', '2026-09-19T18:40:00Z', {location: {lon: -123.40, lat: 49.25}});

    test('the later report gets the route, ends included, after its segment', () => {
        expect(straightLineInWater(grid, [-123.35, 48.85], [-123.27, 48.88])).toBe(false);
        const [first, second] = withSegments([west, east], distanceM, legOf);
        expect(Object.keys(first!)).not.toContain('leg');
        expect(Object.keys(second!).slice(-3)).toEqual(['segment', 'follows', 'leg']);
        expect(second!['segment']).toBe('west');
        const leg = second!['leg'] as [number, number][];
        expect(leg.length).toBeGreaterThan(2);
        expect(leg[0]).toEqual([-123.35, 48.85]);
        expect(leg.at(-1)).toEqual([-123.27, 48.88]);
        for (const point of leg.flat()) expect(point).toBe(Math.round(point * 1e5) / 1e5);
    });

    test('a leg in open water writes nothing', () => {
        expect(straightLineInWater(grid, [-123.45, 49.20], [-123.40, 49.25])).toBe(true);
        const rows = withSegments([open1, open2], distanceM, legOf);
        expect(rows.map(r => r['segment'])).toEqual(['open-1', 'open-1']);
        expect(rows.every(r => !('leg' in r))).toBe(true);
    });

    test('a build without a mask writes no leg', () => {
        expect(withSegments([west, east]).every(r => !('leg' in r))).toBe(true);
    });

    test('a pair that does not join (the Saltspring leg) has no leg: each report starts its segment', () => {
        const trincomali = doc('trincomali', '2025-07-14T19:09:00Z', {location: {lon: -123.46, lat: 48.88}});
        const mapleBay = doc('maple-bay', '2025-07-14T20:32:00Z', {location: {lon: -123.60, lat: 48.80}});
        expect(withSegments([trincomali, mapleBay], distanceM, legOf).every(r => !('leg' in r))).toBe(true);
    });
});

describe('the area and the tie a bout carries (decision 126)', () => {
    const base = new URL('./fixtures/water-mask/water-mask', import.meta.url).pathname;
    const grid = loadWaterGrid(`${base}.png`, `${base}.json`);
    const [distanceM, legOf, tieOf] = [seaDistanceFor(grid), seaLegFor(grid), seaTieFor(grid)];
    const humpback = {scientific_name: 'Megaptera novaeangliae', species_id: 2};
    const sighting = (id: string, at: string, lon: number, lat: number) => doc(id, at, {location: {lon, lat}, taxon: humpback, provider_slug: 'maplify', accuracy: 1500});
    const bout = (id: string, at: string, lon: number, lat: number) => doc(id, at, {location: {lon, lat}, taxon: humpback, provider_slug: 'orcasound', accuracy: 6000});
    const byId = (rows: Record<string, unknown>[]) => Object.fromEntries(rows.map(r => [r['id'], r]));
    // open water in the Strait of Georgia, a sighting 3, 5 and 8 km out of a bout's 6 km range, going north
    const hydrophone = {lon: -123.45, lat: 49.20};
    const north = (km: number) => hydrophone.lat + (6 + km) / 111.19;

    test('a bout is marked area_m with its radius; a sighting is not', () => {
        const rows = byId(withSegments([sighting('s', '2026-11-20T18:00:00Z', -123.45, 49.30), bout('b', '2026-11-20T19:00:00Z', hydrophone.lon, hydrophone.lat)], distanceM, legOf, tieOf));
        expect(rows['b']).toMatchObject({area_m: 6000});
        expect(rows['s']).not.toHaveProperty('area_m');
    });

    test('a bout mid-track: the sighting after it has a leg from the sighting before it, and the bout none', () => {
        // Active Pass: the straight line between the two sightings crosses land; the bout is in open water between in time only
        const west = sighting('s1', '2026-11-20T18:00:00Z', -123.35, 48.85), east = sighting('s2', '2026-11-20T19:30:00Z', -123.27, 48.88);
        const between = bout('b', '2026-11-20T18:40:00Z', -123.31, 48.865);
        const rows = byId(withSegments([east, between, west], distanceM, legOf, tieOf));
        expect(rows['s1']).not.toHaveProperty('leg');
        expect(rows['b']).not.toHaveProperty('leg');
        const leg = rows['s2']!['leg'] as [number, number][];
        expect(leg[0]).toEqual([-123.35, 48.85]);
        expect(leg.at(-1)).toEqual([-123.27, 48.88]);
        // the same segment, with no bout between, has the same leg
        expect(byId(withSegments([east, west], distanceM, legOf, tieOf))['s2']!['leg']).toEqual(leg);
        expect(Object.keys(rows['s2']!).slice(-3)).toEqual(['segment', 'follows', 'leg']);
    });

    test('a track ending in a bout, its last sighting outside the range: the bout carries the tie', () => {
        const rows = byId(withSegments([
            bout('b', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat),
            sighting('s2', '2026-11-20T19:00:00Z', hydrophone.lon, north(3)),
            sighting('s1', '2026-11-20T18:00:00Z', hydrophone.lon, north(5)),
        ], distanceM, legOf, tieOf));
        const tie = rows['b']!['tie'] as [number, number][];
        expect(tie[0]).toEqual([hydrophone.lon, Math.round(north(3) * 1e5) / 1e5]);
        const end = tie.at(-1)!;
        expect(distance(end, [hydrophone.lon, hydrophone.lat]) * 1000).toBeCloseTo(6000, -1);
        expect(rows['s1']).not.toHaveProperty('tie');
        expect(rows['s2']).not.toHaveProperty('tie');
    });

    test('a track beginning with a bout: the tie runs from the range to the first sighting', () => {
        const rows = byId(withSegments([
            sighting('s2', '2026-11-20T20:00:00Z', hydrophone.lon, north(3)),
            sighting('s1', '2026-11-20T19:00:00Z', hydrophone.lon, north(5)),
            bout('b', '2026-11-20T18:00:00Z', hydrophone.lon, hydrophone.lat),
        ], distanceM, legOf, tieOf));
        const tie = rows['b']!['tie_start'] as [number, number][];
        expect(rows['b']).not.toHaveProperty('tie');
        expect(tie.at(-1)).toEqual([hydrophone.lon, Math.round(north(5) * 1e5) / 1e5]);
        expect(distance(tie[0]!, [hydrophone.lon, hydrophone.lat]) * 1000).toBeCloseTo(6000, -1);
    });

    test('the last sighting inside the range: no tie', () => {
        const rows = withSegments([
            bout('b', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat),
            sighting('s2', '2026-11-20T19:00:00Z', hydrophone.lon, hydrophone.lat + 0.02),
            sighting('s1', '2026-11-20T18:00:00Z', hydrophone.lon, hydrophone.lat + 0.03),
        ], distanceM, legOf, tieOf);
        expect(rows.some(r => 'tie' in r)).toBe(false);
    });

    test('one sighting and bouts, or only bouts: no tie', () => {
        const one = withSegments([
            bout('b2', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat),
            sighting('s', '2026-11-20T19:00:00Z', hydrophone.lon, north(3)),
            bout('b1', '2026-11-20T18:00:00Z', hydrophone.lon, hydrophone.lat),
        ], distanceM, legOf, tieOf);
        expect(one.some(r => 'tie' in r)).toBe(false);
        const only = withSegments([bout('b2', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat), bout('b1', '2026-11-20T18:00:00Z', hydrophone.lon, hydrophone.lat)], distanceM, legOf, tieOf);
        expect(only.some(r => 'tie' in r)).toBe(false);
        expect(only.every(r => r['area_m'] === 6000)).toBe(true);
    });

    test('a tie that would cross land is routed by sea; its end is in water', () => {
        // Active Pass: a bout with a 1.5 km range at the east point, the sighting at the west point
        const centre = {lon: -123.27, lat: 48.88};
        const rows = byId(withSegments([
            {...bout('b', '2026-11-20T20:00:00Z', centre.lon, centre.lat), accuracy: 1500},
            sighting('s2', '2026-11-20T19:00:00Z', -123.35, 48.85),
            sighting('s1', '2026-11-20T18:30:00Z', -123.37, 48.84),
        ], distanceM, legOf, tieOf));
        const tie = rows['b']!['tie'] as [number, number][];
        expect(tie.length).toBeGreaterThan(2);
        for (let i = 1; i < tie.length; i++) expect(straightLineInWater(grid, tie[i - 1]!, tie[i]!), `hop ${i}`).toBe(true);
        expect(grid.isWater(tie.at(-1)![0], tie.at(-1)![1])).toBe(true);
    });

    test('without a mask the tie is the straight line to the nearest point of the edge', () => {
        const rows = byId(withSegments([
            bout('b', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat),
            sighting('s2', '2026-11-20T19:00:00Z', hydrophone.lon, north(3)),
            sighting('s1', '2026-11-20T18:00:00Z', hydrophone.lon, north(5)),
        ]));
        const tie = rows['b']!['tie'] as [number, number][];
        expect(tie).toHaveLength(2);
        expect(tie[1]![0]).toBeCloseTo(hydrophone.lon, 5);
    });

    test('which reports join, and the segment ids, are the same with the areas marked or not', () => {
        const list = [
            bout('b', '2026-11-20T20:00:00Z', hydrophone.lon, hydrophone.lat),
            sighting('s2', '2026-11-20T19:00:00Z', hydrophone.lon, north(3)),
            sighting('s1', '2026-11-20T18:00:00Z', hydrophone.lon, north(5)),
        ];
        const withAreas = withSegments(list, distanceM, legOf, tieOf).map(r => r['segment']);
        const asPoints = withSegments(list.map(r => ({...r, provider_slug: 'maplify'})), distanceM, legOf, tieOf).map(r => r['segment']);
        expect(withAreas).toEqual(asPoints);
    });

    test('a line that skips a bout is searched as far as the hops it replaces (the Orcasound Lab case)', () => {
        // Each sighting is within the join's 20 km by sea of the bout (19.3 and 11.9 km), but San Juan Island lies
        // between them and no route joins them within 20 km: the leg skipping the bout needs the two limits together.
        const a = sighting('s1', '2026-11-20T14:00:00Z', -123.02, 48.43), c = sighting('s2', '2026-11-20T18:00:00Z', -123.17, 48.66);
        const lab = bout('b', '2026-11-20T16:00:00Z', -123.1735, 48.5583);
        const rows = byId(withSegments([c, lab, a], distanceM, legOf, tieOf));
        expect(new Set((Object.values(rows) as Record<string, unknown>[]).map(r => r['segment'])).size).toBe(1);
        const leg = rows['s2']!['leg'] as [number, number][];
        expect(leg).toBeDefined();
        expect(leg[0]).toEqual([-123.02, 48.43]);
        expect(leg.at(-1)).toEqual([-123.17, 48.66]);
        for (let i = 1; i < leg.length; i++) expect(straightLineInWater(grid, leg[i - 1]!, leg[i]!), `hop ${i}`).toBe(true);
        expect(rows['b']).not.toHaveProperty('leg');
    });

    test('a bout from before the first sighting to after the last carries both ties', () => {
        const long = {...bout('b', '2026-11-20T18:00:00Z', hydrophone.lon, hydrophone.lat), observed_until: '2026-11-20T22:00:00Z'};
        const rows = byId(withSegments([
            sighting('s3', '2026-11-20T21:20:00Z', hydrophone.lon, north(2)),
            sighting('s2', '2026-11-20T20:00:00Z', hydrophone.lon, north(3)),
            sighting('s1', '2026-11-20T18:30:00Z', hydrophone.lon, north(4)),
            long,
        ], distanceM, legOf, tieOf));
        expect(rows['b']).toHaveProperty('tie');
        expect(rows['b']).toHaveProperty('tie_start');
        expect((rows['b']!['tie'] as [number, number][])[0]).toEqual([hydrophone.lon, Math.round(north(2) * 1e5) / 1e5]);
        expect((rows['b']!['tie_start'] as [number, number][]).at(-1)).toEqual([hydrophone.lon, Math.round(north(4) * 1e5) / 1e5]);
    });

    test('a gap where the route does not pass through the skipped bout\'s range (Orcasound Lab, 27.4 km round San Juan Island)', () => {
        // Both sightings join through the bout (19.3 and 11.9 km by sea), but the route between them goes up the
        // island's east side and comes no nearer the hydrophone than 9.6 km: it says the animals were not where the bout says.
        const a = sighting('s1', '2026-11-20T14:00:00Z', -123.00, 48.44), c = sighting('s2', '2026-11-20T18:00:00Z', -123.10, 48.63);
        const lab = bout('b', '2026-11-20T16:00:00Z', -123.1735, 48.5583);
        const rows = byId(withSegments([c, lab, a], distanceM, legOf, tieOf));
        expect(rows['s2']).toMatchObject({gap: true});
        expect(rows['s2']).not.toHaveProperty('leg');
        expect(rows['s1']).not.toHaveProperty('gap');
        expect(rows['b']).not.toHaveProperty('gap');
        // the segments are the same as without the bout being skipped: the join is not touched
        expect(new Set((Object.values(rows) as Record<string, unknown>[]).map(r => r['segment'])).size).toBe(1);
    });

    test('a leg whose route does pass through the range is still drawn (the other side of the island)', () => {
        const a = sighting('s1', '2026-11-20T14:00:00Z', -123.02, 48.43), c = sighting('s2', '2026-11-20T18:00:00Z', -123.17, 48.66);
        const rows = byId(withSegments([c, bout('b', '2026-11-20T16:00:00Z', -123.1735, 48.5583), a], distanceM, legOf, tieOf));
        expect(rows['s2']).toHaveProperty('leg');
        expect(rows['s2']).not.toHaveProperty('gap');
    });

    test('with two skipped bouts, a line through one range and not the other is a gap; through both, it is drawn', () => {
        const here = {lon: -123.45, lat: 49.20};
        const s1 = sighting('s1', '2026-11-20T14:00:00Z', here.lon, here.lat + 0.12);
        const a = bout('a', '2026-11-20T15:00:00Z', here.lon, here.lat);
        // 14 km east of the first: the line between the sightings, down the first's meridian, is 14 km from this one
        const b = bout('b', '2026-11-20T16:30:00Z', here.lon + 0.2, here.lat);
        const s2 = sighting('s2', '2026-11-20T18:00:00Z', here.lon, here.lat - 0.12);
        expect(byId(withSegments([s2, b, a, s1], distanceM, legOf, tieOf))['s2']).toMatchObject({gap: true});
        const through = byId(withSegments([s2, a, s1], distanceM, legOf, tieOf));
        expect(through['s2']).not.toHaveProperty('gap');
        expect(through['s2']).not.toHaveProperty('leg');
        // and the one off the line alone is a gap too
        expect(byId(withSegments([s2, b, s1], distanceM, legOf, tieOf))['s2']).toMatchObject({gap: true});
    });
});

describe('a report that only relays a hydrophone (decision 128)', () => {
    const base = new URL('./fixtures/water-mask/water-mask', import.meta.url).pathname;
    const grid = loadWaterGrid(`${base}.png`, `${base}.json`);
    const [distanceM, legOf, tieOf] = [seaDistanceFor(grid), seaLegFor(grid), seaTieFor(grid)];
    const humpback = {scientific_name: 'Megaptera novaeangliae', species_id: 2};
    const report = (id: string, at: string, lon: number, lat: number, body: string, extra: Record<string, unknown> = {}) =>
        doc(id, at, {location: {lon, lat}, taxon: humpback, provider_slug: 'maplify', accuracy: 1500, body, ...extra});
    const byId = (rows: Record<string, unknown>[]) => Object.fromEntries(rows.map(r => [r['id'], r]));
    const s1 = report('s1', '2026-11-20T18:00:00Z', -123.25, 48.50, 'Humpback heading north (A B)');
    const s2 = report('s2', '2026-11-20T19:30:00Z', -123.25, 48.60, 'Humpback heading north (A B)');
    const relayed = report('r', '2026-11-20T18:40:00Z', -123.25, 48.55, '[Orca Network] Humpback calls audible on Orcasound Lab hydrophone, location approximate (A B)');

    test('a relayed report carries the hydrophone it relays; any other report does not', () => {
        const rows = byId(withSegments([s2, relayed, s1], distanceM, legOf, tieOf));
        expect(rows['r']).toMatchObject({relays: 'orcasound-lab'});
        expect(rows['s1']).not.toHaveProperty('relays');
        expect(rows['s2']).not.toHaveProperty('relays');
    });

    test('it stays in its segment, which the join does not change, and carries no area, tie or gap', () => {
        const without = byId(withSegments([s2, s1], distanceM, legOf, tieOf));
        const rows = byId(withSegments([s2, relayed, s1], distanceM, legOf, tieOf));
        expect(rows['r']!['segment']).toBe(rows['s1']!['segment']);
        expect(rows['s1']!['segment']).toBe(without['s1']!['segment']);
        for (const key of ['area_m', 'leg', 'gap', 'tie', 'tie_start']) expect(rows['r']).not.toHaveProperty(key);
        // its position and accuracy are as they were
        expect(rows['r']).toMatchObject({location: {lon: -123.25, lat: 48.55}, accuracy: 1500});
        // the sightings either side of it are joined as if it were absent, though the later one follows it (decision 134)
        expect(rows['s2']!['follows']).toBe('r');
        expect({...rows['s2'], follows: 's1'}).toEqual(without['s2']);
    });

    test('a line that skips a relayed report is searched out to the limits of both hops the join took, as one that skips a bout is', () => {
        // 10.5 km north to the relayed report, 10.5 km on: each hop joined within 20 km, the two together 21 km, over the limit of one hop
        const west = report('w', '2026-11-20T18:00:00Z', -123.25, 48.45, 'Humpback heading north (A B)');
        const middle = report('m', '2026-11-20T19:00:00Z', -123.25, 48.545, '[Orca Network] Humpback calls audible on Andrews Bay hydrophone, location approximate (A B)');
        const east = report('e', '2026-11-20T20:00:00Z', -123.25, 48.64, 'Humpback heading north (A B)');
        const hops: number[] = [];
        const spy: typeof legOf = (a, b, n) => { hops.push(n ?? 1); return legOf(a, b, n); };
        const rows = byId(withSegments([east, middle, west], distanceM, spy, tieOf));
        expect(rows['m']).toMatchObject({relays: 'andrews-bay'});
        expect(new Set((Object.values(rows) as Record<string, unknown>[]).map(r => r['segment'])).size).toBe(1);
        expect(hops).toEqual([2]);
    });

    test('only Maplify\'s reports and our own without an accuracy of their own are read', () => {
        const text = 'Humpback calls audible on Orcasound Lab hydrophone, location approximate';
        const marked = (extra: Record<string, unknown>) => withSegments([report('x', '2026-11-20T18:40:00Z', -123.25, 48.55, text, extra)], distanceM, legOf, tieOf)[0]!;
        expect(marked({})).toHaveProperty('relays');
        expect(marked({provider_slug: 'direct', accuracy: null})).toHaveProperty('relays');
        expect(marked({provider_slug: 'direct', accuracy: 820})).not.toHaveProperty('relays');
        expect(marked({provider_slug: 'inaturalist'})).not.toHaveProperty('relays');
        expect(marked({provider_slug: 'orcasound', accuracy: 6000})).not.toHaveProperty('relays');
        expect(marked({provider_slug: 'orcasound', accuracy: 6000})).toHaveProperty('area_m');
    });

    test('a report that gives its own direction, or says it was seen, is left alone', () => {
        for (const body of [
            'Humpback calls on Orcasound Lab hydrophone, northbound', 'J pod spread NE bound audible on Sunset Bay Hydrophone',
            'Humpback blows visible, calls audible on Orcasound Lab hydrophone', 'Humpback calls on Lime Kiln hydrophone',
        ]) expect(withSegments([report('x', '2026-11-20T18:40:00Z', -123.25, 48.55, body)])[0], body).not.toHaveProperty('relays');
    });
});

// What the build writes for tracks that fork and meet (decision 134), from places made by hand as
// the branching rule gives them, and from the rule itself, told the day's clock.
describe('what the build writes where a track forks or meets (decision 134)', () => {
    const at = (minutes: number) => new Date(Date.parse('2026-11-20T18:00:00Z') + minutes * 60_000).toISOString();
    const sighting = (id: string, minutes: number, lon: number, lat: number, more: Record<string, unknown> = {}) =>
        doc(id, at(minutes), {location: {lon, lat}, provider_slug: 'maplify', ...more});
    const bout = (id: string, minutes: number, until: number, lon: number, lat: number) =>
        doc(id, at(minutes), {location: {lon, lat}, provider_slug: 'orcasound', accuracy: 3000, observed_until: at(until)});
    // A route that says which two points it joins: their midpoint, a little north.
    const legOf = (a: [number, number], b: [number, number]): [number, number][] => [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.01], b];
    const tieOf = (s: [number, number], centre: [number, number]): [number, number][] => [s, centre];
    const write = (list: Record<string, unknown>[], places: Record<string, BranchPlace>) =>
        Object.fromEntries(withTracks(list, tracksFrom(list.map(markedReport), new Map(Object.entries(places))), legOf, tieOf).map(r => [r['id'], r]));

    test('a sighting that follows one branch and meets another writes meets and meet_leg, and its leg is the one along follows', () => {
        const rows = write([
            sighting('a', 0, -123.3, 48.5), sighting('b', 10, -123.25, 48.52), sighting('c', 20, -123.25, 48.48), sighting('d', 30, -123.2, 48.5),
        ], {a: {segment: 'a'}, b: {segment: 'a', follows: 'a'}, c: {segment: 'a', follows: 'a'}, d: {segment: 'a', follows: 'b', meets: 'c'}});
        expect(rows['d']).toMatchObject({follows: 'b', meets: 'c'});
        expect(rows['d']!['leg']).toEqual(legOf([-123.25, 48.52], [-123.2, 48.5]));
        expect(rows['d']!['meet_leg']).toEqual(legOf([-123.25, 48.48], [-123.2, 48.5]));
        expect(Object.keys(rows['d']!).slice(-5)).toEqual(['segment', 'follows', 'meets', 'leg', 'meet_leg']);
        expect(rows['c']!['meets']).toBeUndefined();
    });

    test('a bout heard across a fork ends neither branch, so it gets no tie; one after the fork ties to its branch', () => {
        const day = [
            bout('x', 0, 60, -123.32, 48.5), sighting('a', 5, -123.3, 48.5), sighting('b', 10, -123.25, 48.52), sighting('c', 20, -123.25, 48.48),
            sighting('d', 30, -123.2, 48.52), sighting('e', 40, -123.2, 48.48),
        ];
        const places: Record<string, BranchPlace> = {x: {segment: 'x'}, a: {segment: 'x', follows: 'x'}, b: {segment: 'x', follows: 'a'},
            c: {segment: 'x', follows: 'a'}, d: {segment: 'x', follows: 'b'}, e: {segment: 'x', follows: 'c'}};
        expect(write(day, places)['x']!['tie']).toBeUndefined();
        // the same bout heard after the fork, on b's branch: it ends that branch, and ties to its last sighting
        const after = write([...day.filter(r => r.id !== 'x' && r.id !== 'd'), bout('y', 15, 60, -123.18, 48.53)],
            {...places, a: {segment: 'a'}, b: {segment: 'a', follows: 'a'}, c: {segment: 'a', follows: 'a'}, e: {segment: 'a', follows: 'c'}, y: {segment: 'a', follows: 'b'}});
        expect(after['y']!['tie']).toEqual([[-123.25, 48.52], [-123.18, 48.53]]);
    });

    test("a bout that ends two chains ties to the head chain's last sighting, where the map puts the label", () => {
        // s is followed by b within the hour and by c 80 minutes later, so s is not a fork (a meet stored as
        // `follows` looks like this); the bout x, heard from before s until after c, ends both chains. The
        // head's chain is the one whose newest sighting is the latest, c's, so the tie runs from c, not from b.
        const rows = write([
            sighting('a', 0, -123.4, 48.5), bout('x', 5, 300, -123.32, 48.5), sighting('s', 10, -123.3, 48.5),
            sighting('b', 20, -123.2, 48.52), sighting('c', 90, -123.2, 48.47),
        ], {a: {segment: 'a'}, x: {segment: 'a', follows: 'a'}, s: {segment: 'a', follows: 'x'},
            b: {segment: 'a', follows: 's'}, c: {segment: 'a', follows: 's'}});
        expect(rows['x']!['tie']).toEqual([[-123.2, 48.47], [-123.32, 48.5]]);
    });

    test('a document that arrives with an old track is written from the new tracks alone', () => {
        // b followed a, met c and had a leg, a gap and a tie; now it is a track of its own, and only a still follows nothing
        const old = {follows: 'a', meets: 'c', leg: [[0, 0], [1, 1]], meet_leg: [[0, 0], [1, 1]], gap: true, tie: [[0, 0], [1, 1]], tie_start: [[0, 0], [1, 1]]};
        const rows = write([sighting('a', 0, -123.3, 48.5), sighting('c', 5, -123.3, 48.45), sighting('b', 10, -123.25, 48.52, old)],
            {a: {segment: 'a'}, c: {segment: 'a', follows: 'a'}, b: {segment: 'b'}});
        expect(rows['b']).toMatchObject({segment: 'b'});
        for (const key of Object.keys(old)) expect(rows['b']).not.toHaveProperty(key);
        expect(rows['c']).toMatchObject({segment: 'a', follows: 'a'});
    });

    test("the build's clock holds a meet back until the quiet branch has been quiet an hour", () => {
        // On a plane where lon and lat are kilometres: p heads north and goes quiet at 18:20; q is
        // 12 km east; m, at 18:50, is 8 km from p's last report and 4 km from q's, so it follows q,
        // and once p has been quiet an hour it meets p too, which joins the two tracks.
        const flat = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 1000;
        const day = [sighting('p1', 0, 0, 0), sighting('p2', 20, 0, 2), sighting('q1', 10, 12, 2), sighting('m', 50, 8, 2)];
        const written = (now?: number) => Object.fromEntries(withSegments(day, flat, undefined, undefined, now === undefined ? {} : {now}).map(r => [r['id'], r]));
        const quietUntil = Date.parse(at(20)) + 60 * 60_000;
        expect(written(quietUntil)['m']).toMatchObject({segment: 'q1', follows: 'q1'});
        expect(written(quietUntil)['m']).not.toHaveProperty('meets');
        expect(written(quietUntil + 60_000)['m']).toMatchObject({segment: 'p1', follows: 'q1', meets: 'p2'});
        // a day with no clock is a past day: every branch has been quiet long enough
        expect(written()['m']).toMatchObject({segment: 'p1', meets: 'p2'});
    });

    // The registered animals each report names reach the rule (decision 134), on the plane of
    // src/branching.test.ts's names cases: a heads north fast to b, 13 km in 45 minutes; c, 7.5 km
    // south of a five minutes after b, is too far for b to take, so it may fork from a (7.5 km back)
    // or follow q, 10 km east of it; the fork scores lower.
    const flatKm = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 1000;
    const names = (byId: Record<string, string[]>) => ({animals: new Map(Object.entries(byId))});
    const placed = (day: Record<string, unknown>[], context = {}) =>
        Object.fromEntries(withSegments(day, flatKm, undefined, undefined, context).map(r => [r['id'], r]));

    test("the build's names choose between a fork and a branch's newest report", () => {
        const day = [sighting('a', 0, 0, 0), sighting('q', 0, 10, -7.5), sighting('b', 45, 0, 13), sighting('c', 50, 0, -7.5)];
        expect(placed(day)['c']).toMatchObject({segment: 'a', follows: 'a'});
        // q names c's animal and a's branch names another, so q's track takes c, not the fork
        expect(placed(day, names({a: ['0000102'], b: ['0000102'], q: ['0000101'], c: ['0000101']}))['c'])
            .toMatchObject({segment: 'q', follows: 'q'});
    });

    test("the build's names don't separate a fork: the branches stay one group unless the distances part them", () => {
        // c forks from a; b2 and c2 stay within 10 km, and the two sides name different animals
        const day = [sighting('a', 0, 0, 0), sighting('b', 45, 0, 13), sighting('c', 50, 0, -7.5), sighting('b2', 80, 0, 6), sighting('c2', 80, 0, -1)];
        const rows = placed(day, names({b: ['0000101'], b2: ['0000101', '0000102'], c: ['0000103'], c2: ['0000103']}));
        expect(rows['c']).toMatchObject({segment: 'a', follows: 'a'});
        expect(rows['c2']).toMatchObject({segment: 'a', follows: 'c'});
    });

    test('two tracks that each begin at a bout and join through a meet: only the first writes its start tie', () => {
        const rows = write([
            bout('x1', 0, 4, -123.36, 48.5), bout('x2', 5, 8, -123.36, 48.56), sighting('a', 10, -123.3, 48.5), sighting('p', 12, -123.3, 48.56),
            sighting('b', 20, -123.25, 48.5), sighting('q', 30, -123.2, 48.53),
        ], {x1: {segment: 'x1'}, x2: {segment: 'x1'}, a: {segment: 'x1', follows: 'x1'}, p: {segment: 'x1', follows: 'x2'},
            b: {segment: 'x1', follows: 'a'}, q: {segment: 'x1', follows: 'p', meets: 'b'}});
        expect(rows['x1']!['tie_start']).toEqual([[-123.36, 48.5], [-123.3, 48.5]]);
        expect(rows['x2']!['tie_start']).toBeUndefined();
        // apart, each track keeps its own
        const apart = write([bout('x2', 5, 8, -123.36, 48.56), sighting('p', 12, -123.3, 48.56), sighting('q', 30, -123.2, 48.53)],
            {x2: {segment: 'x2'}, p: {segment: 'x2', follows: 'x2'}, q: {segment: 'x2', follows: 'p'}});
        expect(apart['x2']!['tie_start']).toEqual([[-123.36, 48.56], [-123.3, 48.56]]);
    });
});
