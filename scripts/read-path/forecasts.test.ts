/**
 * The forecasts file (decision 149), from a small made-up export on open water: which reports a
 * forecast is made from, which hydrophones get one, that the file changes only when the
 * forecasts do, and that every line the "Now" list makes finds its forecast.
 */
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import {
    forecastCells, forecastGridOf, makeForecast, measuredTableFor, publishedCells, toWater, PUBLISHED, PUBLISHED_SETTINGS,
} from '../../src/forecast-model.ts';
import type { Head } from '../../src/forecast-head.ts';
import { forecastsFor, parseForecasts, writeMoment, type ForecastFile } from '../../src/forecast.ts';
import { nowLines } from '../../src/now-list.ts';
import { WaterGrid } from '../../src/sea-distance.ts';
import type { AnimalName } from '../../src/catalog.ts';
import type { Occurrence, StretchDay } from '../../src/types.ts';
import { encodePng } from './water-mask.ts';
import { forecastsOfGroups, groupsAt, writeForecastsFile, type CurrentDay } from './forecasts.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901', ORCA = 'Orcinus orca', HUMPBACK = 'Megaptera novaeangliae';
const NAMES = new Map([[KW, ORCA], [HW, HUMPBACK]]);
const DAY = '2026-12-20';
const T0 = Date.parse(`${DAY}T20:00:00Z`);
const at = (minutes: number) => T0 + minutes * 60_000;
/** The build's clock for the made-up day: after every report, within 90 minutes of each. */
const NOW = at(60);

/** 200 by 200 cells of water, about 30 km by 44 km. */
const SIZE = 200;
const SPEC = {bbox: [-123, 48, -122.6, 48.4] as [number, number, number, number], width: SIZE, height: SIZE, cell: [0.002, 0.002] as [number, number]};
// All water but the north-east corner, land about 6 km by 9 km.
const BITS = new Uint8Array(SIZE / 8 * SIZE).fill(0xff);
for (let row = 0; row < 40; row++) BITS.fill(0, row * SIZE / 8 + 160 / 8, (row + 1) * SIZE / 8);
const grid = new WaterGrid(BITS, SPEC);

/** A report as a day file holds it, `north` hundredths of a degree up from the group's first. */
function report(id: string, minutes: number, segment: string, [lon, lat]: [number, number], more: Record<string, unknown> = {}) {
    return {
        id, observed_at: new Date(at(minutes)).toISOString(), observed_until: null, location: {lon, lat}, segment,
        taxon: {scientific_name: ORCA, species_id: 1}, vitality: null, accuracy: 500, identifiers: [], place: null,
        body: null, confirmation: 'confirmed', ...more,
    };
}

const follows = (id: string) => ({follows: id});

const REPORTS = [
    // A track of three reports.
    report('a1', 0, 'a1', [-122.95, 48.05]), report('a2', 10, 'a1', [-122.95, 48.06], follows('a1')), report('a3', 20, 'a1', [-122.95, 48.07], follows('a2')),
    // A track that forks at f2.
    report('f1', 0, 'f1', [-122.85, 48.05]), report('f2', 10, 'f1', [-122.85, 48.06], follows('f1')),
    report('f3', 20, 'f1', [-122.83, 48.07], follows('f2')), report('f4', 30, 'f1', [-122.87, 48.07], follows('f2')),
    // Two branches from m1, met at m4: m2's branch ends there, though nothing follows m2.
    report('m1', 0, 'm1', [-122.75, 48.05]), report('m2', 10, 'm1', [-122.73, 48.06], follows('m1')),
    report('m3', 15, 'm1', [-122.77, 48.06], follows('m1')), report('m4', 40, 'm1', [-122.75, 48.08], {follows: 'm3', meets: 'm2'}),
    // A report that only repeats what a hydrophone heard is not a position, at the end or between.
    report('r1', 0, 'r1', [-122.65, 48.05]), report('r2', 30, 'r1', [-122.64, 48.1], {...follows('r1'), relays: 'somewhere'}),
    report('s1', 0, 's1', [-122.65, 48.2]), report('s2', 10, 's1', [-122.64, 48.25], {...follows('s1'), relays: 'somewhere'}),
    report('s3', 20, 's1', [-122.65, 48.22], follows('s2')),
    // Not a kind of animal the list is for, and a dead whale.
    report('seal', 20, 'seal', [-122.8, 48.3], {taxon: {scientific_name: 'Phoca vitulina', species_id: 2}}),
    report('dead', 20, 'dead', [-122.9, 48.3], {vitality: 'dead'}),
    // A whale with no measured speed.
    report('fin', 20, 'fin', [-122.7, 48.3], {taxon: {scientific_name: 'Balaenoptera physalus', species_id: 3}}),
];

