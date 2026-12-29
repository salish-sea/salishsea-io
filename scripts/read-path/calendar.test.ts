/**
 * The calendar files count by Pacific day and by region, with nothing for a sighting that has
 * no location, not even for "Everywhere"; and what they count is what the browser shows.
 */

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { pugetSoundExtent } from '../../src/extents.ts';
import { withinArea } from '../../src/read-path.ts';
import { REGIONS } from '../../src/regions.ts';
import { writeDays } from './occurrence-days.ts';
import { pacificMonth, writeCalendar, type MonthCounts } from './calendar.ts';

const [minLon, minLat, maxLon, maxLat] = pugetSoundExtent;

const ROWS: {id: string, observed_at: string, location: {lon: number, lat: number} | null, contributor_id?: number}[] = [
    // Noon Pacific on 2025-03-09, on each edge of the Puget Sound box and outside it.
    {id: 'sw-corner', observed_at: '2025-03-09T20:00:00Z', location: {lon: minLon, lat: minLat}},
    {id: 'ne-corner', observed_at: '2025-03-09T20:00:00Z', location: {lon: maxLon, lat: maxLat}},
    {id: 'west-of-it', observed_at: '2025-03-09T20:00:00Z', location: {lon: minLon - 0.001, lat: minLat}},
    {id: 'nowhere', observed_at: '2025-03-09T20:00:00Z', location: null},
    // 23:30 Pacific on 2025-03-31 is April 1 in UTC: still March's file.
    {id: 'last-of-march', observed_at: '2025-04-01T06:30:00Z', location: {lon: minLon, lat: minLat}},
    // Saved here by a contributor: counted with the rest.
    {id: 'native', observed_at: '2025-03-12T20:00:00Z', location: {lon: minLon, lat: minLat}, contributor_id: 7},
];

/** On one day in April, a sighting each side of every line the Salish Sea's outline draws across water. */
const EDGES: [name: string, lon: number, lat: number, inside: boolean][] = [
    ['tatoosh-rocks', -124.7277, 48.3866, true], ['off-cape-flattery', -124.80, 48.40, false],
    ['carmanah-haulout', -124.76033, 48.616, true], ['past-carmanah', -124.80, 48.62, false],
    ['south-of-chatham', -125.42, 50.325, true], ['north-of-chatham', -125.43, 50.336, false],
    ['bute-inlet', -124.87, 50.90, true], ['tofino', -125.905, 49.153, false],
];
for (const [id, lon, lat] of EDGES) ROWS.push({id, observed_at: '2025-04-10T20:00:00Z', location: {lon, lat}});

let dir: string;
afterAll(() => rm(dir, {recursive: true, force: true}));

beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'read-path-calendar-'));
    const snapshot = path.join(dir, 'snapshot.duckdb');
    const conn = await (await DuckDBInstance.create(':memory:')).connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.build');
    await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR, location STRUCT(lat DOUBLE, lon DOUBLE))');
    for (const {id, observed_at, location, contributor_id = null} of ROWS) {
        await conn.run(`INSERT INTO store.build.occurrences VALUES
            ('${id}', '${observed_at}', '${JSON.stringify({id, observed_at, location, contributor_id, vitality: null, identifiers: null, taxon: {scientific_name: 'Megaptera novaeangliae', species_id: 41566}})}',
            ${location ? `{lat: ${location.lat}, lon: ${location.lon}}` : 'NULL'})`);
    }
    // what the day files are written from besides
    await conn.run('CREATE TABLE store.build.occurrence_animals (id VARCHAR, observed_at TIMESTAMPTZ, animals VARCHAR[])');
    await conn.run('CREATE SCHEMA store.snapshot');
    await conn.run('CREATE TABLE store.snapshot.day_clock (day VARCHAR, now TIMESTAMPTZ)');
    await conn.run('DETACH store');
    conn.closeSync();
    // built on 2025-05-01 at 01:00 Pacific: May has begun and has no sightings yet
    await writeCalendar(snapshot, dir, new Date('2025-05-01T08:00:00Z'));
    // The day files' step expects a place on every report, so the one without goes.
    const editing = await DuckDBInstance.create(snapshot);
    const edit = await editing.connect();
    await edit.run('DELETE FROM build.occurrences WHERE location IS NULL');
    edit.closeSync();
    editing.closeSync();
    await writeDays(snapshot, dir, null);
});

async function month(name: string): Promise<MonthCounts> {
    return JSON.parse(await readFile(path.join(dir, 'calendar', `${name}.json`), 'utf8'));
}

describe('writeCalendar', () => {
    test('a box counts its edges and not beyond them', async () => {
        expect((await month('2025-03'))['puget-sound']?.['2025-03-09']).toBe(2);
    });

    test('"Everywhere" counts every located row, and no unlocated one', async () => {
        expect((await month('2025-03'))['everywhere']?.['2025-03-09']).toBe(3);
    });

    test('a late-evening Pacific sighting is in its Pacific month', async () => {
        expect((await month('2025-03'))['puget-sound']?.['2025-03-31']).toBe(1);
    });

    test('every month through the current Pacific one has a file, empty where nothing was seen', async () => {
        expect((await readdir(path.join(dir, 'calendar'))).sort()).toEqual(['2025-03.json', '2025-04.json', '2025-05.json']);
        expect(await month('2025-05')).toEqual({});
    });

    test("each side of the Salish Sea's edge", async () => {
        const counts = await month('2025-04');
        expect(counts['salish-sea']).toEqual({'2025-04-10': EDGES.filter(([, , , inside]) => inside).length});
        expect(counts['everywhere']).toEqual({'2025-04-10': EDGES.length});
    });

    // The two written files, compared as a reader's browser reads them: a day's circle is as big
    // as the number of reports the region holds in the day's own file.
    test('every region counts what its day file has inside it', async () => {
        for (const file of await readdir(path.join(dir, 'days'))) {
            const day = file.slice(0, 10);
            const rows = JSON.parse(await readFile(path.join(dir, 'days', file), 'utf8'));
            const counts = await month(day.slice(0, 7));
            for (const {slug, area} of REGIONS)
                expect(counts[slug]?.[day] ?? 0, `${slug} on ${day}`)
                    .toBe(withinArea(rows, area).length);
        }
    });

    test('regions and days are written in a fixed order', async () => {
        const [region] = Object.keys(await month('2025-03'));
        expect(region).toBe(REGIONS[0]!.slug);
        const days = Object.keys((await month('2025-03'))['everywhere']!);
        expect(days).toEqual(days.toSorted());
    });

    test('the current month is the Pacific one', () => {
        // 23:30 Pacific on April 30 is May 1 in UTC
        expect(pacificMonth(new Date('2025-05-01T06:30:00Z'))).toBe('2025-04');
        expect(pacificMonth(new Date('2025-12-31T23:00:00Z'))).toBe('2025-12');
        expect(pacificMonth(new Date('2026-01-01T08:30:00Z'))).toBe('2026-01');
    });

    test('a contributor\'s sighting is in the month\'s count', async () => {
        expect((await month('2025-03'))['puget-sound']?.['2025-03-12']).toBe(1);
    });
});
