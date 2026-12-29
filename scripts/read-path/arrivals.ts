/**
 * The log of when each report reached us (decision 145): a SQLite file of our own beside
 * the mirrors, which record-arrivals.ts and record-acartia.ts write and
 * scripts/publication-delay.ts reads. Its times can't be derived again, so it is a log and
 * no Stelis artifact, as the record of ingest runs is (ingest-runs.ts).
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Times are ISO 8601 in UTC, as Date's toISOString writes them, so they compare as text.
 *
 * - `arrivals`: a row for each occurrence the site has shown. `observed_at` and `collection`
 *   are as they stood when it was first shown. `first_published_at` is null for one whose
 *   time of publication isn't known (record-arrivals.ts says when).
 * - `acartia`: when Acartia first listed a report, by the occurrence id the report has here.
 * - `progress`: how far each recorder has got.
 */
const SCHEMA = `
    CREATE TABLE IF NOT EXISTS arrivals (
        id TEXT PRIMARY KEY, observed_at TEXT NOT NULL, collection TEXT, first_published_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS acartia (id TEXT PRIMARY KEY, added_at TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS progress (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;`;

/**
 * `manifest`: the time of the last manifest whose occurrences were recorded.
 * `began`: that of the first, before which nothing was recorded.
 * `acartia`: when Acartia's feed was last read.
 */
export type Progress = 'manifest' | 'began' | 'acartia';

/** Run `use` on the log at `file`, creating it if need be, and close it. */
export function withArrivals<T>(file: string, use: (db: DatabaseSync) => T): T {
    mkdirSync(dirname(file), {recursive: true});
    const db = new DatabaseSync(file, {timeout: 5_000});
    try {
        db.exec(SCHEMA);
        return use(db);
    } finally {
        db.close();
    }
}

/** Run `work` in one transaction, so a failure leaves the log as it was. */
export function inTransaction(db: DatabaseSync, work: () => void): void {
    db.exec('BEGIN IMMEDIATE');
    try {
        work();
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

export function progress(db: DatabaseSync, name: Progress): string | null {
    const row = db.prepare('SELECT value FROM progress WHERE name = ?').get(name) as {value: string} | undefined;
    return row?.value ?? null;
}

export function setProgress(db: DatabaseSync, name: Progress, value: string): void {
    db.prepare('INSERT OR REPLACE INTO progress (name, value) VALUES (?, ?)').run(name, value);
}

/** `maplify:whale_alert:264315` came by `maplify:whale_alert`; one of our own has a bare uuid. */
export function sourceOf(id: string): string {
    const [provider, source] = id.split(':');
    if (source === undefined) return 'salishsea';
    return provider === 'maplify' ? `maplify:${source}` : provider!;
}