const iso = (minutes: number) => new Date(at(minutes)).toISOString();
const stretch = (species: string, from: number, to: number) => ({
    hydrophone: 'feed_a', species, started_at: iso(from), ended_at: iso(to), detections: 2, confirmed: 0,
    taxa: {}, whale_only: {detections: 0, confirmed: 0},
});
/** One hydrophone that heard killer whales at 5 and 25 minutes, and a humpback at 12. */
const STRETCHES: StretchDay = {
    hydrophones: [{
        id: 'feed_a', slug: 'a', name: 'A', location: {lon: -122.9, lat: 48.2}, hearing_range_m: 5000, overlaps: [],
        detections: [[at(5) / 1000, KW, 0, 0], [at(12) / 1000, HW, 0, 1], [at(25) / 1000, KW, 0, 0]],
    }],
    stretches: [stretch(KW, 5, 25), stretch(HW, 12, 12)],
    species: {[KW]: KW, [HW]: HW},
};

const forecastsAt = (days: CurrentDay[], nowMs: number) => forecastsOfGroups(grid, groupsAt(days, nowMs), NAMES);
const forecasts = forecastsAt([{reports: REPORTS, stretches: STRETCHES}], NOW);
/** The keys a moment keeps, without making the forecasts. */
const keysAt = (reports: CurrentDay['reports'], nowMs: number, stretches = STRETCHES) =>
    groupsAt([{reports, stretches}], nowMs).map(g => g.heard?.key ?? `report:${g.earlier.at(-1)!.id}`).sort();
const NO_STRETCHES: StretchDay = {hydrophones: [], stretches: [], species: {}};
const forecast = (key: string) => forecasts.find(f => f.key === key)!;
const asOccurrence = (r: (typeof REPORTS)[number]) => ({...r, observed_at_ms: Date.parse(r.observed_at)}) as unknown as Occurrence;
/** The forecast made directly from these reports, at this speed. */
const made = (ids: string[], speedKmph = 6.8) => {
    const earlier = ids.map(id => asOccurrence(REPORTS.find(r => r.id === id)!));
    const {lon, lat} = earlier[earlier.length - 1]!.location;
    return makeForecast(grid, {earlier, species: earlier[0]!.taxon.scientific_name!, speedKmph, lastPoint: toWater(grid, [lon!, lat!])!});
};

