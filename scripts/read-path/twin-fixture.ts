/**
 * The derivations' test fixture (salish-9uu.11): a snapshot of what the read-path build
 * derives from, with the rows each derivation should give beside it (fixtures/twins/snapshot/,
 * DuckDB's EXPORT DATABASE as CSV, each table sorted). What the rows are and how they were
 * made: fixtures/twins/README.md.
 */

import { DuckDBInstance } from '@duckdb/node-api';
import { mkdir, readFile } from 'node:fs/promises';
import * as path from 'node:path';

import { registerFile } from './register-file.ts';
import { sqlString } from './duckdb-budget.ts';

export const TWIN_FIXTURE = path.join(import.meta.dirname, 'fixtures', 'twins', 'snapshot');

/** Write the fixture's snapshot, the inputs and the expected rows alike, to `out`. */
export async function fixtureSnapshot(out: string): Promise<void> {
    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    try {
        await conn.run(`ATTACH ${sqlString(out)} AS store`);
        await conn.run('USE store');
        await conn.run(await readFile(path.join(TWIN_FIXTURE, 'schema.sql'), 'utf8'));
        // load.sql names each table's file under {dir}, which EXPORT DATABASE wrote absolute.
        const load = await readFile(path.join(TWIN_FIXTURE, 'load.sql'), 'utf8');
        await conn.run(load.replaceAll('{dir}', TWIN_FIXTURE.replaceAll("'", "''")));
        // The export predates the sighting's revision (decision 158). Null, as here, is what the
        // snapshot holds of a store without it, and leaves the documents as expected.
        await conn.run('ALTER TABLE public.observations ADD COLUMN revision BIGINT');
        // The fixture was exported when the register was a schema of the snapshot; the build
        // keeps it in a file of its own beside the mirrors now (register-file.ts), so the
        // fixture is laid out the same way.
        const register = registerFile(out);
        await mkdir(path.dirname(register), {recursive: true});
        await conn.run(`ATTACH ${sqlString(register)} AS register_file`);
        const tables = await conn.runAndReadAll(`SELECT table_name FROM information_schema.tables
            WHERE table_catalog = 'store' AND table_schema = 'register' ORDER BY table_name`);
        for (const [table] of tables.getRows() as [string][])
            await conn.run(`CREATE OR REPLACE TABLE register_file.${table} AS SELECT * FROM store.register.${table}`);
        await conn.run('DETACH register_file');
        await conn.run('DROP SCHEMA store.register CASCADE');
    } finally {
        conn.closeSync();
        db.closeSync();
    }
}
