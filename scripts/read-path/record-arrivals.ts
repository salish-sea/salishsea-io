/**
 * Record when the site first showed each occurrence (decision 145).
 *
 *   node scripts/read-path/record-arrivals.ts <arrivals.sqlite> <snapshot.duckdb> <manifest.json>
 *
 * fly/build.sh runs it after every build, a save's included, holding the build lock, so the
 * snapshot it reads is the one the manifest speaks for. An open page fetches its day again
 * when the manifest is rewritten, so the manifest's modification time is when a build's new
 * occurrences were published. A build that failed leaves the last one's manifest, and may
 * leave a snapshot newer than it, whose occurrences the site doesn't show yet. So nothing is
 * recorded unless the snapshot is the one the manifest names; the next build that publishes
 * stamps what this one derived.
 */

import { readFileSync, statSync } from 'node:fs';

import { inTransaction, progress, setProgress, sourceOf, withArrivals } from './arrivals.ts';
import { sqlString, withSnapshot } from './duckdb-budget.ts';
import type { Manifest } from './manifest.ts';

/**
 * The most older sightings one build may bring from a source and still have them counted as
 * arriving; older means made before the last build that published. More than this is something
 * we did, not reports coming in: a backfill, a change of ids (decision 112 changed every
 * Maplify id), or a register that puts old sightings in scope. They are recorded with no time
 * of publication, as is everything the first run finds already on the site. A sighting made since
 * the last build that published can only be a new report, so it is timed however many there
 * are: after an outage, those are the longest delays.
 */
export const BURST = 100;

export type Recorded = {added: number, timed: number};

/** Null when there is nothing published that isn't recorded, or the last build failed. */
export async function recordArrivals(log: string, snapshot: string, manifest: string): Promise<Recorded | null> {
    const publishedAt = new Date(statSync(manifest).mtimeMs).toISOString();
    const {last, known} = withArrivals(log, db => ({
        last: progress(db, 'manifest'),
        known: new Set((db.prepare('SELECT id FROM arrivals').all() as {id: string}[]).map(r => r.id)),
    }));
    if (last !== null && last >= publishedAt) return null;

    const {snapshot_taken_at: published} = JSON.parse(readFileSync(manifest, 'utf8')) as Manifest;
    const found = await withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        const meta = await conn.runAndReadAll(`
            SELECT strftime(taken_at AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.%gZ') FROM store.snapshot.meta`);
        if (meta.getRows()[0]?.[0] !== published) return null;
        // Two columns of every occurrence, as occurrence-ids.ts reads them within 64 MB, then the
        // documents of the new ones only: reading all 80,000 of a test's took most of a second.
        const all = await conn.runAndReadAll(`
            SELECT id, strftime(observed_at AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.%gZ')
            FROM store.build.occurrences WHERE observed_at IS NOT NULL`);
        const added = (all.getRows() as [string, string][]).filter(([id]) => !known.has(id));
        if (added.length === 0) return {added, collections: new Map<string, string | null>()};
        const docs = await conn.runAndReadAll(`
            SELECT id, json_extract_string(doc, '$.collection') FROM store.build.occurrences
            ${added.length > 1000 ? '' : `WHERE id IN (${added.map(([id]) => sqlString(id)).join(', ')})`}`);
        return {added, collections: new Map(docs.getRows() as [string, string | null][])};
    });
    if (found === null) return null;
    const {added, collections} = found;

    const isNew = (observedAt: string) => last !== null && observedAt > last;
    const older = new Map<string, number>();
    for (const [id, observedAt] of added)
        if (!isNew(observedAt)) older.set(sourceOf(id), (older.get(sourceOf(id)) ?? 0) + 1);

    let timed = 0;
    withArrivals(log, db => inTransaction(db, () => {
        const insert = db.prepare(`
            INSERT OR IGNORE INTO arrivals (id, observed_at, collection, first_published_at) VALUES (?, ?, ?, ?)`);
        for (const [id, observedAt] of added) {
            const arrived = last !== null && (isNew(observedAt) || older.get(sourceOf(id))! <= BURST);
            if (arrived) timed++;
            insert.run(id, observedAt, collections.get(id) ?? null, arrived ? publishedAt : null);
        }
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
    console.log(recorded === null ? 'arrivals: nothing new published to record'
        : `arrivals: ${recorded.added} new, ${recorded.timed} of them timed`);
}