describe('the forecasts', () => {
    test('one for each head of a track and each hydrophone and species, in order of key', () => {
        expect(forecasts.map(f => f.key)).toEqual([
            `hydrophone:feed_a:${KW}`, `hydrophone:feed_a:${HW}`,
            'report:a3', 'report:f3', 'report:f4', 'report:fin', 'report:m4', 'report:r1', 'report:s3',
        ]);
    });

    test("each branch of a forked track is made from its own reports, and names the track", () => {
        expect(forecast('report:f3')).toEqual(made(['f1', 'f2', 'f3']));
        expect(forecast('report:f4')).toEqual(made(['f1', 'f2', 'f4']));
        expect([forecast('report:f3').segment, forecast('report:f4').segment]).toEqual(['f1', 'f1']);
    });

    test('a branch that another met is no head', () => {
        expect(forecast('report:m4')).toEqual(made(['m1', 'm3', 'm4']));
        expect(forecasts.filter(f => f.segment === 'm1')).toHaveLength(1);
    });

    test('a relayed report is left out, at the end of a branch or inside it', () => {
        expect(forecast('report:r1')).toEqual(made(['r1']));
        expect(forecast('report:r1').at).toBe(at(0) / 1000);
        expect(forecast('report:s3')).toEqual(made(['s1', 's3']));
    });

    test('one or two reports are forecast by the measured distances, three by the filter, relayed reports not counted', () => {
        const spread = (key: string) => publishedCells(grid, headOf(key), 0).cells;
        const headOf = (key: string): Head => {
            const ids = {'report:a3': ['a1', 'a2', 'a3'], 'report:s3': ['s1', 's3'], 'report:r1': ['r1']}[key]!;
            const earlier = ids.map(id => asOccurrence(REPORTS.find(r => r.id === id)!));
            const {lon, lat} = earlier[earlier.length - 1]!.location;
            return {earlier, species: ORCA, speedKmph: 6.8, lastPoint: [lon!, lat!]};
        };
        // s1, s2 and s3 are three reports, one of them relayed: two are counted.
        expect(measuredTableFor(headOf('report:s3'))).toBe(PUBLISHED.distances.two);
        expect(forecast('report:s3')).toEqual(made(['s1', 's3']));
        expect(measuredTableFor(headOf('report:r1'))).toBe(PUBLISHED.distances.one);
        expect(measuredTableFor(headOf('report:a3'))).toBeUndefined();
        for (const key of ['report:a3', 'report:s3', 'report:r1']) expect(spread(key).length).toBeGreaterThan(0);
    });

    test('a group’s species is its first report’s, which the scoring reads the measured distances by', () => {
        const humpback = {taxon: {scientific_name: HUMPBACK, species_id: 1}};
        const rows = [report('v1', 0, 'v1', [-122.95, 48.2]), report('v2', 10, 'v1', [-122.95, 48.21], {...follows('v1'), ...humpback})];
        const [made] = forecastsAt([{reports: rows, stretches: NO_STRETCHES}], NOW);
        const earlier = rows.map(asOccurrence);
        const directly = (species: string) => makeForecast(grid, {earlier, species, speedKmph: 6.8, lastPoint: toWater(grid, [-122.95, 48.21])!});
        expect(made).toEqual(directly(ORCA));
        expect(made).not.toEqual(directly(HUMPBACK));
    });

    test("a hydrophone's forecast and a one-report bout's are the filter's, byte for byte, as before the measured distances", () => {
        const bout = {
            id: 'bout', observed_at_ms: at(12), observed_until: null, location: {lon: -122.9, lat: 48.2}, accuracy: 5000, area_m: 5000,
        } as unknown as Occurrence;
        const head: Head = {earlier: [bout], species: HUMPBACK, speedKmph: 5, lastPoint: [-122.9, 48.2]};
        const filtered = [0, 10, 20, 30, 45, 60, 75, 90].map(minutes => writeMoment(forecastCells(grid, head, at(12 + minutes), PUBLISHED_SETTINGS).cells));
        expect(measuredTableFor(head)).toBeUndefined();
        for (const made of [forecast(`hydrophone:feed_a:${HW}`), makeForecast(grid, head)])
            expect(JSON.stringify(made.moments)).toBe(JSON.stringify(filtered));
    });

    test('a group of two reports that ends in an area is forecast by the filter', () => {
        const sighting = asOccurrence(REPORTS.find(r => r.id === 'a1')!);
        const bout = {...asOccurrence(REPORTS.find(r => r.id === 'a2')!), area_m: 6000};
        expect(measuredTableFor({earlier: [sighting, bout]})).toBeUndefined();
        expect(measuredTableFor({earlier: [bout, sighting]})).toBe(PUBLISHED.distances.two);
    });

    test('a whale with no measured speed is forecast at the fastest', () => {
        expect(forecast('report:fin')).toEqual(made(['fin'], 6.8));
    });

    test("a hydrophone's forecast is from its last detection of the species, centred on it, with no track", () => {
        const heard = forecast(`hydrophone:feed_a:${KW}`);
        expect(heard.at).toBe(at(25) / 1000);
        expect(heard.segment).toBeUndefined();
        expect(forecast(`hydrophone:feed_a:${HW}`).at).toBe(at(12) / 1000);
    });

    test("a hydrophone's is made at its species' speed, within its hearing range", () => {
        const bout = {
            id: 'bout', observed_at_ms: at(12), observed_until: null, location: {lon: -122.9, lat: 48.2}, accuracy: 5000, area_m: 5000,
        } as unknown as Occurrence;
        const {segment: _, ...expected} = makeForecast(grid, {earlier: [bout], species: HUMPBACK, speedKmph: 5, lastPoint: toWater(grid, [-122.9, 48.2])!});
        expect(forecast(`hydrophone:feed_a:${HW}`)).toEqual({...expected, key: `hydrophone:feed_a:${HW}`});
    });

    test('takes the latest detection across the days', () => {
        const earlier = {...STRETCHES, hydrophones: [{...STRETCHES.hydrophones[0]!, detections: [[at(-600) / 1000, KW, 0, 0] as [number, string, 0, number]]}]};
        const both = forecastsAt([{reports: [], stretches: earlier}, {reports: [], stretches: STRETCHES}], NOW);
        expect(both.find(f => f.key === `hydrophone:feed_a:${KW}`)!.at).toBe(at(25) / 1000);
    });

    test('does not depend on the order the day lists its reports in', () => {
        expect(forecastsAt([{reports: REPORTS.toReversed(), stretches: STRETCHES}], NOW)).toEqual(forecasts);
    });
});

