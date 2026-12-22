/** The log of when each report reached us, from the builds that write it to the delays read from it (decision 145). */

import { DuckDBInstance } from '@duckdb/node-api';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { publicationDelays, sourceOf, summarize } from '../publication-delay.ts';
import { withArrivals } from './arrivals.ts';
import { acartiaDue, acartiaTimes, saveAcartiaTimes } from './record-acartia.ts';
import { BURST, recordArrivals } from './record-arrivals.ts';

type Occurrence = {id: string, at: string, collection?: string};

let dir: string, log: string, snapshot: string, manifest: string;
beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'arrivals-'));
    log = path.join(dir, 'arrivals.sqlite');
    snapshot = path.join(dir, 'snapshot.duckdb');
    manifest = path.join(dir, 'manifest.json');
});
afterEach(() => rmSync(dir, {recursive: true, force: true}));

let build = 0;
/** What a build derives, from a snapshot of its own; `publish` is the manifest it then writes, unless it failed. */
async function derive(occurrences: readonly Occurrence[]): Promise<void> {
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA IF NOT EXISTS store.build');
    await conn.run('CREATE OR REPLACE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
    await conn.run('CREATE SCHEMA IF NOT EXISTS store.snapshot');
    await conn.run(`CREATE OR REPLACE TABLE store.snapshot.meta AS SELECT TIMESTAMPTZ '${takenAt(++build)}' AS taken_at`);
    for (const o of occurrences)
        await conn.run('INSERT INTO store.build.occurrences VALUES ($1, $2::TIMESTAMPTZ, $3)',
            [o.id, o.at, JSON.stringify({collection: o.collection ?? null})]);
    conn.closeSync();
    db.closeSync();
}
const takenAt = (n: number) => new Date(Date.UTC(2026, 11, 20) + n).toISOString();
function publish(at: string): void {
    writeFileSync(manifest, JSON.stringify({snapshot_taken_at: takenAt(build)}));
    utimesSync(manifest, new Date(at), new Date(at));
}
const rows = () => withArrivals(log, db => db.prepare('SELECT * FROM arrivals ORDER BY id').all().map(r => ({...r})));
const whale = (n: number) => `maplify:whale_alert:${n}`;
const existing = Array.from({length: BURST + 1}, (_, i) => ({id: whale(i), at: '2026-12-20T10:00:00Z'}));

/** A log whose first run found a site that already had reports on it. */
async function begin(): Promise<void> {
    await derive(existing);
    publish('2026-12-20T12:00:00.000Z');
    await recordArrivals(log, snapshot, manifest);
}

describe('recordArrivals', () => {
    test('what is on the site at the first run has no time of publication', async () => {
        await begin();
        expect(rows()).toHaveLength(BURST + 1);
        expect(rows().every(r => r['first_published_at'] === null)).toBe(true);
    });

    test('a new report is published when the manifest is rewritten, and keeps that time', async () => {
        await begin();
        const report = {id: whale(9001), at: '2026-12-20T12:50:00Z', collection: 'Orca Network'};
        await derive([...existing, report]);
        publish('2026-12-20T13:01:40.000Z');
        expect(await recordArrivals(log, snapshot, manifest)).toEqual({added: 1, timed: true});
        // its reporter then corrects the time
        await derive([...existing, {...report, at: '2026-12-20T12:40:00Z'}]);
        publish('2026-12-20T13:06:40.000Z');
        expect(await recordArrivals(log, snapshot, manifest)).toEqual({added: 0, timed: true});
        expect(rows()).toContainEqual({
            id: whale(9001), observed_at: '2026-12-20T12:50:00.000Z', collection: 'Orca Network',
            first_published_at: '2026-12-20T13:01:40.000Z',
        });
    });

    test('a build that failed records nothing, and the next that publishes does', async () => {
        await begin();
        await derive([...existing, {id: whale(9001), at: '2026-12-20T12:50:00Z'}]);
        expect(await recordArrivals(log, snapshot, manifest)).toBeNull();
        expect(rows()).toHaveLength(BURST + 1);
        publish('2026-12-20T13:06:40.000Z');
        await recordArrivals(log, snapshot, manifest);
        expect(rows().find(r => r['id'] === whale(9001))?.['first_published_at']).toBe('2026-12-20T13:06:40.000Z');
    });

    test('a failed build after one that went unrecorded is not taken for published', async () => {
        await begin();
        await derive([...existing, {id: whale(9001), at: '2026-12-20T12:50:00Z'}]);
        publish('2026-12-20T13:01:40.000Z');   // published, but the recorder failed
        await derive([...existing, {id: whale(9001), at: '2026-12-20T12:50:00Z'}, {id: whale(9002), at: '2026-12-20T13:03:00Z'}]);
        expect(await recordArrivals(log, snapshot, manifest)).toBeNull();
        publish('2026-12-20T13:11:40.000Z');
        expect(await recordArrivals(log, snapshot, manifest)).toEqual({added: 2, timed: true});
    });
});

describe('Acartia\'s times', () => {
    const row = (id: number, added: string) => ({
        data_source_name: 'Spotter-API', data_source_id: id, ssemmi_date_added: added, data_source_witness: 'x',
    });

    test('a report listed again after an edit keeps its first time, within a read and across reads', () => {
        const first = acartiaTimes([
            row(1, 'Wed Dec 16 2026 19:04:50 GMT+0000 (Coordinated Universal Time)'),
            row(1, 'Wed Dec 16 2026 19:04:24 GMT+0000 (Coordinated Universal Time)'),
        ]);
        expect([...first.times]).toEqual([[whale(1), '2026-12-16T19:04:24.000Z']]);
        saveAcartiaTimes(log, first.times, new Date('2026-12-16T20:00:00Z'));
        saveAcartiaTimes(log, new Map([[whale(1), '2026-12-16T21:00:00.000Z']]), new Date('2026-12-16T21:30:00Z'));
        expect(withArrivals(log, db => db.prepare('SELECT added_at FROM acartia').get())).toEqual(
            expect.objectContaining({added_at: '2026-12-16T19:04:24.000Z'}));
    });

    test('a row that is not Conserve.io\'s, or has no readable time, is skipped and counted', () => {
        const {times, skipped} = acartiaTimes([
            {...row(1, 'Wed Dec 16 2026 19:04:24 GMT+0000'), data_source_name: 'Other'}, row(2, 'soon')]);
        expect({times: times.size, skipped}).toEqual({times: 0, skipped: 2});
    });

    test('the feed is due at first, and then an hour after it was last read', () => {
        expect(acartiaDue(log, new Date('2026-12-16T20:00:00Z'))).toBe(true);
        saveAcartiaTimes(log, new Map(), new Date('2026-12-16T20:00:00Z'));
        expect(acartiaDue(log, new Date('2026-12-16T20:55:00Z'))).toBe(false);
        expect(acartiaDue(log, new Date('2026-12-16T21:00:00Z'))).toBe(true);
    });
});

describe('the publication delay', () => {
    test('is divided at Acartia, and leaves out sightings from before recording began', async () => {
        await begin();
        await derive([...existing,
            {id: whale(9001), at: '2026-12-20T12:50:00Z', collection: 'Orca Network'},
            {id: whale(9002), at: '2026-12-20T12:58:00Z', collection: 'Orca Network'},
            {id: whale(9003), at: '2026-12-01T09:00:00Z', collection: 'Orca Network'}]);
        publish('2026-12-20T13:10:00.000Z');
        await recordArrivals(log, snapshot, manifest);
        saveAcartiaTimes(log, new Map([[whale(9001), '2026-12-20T12:56:00.000Z']]), new Date());
        expect(publicationDelays(log, '2026-11-01T00:00:00.000Z')).toEqual([{
            group: 'maplify:whale_alert (Orca Network)', reports: 2,
            total: {n: 2, median: 12, p90: 20, within: 0.5},
            toAcartia: {n: 1, median: 6, p90: 6, within: 1},
            fromAcartia: {n: 1, median: 14, p90: 14, within: 1},
        }]);
    });

    test('percentiles are the nearest rank', () => {
        expect(summarize([10, 1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({n: 10, median: 5, p90: 9, within: 1});
        expect(summarize([])).toBeNull();
    });

    test('a source is Maplify\'s own, another provider, or us', () => {
        expect([whale(1), 'inaturalist:5', 'orcasound:bout_1:SSA:0000900', '01a27c4b-3446-75aa-a9ad-afcbe241e39b'].map(sourceOf))
            .toEqual(['maplify:whale_alert', 'inaturalist', 'orcasound', 'salishsea']);
    });
});
