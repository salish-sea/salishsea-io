/**
 * The join is given what the build knows of each day beyond its reports (decision 134): each
 * report's registered animals and the build's clock. Today's rule reads neither, so the day
 * files are the same with or without them, and only a rule that records what it receives can
 * show they arrive. This one wraps `dayTracks` and records each call, through both of
 * `writeDays`'s paths: the whole directory, and the named days rewritten in place.
 */

import { describe, test, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import type { DayContext } from '../../src/day-tracks.ts';
import { writeDays } from './occurrence-days.ts';

const calls = vi.hoisted(() => [] as {ids: string[], context: DayContext | undefined}[]);

vi.mock('../../src/day-tracks.ts', async importOriginal => {
    const original = await importOriginal<typeof import('../../src/day-tracks.ts')>();
    return {
        ...original,
        dayTracks: (...args: Parameters<typeof original.dayTracks>) => {
            const [docs, , context] = args;
            calls.push({ids: docs.map(d => String(d.id)), context});
            return original.dayTracks(...args);
        },
    };
});

function doc(id: string, observed_at: string) {
    return {
        id, observed_at, location: {lon: -123.1, lat: 48.5}, vitality: null, identifiers: null,
        taxon: {scientific_name: 'Orcinus orca', species_id: 1},
    };
}

let dir: string;
let snapshot: string;

beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'read-path-day-context-'));
    snapshot = path.join(dir, 'snapshot.duckdb');
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.build');
    await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
    for (const [id, at] of [['named', '2026-12-12T20:00:00Z'], ['unnamed', '2026-12-12T21:00:00Z'], ['today', '2026-12-13T20:00:00Z']] as const) {
        await conn.run(`INSERT INTO store.build.occurrences VALUES ('${id}', '${at}', '${JSON.stringify(doc(id, at))}')`);
    }
    await conn.run('CREATE TABLE store.build.occurrence_animals (id VARCHAR, observed_at TIMESTAMPTZ, animals VARCHAR[])');
    await conn.run(`INSERT INTO store.build.occurrence_animals VALUES ('named', '2026-12-12T20:00:00Z', ['0000101', '0000102'])`);
    await conn.run('CREATE SCHEMA store.snapshot');
    await conn.run('CREATE TABLE store.snapshot.day_clock (day VARCHAR, now TIMESTAMPTZ)');
    await conn.run(`INSERT INTO store.snapshot.day_clock VALUES ('2026-12-13', '2026-12-13T22:00:00Z')`);
    await conn.run('DETACH store');
    conn.closeSync();
});

afterAll(async () => {
    await rm(dir, {recursive: true, force: true});
});

beforeEach(() => {
    calls.length = 0;
});

const YESTERDAY = {ids: ['unnamed', 'named'], context: {animals: new Map([['named', ['0000101', '0000102']]])}};
const TODAY = {ids: ['today'], context: {animals: new Map(), now: Date.parse('2026-12-13T22:00:00Z')}};

describe("the join is given each day's animals and clock", () => {
    test('when the build rewrites the whole directory', async () => {
        const out = path.join(dir, 'all');
        expect((await writeDays(snapshot, out, null)).mode).toBe('all');
        expect(calls).toEqual([YESTERDAY, TODAY]);
    });

    test('when it rewrites the named days in place', async () => {
        const out = path.join(dir, 'some');
        await writeDays(snapshot, out, null);
        calls.length = 0;
        expect((await writeDays(snapshot, out, ['2026-12-13'])).mode).toBe('some');
        expect(calls).toEqual([TODAY]);
    });
});