describe('a group there is nothing to forecast from', () => {
    test('starting off the mask, however near its edge, or far from water, is left out and the others are not', () => {
        const off = [
            // About 400 m west of the mask's box, and 3 km from water inside it.
            report('outside', 20, 'outside', [-123.005, 48.2]), report('inland', 20, 'inland', [-122.64, 48.36]),
        ];
        expect(keysAt([...REPORTS, ...off], NOW)).toEqual(expect.arrayContaining(['report:outside', 'report:inland']));
        expect(forecastsAt([{reports: [...REPORTS, ...off], stretches: STRETCHES}], NOW)).toEqual(forecasts);
    });

    test('a report with no location is not a position, and its track is forecast from the one before', () => {
        const reports = [report('n1', 0, 'n1', [-122.95, 48.05]), {...report('n2', 10, 'n1', [-122.95, 48.05], follows('n1')), location: {lon: null, lat: null}}];
        expect(forecastsAt([{reports: reports as CurrentDay['reports'], stretches: NO_STRETCHES}], NOW).map(f => f.key)).toEqual(['report:n1']);
    });
});

describe('a branch met at a relayed report', () => {
    test('is no head: the link is walked back past the report that is not a position', () => {
        const reports = [
            report('x1', 0, 'x1', [-122.75, 48.05]), report('x2', 10, 'x1', [-122.73, 48.06], follows('x1')),
            report('x3', 15, 'x1', [-122.77, 48.06], follows('x1')),
            report('relayed', 20, 'x1', [-122.73, 48.07], {...follows('x2'), relays: 'somewhere'}),
            report('x4', 40, 'x1', [-122.75, 48.08], {follows: 'x3', meets: 'relayed'}),
        ];
        expect(keysAt(reports, NOW, NO_STRETCHES)).toEqual(['report:x4']);
    });
});

