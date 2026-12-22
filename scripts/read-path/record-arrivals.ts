/**
 * Record when the site first showed each occurrence (decision 145).
 *
 *   node scripts/read-path/record-arrivals.ts <arrivals.sqlite> <snapshot.duckdb> <manifest.json>
 *
 * fly/build.sh runs it after every build, a save's included, holding the build lock, so the
 * snapshot it reads is the one the manifest speaks for. An open page fetches its day again
 * when the manifest is rewritten, so the manifest's modification time is when a build's new
 * occurrences were published. If the manifest hasn't been rewritten since the last run, the
 * build failed, and there is nothing to record; the next build that publishes stamps what
 * this one derived.
 */

import { statSync } from 'node:fs';

import { inTransaction, progress, setProgress, withArrivals } from './arrivals.ts';
import { sqlString, withSnapshot } from './duckdb-budget.ts';

/**
 * The most new occurrences one build may bring and still have them counted as arriving. More
 * than this is something we did, not reports coming in: the first run, which finds everything
 * already on the site, a backfill, a change of ids (decision 112 changed every Maplify id), or
 * a register that puts old sightings in scope. They are recorded with no time of publication.
 */
export const BURST = 100;

export type Recorded = {added: number, timed: boolean};

/** Null when the manifest hasn't been rewritten since the last run. */
export async function recordArrivals(log: string, snapshot: string, manifest: string): Promise<Recorded | null> {
    const publishedAt = new Date(statSync(manifest).mtimeMs).toISOString();
    const known = withArrivals(log, db => {
        const last = progress(db, 'manifest');
        if (last !== null && last >= publishedAt) return null;
        return new Set((db.prepare('SELECT id FROM arrivals').all() as {id: string}[]).map(r => r.id));
    });
    if (known === null) return null;

    // Two columns of every occurrence, as occurrence-ids.ts reads them within 64 MB, then the
    // documents of the new ones only.
    const {added, collections} = await withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        const all = await conn.runAndReadAll(`
            SELECT id, strftime(observed_at AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.%gZ')
            FROM store.build.occurrences WHERE observed_at IS NOT NULL`);
        const added = (all.getRows() as [string, string][]).filter(([id]) => !known.has(id));
        if (added.length === 0 || added.length > BURST) return {added, collections: new Map<string, string | null>()};
        const docs = await conn.runAndReadAll(`
            SELECT id, json_extract_string(doc, '$.collection')
            FROM store.build.occurrences WHERE id IN (${added.map(([id]) => sqlString(id)).join(', ')})`);
        return {added, collections: new Map(docs.getRows() as [string, string | null][])};
    });

    const timed = added.length <= BURST;
    withArrivals(log, db => inTransaction(db, () => {
        const insert = db.prepare(`
            INSERT INTO arrivals (id, observed_at, collection, first_published_at) VALUES (?, ?, ?, ?)`);
        for (const [id, observedAt] of added)
            insert.run(id, observedAt, collections.get(id) ?? null, timed ? publishedAt : null);
        if (progress(db, 'began') === null) setProgress(db, 'began', publishedAt);
        setProgress(db, 'manifest', publishedAt);
    }));
    return {added: added.length, timed};
}

if (import.meta.main) {
    const [log, snapshot, manifest] = process.argv.slice(2);
    if (!log || !snapshot || !manifest) {
        console.error('usage: record-arrivals.ts <arrivals.sqlite> <snapshot.duckdb> <manifest.json>');
        process.exit(2);
    }
    const recorded = await recordArrivals(log, snapshot, manifest);
    console.log(recorded === null ? 'arrivals: nothing published since the last run'
        : `arrivals: ${recorded.added} new${recorded.timed ? '' : `, more than ${BURST} at once, so recorded with no time`}`);
}
