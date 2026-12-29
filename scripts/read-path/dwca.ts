/**
 * The Darwin Core archive, written by the read-path build (decision 061, salish-xv35.9).
 *
 *   EXPORT_DIR=… node scripts/read-path/dwca.ts <snapshot.duckdb> <maplify.sqlite> <inaturalist.sqlite> <orcasound.sqlite>
 *
 * Writes $EXPORT_DIR/dwca/: the zip GBIF crawls (salishsea-occurrences-v1.zip), its
 * GeoParquet sidecar, and a sha256 checksum beside each, as the nightly workflow published
 * them from Postgres, after the nightly's own checks (the artifact contract and the
 * floors).
 * The archive writer is the nightly's own (scripts/dwca/build.ts's writeArchive); what
 * changes is where `archive.dwc.*` comes from: derive/dwc.sql's ports of Postgres's views,
 * over the snapshot and the build's mirrors, with the same lookups the occurrences use,
 * and each record's place, identifiers and direction as the occurrences step wrote them. The directory is replaced whole, so a reader never sees half an
 * archive.
 *
 * Dated by the snapshot's UTC day (snapshot.day), as Postgres's CURRENT_DATE dated it:
 * the same data on the same day is the same bytes.
 */

import type { DuckDBConnection } from '@duckdb/node-api';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import * as path from 'node:path';

import { writeArchive } from '../dwca/build.ts';
import { floorsFromEnv } from '../dwca/guard.ts';
import { verifyArtifact } from '../dwca/verify-artifact.ts';
import { writeMaplifyEntities } from './derive/maplify-entities.ts';
import { attachSources, mirrorArgs, type Mirrors } from './derive/sources.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { recoverDir, replaceDir } from './replace-dir.ts';
import { attachRegister, registerFile } from './register-file.ts';

/**
 * Run `use` on a connection holding the archive's relations under `archive` (derive/dwc.sql),
 * derived from the snapshot and the mirrors.
 */
export async function withDwc<T>(
    snapshot: string, mirrors: Mirrors, use: (conn: DuckDBConnection) => Promise<T>,
): Promise<T> {
    const sql = async (file: string) => readFile(new URL(`./derive/${file}`, import.meta.url), 'utf8');
    // 256MB: on production's data of 2026-12-01 the step needs between 192 and 196 MB under
    // DuckDB 2.0.1, on Node 24 and Node 26 alike (it failed at 192MB in eight runs and
    // passed at 196MB in one, on a copy of the snapshot of 22:46 UTC). On 2026-11-29 it needed
    // 152 to 160 MB, and 80 to 96 MB under DuckDB 2.0.0, whose plan for dwc.export_coverage's
    // nested correlated subqueries held less at once (salish-nvhg). So the need grows with the
    // data, and a limit with little room above it fails in most builds one day, as 192MB did
    // (salish-y59r). The process peaked at about 390 MB at this limit, below the build's
    // largest task.
    return withSnapshot(snapshot, {memory: '256MB'}, async conn => {
        await conn.run(`INSTALL icu; LOAD icu; SET TimeZone = 'UTC'`);
        await conn.run('USE store');
        await attachRegister(conn, registerFile(snapshot));
        await attachSources(conn, mirrors);
        await conn.run(await sql('shared.sql'));
        await conn.run(await sql('inaturalist-names.sql'));
        await conn.run(await sql('lookups.sql'));
        await conn.run(await sql('maplify-collection.sql'));
        await writeMaplifyEntities(conn);
        // snapshot.day, not snapshot.meta's moment: the archive changes with its data or
        // the date, not with every build.
        const day = (await conn.runAndReadAll('SELECT day FROM snapshot.day')).getRows()[0]![0] as string;
        await conn.run(`SET VARIABLE pub_date = '${day}'`);
        await conn.run(await sql('dwc.sql'));
        return await use(conn);
    });
}

/** The published files, at the paths GBIF and the about page already know. */
const ZIP = 'salishsea-occurrences-v1.zip';
const PARQUET = 'salishsea-occurrences-v1.parquet';

export async function writeDwca(snapshot: string, mirrors: Mirrors, exportDir: string): Promise<number> {
    const outDir = path.join(exportDir, 'dwca');
    await recoverDir(outDir);
    const staging = await mkdtemp(path.join(exportDir, '.dwca-'));
    try {
        const occurrences = await withDwc(snapshot, mirrors, conn => writeArchive(conn, staging));
        // What the nightly checked before publishing, checked before this archive replaces
        // the last one: the artifact's contract (SC#2-4), then the size and row floors (G-02).
        await verifyArtifact({
            occurrencePath: path.join(staging, 'occurrence.txt'),
            emlPath: path.join(staging, 'eml.xml'),
        });
        const floors = floorsFromEnv();
        const size = async (f: string) => (await stat(path.join(staging, f))).size;
        if (await size(ZIP) <= floors.zipBytes || await size(PARQUET) <= floors.parquetBytes
            || BigInt(occurrences) <= floors.rows) {
            throw new Error(`dwca: under its floors (zip ${await size(ZIP)} B, parquet ${await size(PARQUET)} B, `
                + `${occurrences} rows; floors ${floors.zipBytes} B, ${floors.parquetBytes} B, ${floors.rows} rows)`);
        }
        // The files the nightly published, each with a sha256sum-style checksum beside it.
        // One at a time, so the zip and the parquet are never both in memory.
        await replaceDir(outDir, (async function* () {
            for (const f of [ZIP, PARQUET]) {
                const bytes = await readFile(path.join(staging, f));
                yield [f, bytes] as [string, Uint8Array];
                yield [`${f}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  ${f}\n`] as [string, string];
            }
        })());
        return occurrences;
    } finally {
        await rm(staging, {recursive: true, force: true});
    }
}

export async function main(): Promise<void> {
    const [snapshot, ...rest] = process.argv.slice(2);
    const mirrors = mirrorArgs(rest);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || !mirrors || !exportDir) {
        console.error('usage: EXPORT_DIR=… dwca.ts <snapshot.duckdb> <maplify.sqlite> <inaturalist.sqlite> <orcasound.sqlite>');
        process.exit(2);
    }
    console.log(`dwca/: ${await writeDwca(snapshot, mirrors, exportDir)} occurrences`);
}

if (import.meta.main) {
    await main();
}