describe("the build's moment", () => {
    // From 2026-11-04: two bouts that nothing linked yet, the second to become part of the first's
    // track through a sighting that follows the first.
    test("keeps the day's links, which a report yet to come may hold", () => {
        const bout = {accuracy: 6000, area_m: 6000};
        const reports = [
            report('first', 0, 'first', [-122.76, 48.14], bout), report('second', 37, 'first', [-122.6, 48.03], bout),
            report('sighting', 39, 'first', [-122.64, 48.06], follows('first')),
        ];
        expect(keysAt(reports, at(38), NO_STRETCHES)).toEqual(['report:first', 'report:second']);
    });

    test("writes a bout still going at the clock as ending when the day file says it does", () => {
        const going = report('going', 0, 'going', [-122.95, 48.05], {accuracy: 6000, area_m: 6000, observed_until: new Date(at(14)).toISOString()});
        const [made] = forecastsAt([{reports: [going], stretches: NO_STRETCHES}], at(10));
        expect(made!.at).toBe(at(14) / 1000);
    });

    test('ignores a report or detection dated after it, and forecasts its track from the one before', () => {
        // At 18 minutes a3 (20), f3 (20), f4 (30), s3 (20) and the killer whales' second detection (25) are yet to come.
        expect(keysAt(REPORTS, at(18))).toEqual([
            `hydrophone:feed_a:${KW}`, `hydrophone:feed_a:${HW}`, 'report:a2', 'report:f2', 'report:m2', 'report:m3', 'report:r1', 'report:s1',
        ]);
        const heard = groupsAt([{reports: [], stretches: STRETCHES}], at(18)).find(g => g.heard?.species === KW)!;
        expect(heard.earlier[0]!.observed_at_ms).toBe(at(5));
    });

    test('leaves out a group last reported more than 90 minutes before it', () => {
        const reports = [report('old', -91, 'old', [-122.95, 48.05]), report('new', -89, 'new', [-122.85, 48.05])];
        expect(keysAt(reports, at(0), NO_STRETCHES)).toEqual(['report:new']);
        expect(keysAt(reports, at(-1), NO_STRETCHES)).toEqual(['report:new', 'report:old']);
        const heard = {...STRETCHES, hydrophones: [{...STRETCHES.hydrophones[0]!, detections:
            [[at(-91) / 1000, KW, 0, 0], [at(-89) / 1000, HW, 0, 1]] as [number, string, 0, number][]}]};
        expect(keysAt([], at(0), heard)).toEqual([`hydrophone:feed_a:${HW}`]);
    });
});

describe('every line the "Now" list makes finds its forecast', () => {
    const names = new Map<string, AnimalName>([...NAMES].map(([entity_id, inaturalist_scientific_name]) =>
        [entity_id, {entity_id, inaturalist_scientific_name, common_name: inaturalist_scientific_name} as AnimalName]));

    test.each([3, 8, 12, 16, 22, 27, 35, 45, 60])('%i minutes into the day', minutes => {
        const now = at(minutes);
        // The day as a build at that moment would have written it.
        const reports = REPORTS.filter(r => Date.parse(r.observed_at) <= now);
        const stretches = {...STRETCHES, hydrophones: STRETCHES.hydrophones.map(h => ({...h, detections: h.detections.filter(([s]) => s * 1000 <= now)}))};
        const file = {forecasts: forecastsAt([{reports, stretches}], now)} as ForecastFile;
        const lines = nowLines(reports.map(asOccurrence), stretches, names, now);
        expect(lines.length).toBeGreaterThan(0);
        for (const {key} of lines)
            expect(forecastsFor(file, key.replace(/^group:/, '')), key).not.toEqual([]);
    });
});

