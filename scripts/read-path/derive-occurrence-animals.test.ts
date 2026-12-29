import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { DuckDBInstance } from '@duckdb/node-api';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { deriveOccurrenceAnimals } from './derive-occurrence-animals.ts';

let dir: string;
let snapshot: string;

const link = (individual_id: number, occurrence_id: string, more: Record<string, unknown> = {}) => JSON.stringify({
    individual_id, occurrence_id, observed_at: '2026-12-07T21:00:00+00:00', status: 'candidate', is_present: true, via_group: null, ...more,
});

beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'occurrence-animals-'));
    snapshot = path.join(dir, 'snapshot.duckdb');
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    for (const schema of ['build', 'snapshot']) await conn.run(`CREATE SCHEMA store.${schema}`);
    await conn.run('CREATE TABLE store.build.occurrences (id VARCHAR, observed_at TIMESTAMPTZ, doc VARCHAR)');
    for (const id of ['plain', 'two', 'absent', 'rejected', 'unregistered', 'none'])
        await conn.run(`INSERT INTO store.build.occurrences VALUES ('${id}', '2026-12-07T21:00:00Z', '{}')`);
    // 23:30 on 7 December, Pacific time; its link says 00:30 on the 8th, a time the report no longer has
    await conn.run(`INSERT INTO store.build.occurrences VALUES ('edited', '2026-12-08T07:30:00Z', '{}')`);
    await conn.run('CREATE TABLE store.snapshot.individuals (doc VARCHAR)');
    for (const doc of [{id: 10000101, entity_id: 'SSA:0000101'}, {id: 10000102, entity_id: 'SSA:0000102'}, {id: 77, entity_id: null}])
        await conn.run(`INSERT INTO store.snapshot.individuals VALUES ('${JSON.stringify(doc)}')`);
    await conn.run('CREATE TABLE store.build.individual_occurrences (doc VARCHAR)');
    for (const doc of [
        link(10000101, 'plain'),
        // a matriline's report, counted for each living member, and named twice
        link(10000102, 'two', {via_group: 'J16'}), link(10000101, 'two', {via_group: 'J16'}), link(10000101, 'two'),
        // said not to be there, or a claim a curator rejected: no animal (dedupeOccurrenceLinks)
        link(10000101, 'absent', {is_present: false}), link(10000102, 'rejected', {status: 'rejected'}),
        // an animal with no register identifier
        link(77, 'unregistered'),
        // the day key is the occurrence's: the day file holding the report is the occurrence's day
        link(10000101, 'edited', {observed_at: '2026-12-08T08:30:00+00:00'}),
    ]) await conn.run(`INSERT INTO store.build.individual_occurrences VALUES ('${doc}')`);
    conn.closeSync();
    db.closeSync();
});
afterAll(async () => { await rm(dir, {recursive: true, force: true}); });

test("each report naming registered animals gets their register identifiers, sorted, and the occurrence's time", async () => {
    expect(await deriveOccurrenceAnimals(snapshot)).toBe(3);
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS s (READ_ONLY)`);
    const rows = (await conn.runAndReadAll(`SELECT id, epoch_ms(observed_at) AS at, array_to_string(animals, ' ') AS animals FROM s.build.occurrence_animals ORDER BY id`)).getRowObjectsJson();
    conn.closeSync();
    db.closeSync();
    expect(rows).toEqual([
        {id: 'edited', at: String(Date.parse('2026-12-08T07:30:00Z')), animals: '0000101'},
        {id: 'plain', at: String(Date.parse('2026-12-07T21:00:00Z')), animals: '0000101'},
        {id: 'two', at: String(Date.parse('2026-12-07T21:00:00Z')), animals: '0000101 0000102'},
    ]);
});
