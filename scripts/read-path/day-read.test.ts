/**
 * The write API's read of a day (`daySightings`) and the build's day file must list the same
 * sightings from the store: a page removes a sighting of the file that the read doesn't list
 * (decision 158). This takes sightings from a store through the build's own steps, the
 * snapshot, the derivation and the day files, and compares the two day by day.
 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { DuckDBInstance } from '@duckdb/node-api';
import { Temporal } from 'temporal-polyfill/implementation';
import { expect, test } from 'vitest';

import { daySightings, parseSighting, saveSighting } from '../../api/sightings.ts';
import { openStore } from '../../api/store/store.ts';
import { me, signIn } from '../../api/users.ts';
import { TERMS_VERSION } from '../../src/terms.ts';
import { deriveOccurrences } from './derive-occurrences.ts';
import { mirrorsFromSnapshot } from './derive/mirrors-from-snapshot.ts';
import { writeDays } from './occurrence-days.ts';
import { snapshotStore } from './snapshot.ts';
import { fixtureSnapshot } from './twin-fixture.ts';

/**
 * The moments either side of midnight Pacific: on an ordinary day of each half of the year,
 * and on the days the clocks go forward (2026-03-08) and back (2026-11-01), with the hours
 * skipped and repeated then.
 */
const MOMENTS = [
    '2026-01-15T07:59:59.999Z', '2026-01-15T08:00:00.000Z',
    '2026-07-15T06:59:59.999Z', '2026-07-15T07:00:00.000Z',
    '2026-03-08T07:59:59.999Z', '2026-03-08T08:00:00.000Z', '2026-03-08T10:00:00.000Z',
    '2026-03-09T06:59:59.999Z', '2026-03-09T07:00:00.000Z',
    '2026-11-01T06:59:59.999Z', '2026-11-01T07:00:00.000Z', '2026-11-01T08:30:00.000Z', '2026-11-01T09:30:00.000Z',
    '2026-11-02T07:59:59.999Z', '2026-11-02T08:00:00.000Z',
];

test("each day file holds the store's sightings that the API's read of the day lists, with the same revisions", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'day-read-'));
    try {
        const storeFile = path.join(dir, 'store.db');
        const store = openStore(storeFile);
        const owner = me(store, signIn(store, {sub: 'g1', name: 'Owner', email: null, email_verified: false, picture: null}))!;
        MOMENTS.forEach((observed_at, i) => saveSighting(store, owner, `01977c2a-b313-77a9-8433-${String(i).padStart(12, '0')}`,
            parseSighting({observed_at, location: {lon: -123.1, lat: 48.5}, entity_id: 'SSA:0000900', agree_terms: TERMS_VERSION})));

        const taken = path.join(dir, 'store-snapshot.duckdb');
        await snapshotStore(taken, storeFile);
        // The build's other inputs come from the derivations' fixture; what users write, from this store.
        const snapshot = path.join(dir, 'snapshot.duckdb');
        await fixtureSnapshot(snapshot);
        await promisify(execFile)('node', [path.join(import.meta.dirname, 'reference.ts'), snapshot]);
        const db = await DuckDBInstance.create(':memory:');
        const conn = await db.connect();
        try {
            await conn.run(`ATTACH '${snapshot}' AS store`);
            await conn.run(`ATTACH '${taken}' AS taken (READ_ONLY)`);
            for (const table of ['observations', 'observation_photos', 'contributors'])
                await conn.run(`CREATE OR REPLACE TABLE store.public.${table} AS SELECT * FROM taken.public.${table}`);
        } finally {
            conn.closeSync();
            db.closeSync();
        }
        const mirrors = await mirrorsFromSnapshot(snapshot, dir);
        await deriveOccurrences(snapshot, mirrors);
        // What the day files' join reads beside the documents (decision 134): no animals, and the
        // store snapshot's clock.
        const join = await DuckDBInstance.create(':memory:');
        const joining = await join.connect();
        try {
            await joining.run(`ATTACH '${snapshot}' AS store`);
            await joining.run(`ATTACH '${taken}' AS taken (READ_ONLY)`);
            await joining.run('CREATE TABLE store.build.occurrence_animals (id VARCHAR, observed_at TIMESTAMPTZ, animals VARCHAR[])');
            await joining.run('CREATE OR REPLACE TABLE store.snapshot.day_clock AS SELECT * FROM taken.snapshot.day_clock');
        } finally {
            joining.closeSync();
            join.closeSync();
        }
        await writeDays(snapshot, path.join(dir, 'export'), null);

        const files = new Map<string, [string, number][]>();
        let others = 0;
        for (const name of await readdir(path.join(dir, 'export', 'days'))) {
            const rows = JSON.parse(await readFile(path.join(dir, 'export', 'days', name), 'utf8')) as
                {id: string, contributor_id: number | null, revision?: number}[];
            const native = rows.filter(r => r.contributor_id !== null);
            if (native.length) files.set(name.replace('.json', ''), native.map(r => [r.id, r.revision!]));
            // Reports from other sources carry no revision at all.
            for (const row of rows.filter(r => r.contributor_id === null)) {
                expect(row).not.toHaveProperty('revision');
                others++;
            }
        }
        expect(others).toBeGreaterThan(0);

        const read = new Map<string, [string, number][]>();
        for (let day = Temporal.PlainDate.from('2026-01-01'); day.year === 2026; day = day.add({days: 1})) {
            const found = daySightings(store, day);
            if (found.length) read.set(day.toString(), found.map(f => [f.sighting.id, f.sighting.revision]));
        }
        const sorted = (days: Map<string, [string, number][]>) =>
            Object.fromEntries([...days].sort().map(([day, rows]) => [day, [...rows].sort()]));
        expect(sorted(files)).toEqual(sorted(read));
        expect([...read.values()].flat().length).toBe(MOMENTS.length);
        expect([...read.values()].flat().every(([, revision]) => revision > 0)).toBe(true);
        store.close();
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});