describe('the file', () => {
    let dir: string, snapshot: string, exportDir: string, mask: {png: string, json: string};

    /** Moves the build's clock, as the next snapshot would: today's row, and tomorrow's with no files. */
    async function clock(nowMs: number) {
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        await conn.run(`ATTACH '${snapshot}' AS store`);
        await conn.run(`CREATE OR REPLACE TABLE store.snapshot.day_clock AS SELECT day, TIMESTAMPTZ '${new Date(nowMs).toISOString()}' AS now
            FROM (VALUES ('${DAY}'), ('2026-12-21')) AS d(day)`);
        conn.closeSync();
        db.closeSync();
    }

    beforeAll(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'read-path-forecasts-'));
        snapshot = path.join(dir, 'snapshot.duckdb');
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        await conn.run(`ATTACH '${snapshot}' AS store`);
        await conn.run('CREATE SCHEMA store.snapshot');
        await conn.run('CREATE TABLE store.snapshot.animal_names (doc VARCHAR)');
        for (const [entity_id, inaturalist_scientific_name] of NAMES)
            await conn.run(`INSERT INTO store.snapshot.animal_names VALUES ('${JSON.stringify({entity_id, inaturalist_scientific_name})}')`);
        conn.closeSync();
        db.closeSync();
        mask = {png: path.join(dir, 'mask.png'), json: path.join(dir, 'mask.json')};
        await writeFile(mask.png, encodePng({width: SIZE, height: SIZE, bitDepth: 1, data: BITS}));
        await writeFile(mask.json, JSON.stringify({...SPEC, water: 1}));
        await clock(NOW);
        exportDir = path.join(dir, 'export');
        for (const [kind, body] of [['days', REPORTS], ['stretches', STRETCHES]] as const) {
            await mkdir(path.join(exportDir, kind), {recursive: true});
            await writeFile(path.join(exportDir, kind, `${DAY}.json`), JSON.stringify(body));
        }
    });

    afterAll(async () => { await rm(dir, {recursive: true, force: true}); });

    test('holds the forecasts, reads back, and is left alone while the groups are the same', async () => {
        const file = path.join(exportDir, 'forecasts.json');
        await clock(NOW);
        expect(await writeForecastsFile(snapshot, exportDir, mask))
            .toEqual({forecasts: forecasts.length, hydrophones: 2, days: [DAY, '2026-12-21'], written: true});
        const text = await readFile(file, 'utf8');
        expect(parseForecasts(JSON.parse(text))!.forecasts).toEqual(forecasts);
        const then = new Date(2020, 0, 1);
        await utimes(file, then, then);
        // The same moment, and a later one at which every group is still recent enough.
        for (const nowMs of [NOW, at(80)]) {
            await clock(nowMs);
            expect((await writeForecastsFile(snapshot, exportDir, mask)).written).toBe(false);
        }
        expect((await stat(file)).mtime).toEqual(then);
        expect(await readFile(file, 'utf8')).toBe(text);
    });

    test('says on every run when it finished, whether or not the file changed, and not when it fails', async () => {
        const marker = async () => JSON.parse(await readFile(path.join(exportDir, 'forecasts-built.json'), 'utf8'));
        await clock(NOW);
        await writeForecastsFile(snapshot, exportDir, mask, new Date('2026-12-22T01:00:00Z'));
        expect(await marker()).toEqual({built_at: '2026-12-22T01:00:00.000Z'});
        expect((await writeForecastsFile(snapshot, exportDir, mask, new Date('2026-12-22T01:05:00Z'))).written).toBe(false);
        expect(await marker()).toEqual({built_at: '2026-12-22T01:05:00.000Z'});
        const noMask = {...mask, png: path.join(dir, 'no-such.png')};
        await expect(writeForecastsFile(snapshot, exportDir, noMask, new Date('2026-12-22T01:10:00Z'))).rejects.toThrow();
        expect(await marker()).toEqual({built_at: '2026-12-22T01:05:00.000Z'});
    });

    test("with nothing recent enough, is an empty list on the mask's grid, and the mask's picture is not read", async () => {
        const empty = path.join(dir, 'empty');
        await mkdir(empty);
        await clock(at(600));
        const c = await writeForecastsFile(snapshot, empty, {...mask, png: path.join(dir, 'no-such.png')});
        expect(c.forecasts).toBe(0);
        const file = parseForecasts(JSON.parse(await readFile(path.join(empty, 'forecasts.json'), 'utf8')))!;
        expect(file.forecasts).toEqual([]);
        expect(file.grid).toEqual(forecastGridOf(grid));
        expect(JSON.parse(await readFile(path.join(empty, 'forecasts-built.json'), 'utf8')).built_at).toBeTruthy();
    });
});
