/**
 * Orcasound's detections, ingested by the read-path build itself (salish-fizm.1,
 * salish-fizm.5.4, decision 122), beside the bouts.
 *
 *   node scripts/read-path/ingest-orcasound-detections.ts <orcasound-detections.sqlite> [--full]
 *
 * Reads orcasite's `/api/json/detections/changes` with the shell and pure core in
 * scripts/ingest/ (fetch-orcasound-detections.ts, orcasound-detections.ts) and writes each
 * detection into a SQLite mirror as orcasite now states it. A detection a moderator hid
 * arrives as a tombstone and replaces the row, so the mirror keeps only where and when it
 * was. Which detections are occurrences is the derivation's (derive/detections.sql).
 *
 * A run reads in one of two ways.
 *
 *   - Incrementally, most runs: what changed since the newest `updated_at` the mirror holds,
 *     starting OVERLAP_MINUTES earlier. orcasite sets `updated_at` before its transaction
 *     commits, so a change can become visible after a later one; the overlap catches it.
 *     A row is written only when it differs, so reading it twice changes nothing. Nothing
 *     is deleted.
 *   - In full: every detection, about 41 pages. Detections the mirror holds that the read
 *     didn't return are deleted, because an admin deleted them and `/changes` never says so.
 *     Paging by cursor makes that safe (fetch-orcasound-detections.ts).
 *
 * A scheduled run reads in full once a day (FULL_READ_EVERY_HOURS), and when the mirror has
 * no `updated_at` to start from: a new mirror, or one with the table's old layout, which the
 * full read replaces. `--full` reads in full at once.
 *
 * Two checks guard against a bad answer from orcasite:
 *
 *   - A scheduled full read may delete at most a tenth of the mirror, as Maplify's ingest
 *     may. When it would delete more, it writes what it read, keeps the rest, and the run
 *     is reported as refused. A run by hand has no such limit. A full read that returns
 *     nothing at all is refused, and writes nothing, whoever runs it.
 *   - An incremental read always returns at least the newest detection the mirror holds.
 *     If it returns nothing, that detection was deleted or the filter is broken, so the run
 *     reads in full instead. If the next run's incremental read is empty too, the run fails.
 *
 * It leaves out orcasite's `description` and `source_ip`: not requested, never stored. The
 * feeds the detections name are kept with their position, and never deleted.
 *
 * Under Stelis it also writes the boundary receipt (STELIS_BOUNDARY_RECEIPT).
 */

import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Logger } from '../ingest/fetch-json.ts';
import { fetchChanges, type DetectionChanges } from '../ingest/fetch-orcasound-detections.ts';
import type { NormalizedDetection } from '../ingest/orcasound-detections.ts';
import { boundaryReceipt, isRefused, markRefused, recordedRun } from './ingest-runs.ts';
import { DELETE_FLOOR_MIN_STORED, DELETE_FLOOR_SHARE } from './ingest-maplify.ts';

/** How far before the newest change held an incremental read starts. */
export const OVERLAP_MINUTES = 10;

/** How often a scheduled run reads every detection, to drop the ones an admin deleted. */
export const FULL_READ_EVERY_HOURS = 24;

/** A detection as the mirror stores it. SQLite has no boolean. */
export type MirrorRow = {
    id: string, feed_id: string, timestamp: string, updated_at: string, source: string | null, category: string | null,
    listener_count: number | null, visible: number, orcahello_id: string | null, candidate_id: string | null,
};

const COLUMNS = [
    'id', 'feed_id', 'timestamp', 'updated_at', 'source', 'category', 'listener_count', 'visible', 'orcahello_id', 'candidate_id',
] as const;

/** The columns of the table's old layout, from before the ingest read `/changes`. */
const OLD_COLUMNS = COLUMNS.filter(c => c !== 'updated_at');

/**
 * `updated_at` may be null so that the previous version of this script, which doesn't
 * write it, could still write this table if it were deployed again.
 */
const SCHEMA = `
    CREATE TABLE IF NOT EXISTS detections (
        id TEXT PRIMARY KEY, feed_id TEXT NOT NULL, timestamp TEXT NOT NULL, updated_at TEXT, source TEXT,
        category TEXT, listener_count INTEGER, visible INTEGER NOT NULL, orcahello_id TEXT, candidate_id TEXT
    );
    CREATE INDEX IF NOT EXISTS detections_timestamp ON detections (timestamp);
    CREATE TABLE IF NOT EXISTS feeds (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, lon REAL NOT NULL, lat REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

/**
 * Create the mirror's tables if it has none, so a derivation that attaches the file finds
 * them even when every fetch so far has failed. A detections table with the old layout is
 * left as it is, for the derivation to read until a full read replaces it.
 */
export function ensureMirror(path: string): void {
    mkdirSync(dirname(path), {recursive: true});
    const db = new DatabaseSync(path);
    try {
        db.exec('PRAGMA journal_mode = WAL');
        db.exec(SCHEMA);
    } finally {
        db.close();
    }
}

/** Whether the detections table has `updated_at`, which the old layout lacks. */
function hasUpdatedAt(db: DatabaseSync): boolean {
    return (db.prepare("SELECT name FROM pragma_table_info('detections')").all() as {name: string}[])
        .some(c => c.name === 'updated_at');
}

export type MirrorState = {
    /** The newest `updated_at` held; null in a mirror that has none (empty, or with the old layout). */
    readonly latest: string | null;
    /** When the last full read was applied. */
    readonly lastFullRead: string | null;
    /** When the last run fell back to a full read because its incremental read was empty; null if it didn't. */
    readonly emptyReadFallback: string | null;
};

export function readState(path: string): MirrorState {
    const db = new DatabaseSync(path, {readOnly: true});
    try {
        const latest = hasUpdatedAt(db)
            ? (db.prepare('SELECT max(updated_at) AS v FROM detections').get() as {v: string | null}).v : null;
        const value = (key: string) => (db.prepare('SELECT value FROM state WHERE key = ?').get(key) as {value: string} | undefined)?.value ?? null;
        return {latest, lastFullRead: value('last_full_read'), emptyReadFallback: value('empty_read_fallback')};
    } finally {
        db.close();
    }
}

/** Whether a scheduled run at `now` reads every detection. */
export function needsFullRead(state: Pick<MirrorState, 'latest' | 'lastFullRead'>, now: Date): boolean {
    return state.latest === null || state.lastFullRead === null
        || now.getTime() - new Date(state.lastFullRead).getTime() >= FULL_READ_EVERY_HOURS * 3_600_000;
}

/** Where an incremental read starts: OVERLAP_MINUTES before `latest`, written as orcasite writes times. */
export function readFrom(latest: string): string {
    return new Date(new Date(latest).getTime() - OVERLAP_MINUTES * 60_000).toISOString().replace(/Z$/, '000Z');
}

/** The row the mirror stores for a normalized detection. */
export function mirrorRow(d: NormalizedDetection): MirrorRow {
    return {
        id: d.id, feed_id: d.feedId, timestamp: d.timestamp, updated_at: d.updatedAt, source: d.source, category: d.category,
        listener_count: d.listenerCount, visible: Number(d.visible), orcahello_id: d.orcahelloId, candidate_id: d.candidateId,
    };
}

/** A row's values as one string, to tell whether a row read differs from the one held. */
const rowValues = (r: MirrorRow) => JSON.stringify(COLUMNS.map(c => r[c]));

export type ApplyOptions = {
    /** The read was of every detection, so what the mirror holds and the read lacks is deleted. */
    readonly full: boolean;
    /** The largest share of the mirror a full read may delete; null for no limit (a run by hand). */
    readonly maxDeleteShare?: number | null;
    readonly now?: Date;
};

export type ApplyResult = {
    /** Detections and feeds written because they were new or differed, and detections deleted. */
    readonly changed: number;
    readonly deleted: number;
    /**
     * When a full read would have deleted more than `maxDeleteShare` and so deleted nothing,
     * the error to report the run with; otherwise null.
     */
    readonly refused: Error | null;
};

/**
 * Write what a read returned into the mirror at `path`, in one transaction, creating it if
 * need be. Only rows that differ from what the mirror holds are written. A full read also
 * deletes what it didn't return, records when it ran, and replaces a table with the old
 * layout (replaceOldTable). An incremental read can't be applied to a table with the old
 * layout, since it has no `updated_at` to start from.
 *
 * When a full read would delete more than `maxDeleteShare` of the mirror, it deletes
 * nothing but still writes every row it read, so that the limit never holds back a new
 * detection or a hiding, and returns the error as `refused`. A full read that returned
 * nothing while the mirror holds detections writes nothing, and throws.
 */
export function applyChanges(
    path: string, response: Pick<DetectionChanges, 'detections' | 'feeds'>,
    {full, maxDeleteShare = DELETE_FLOOR_SHARE, now = new Date()}: ApplyOptions,
): ApplyResult {
    mkdirSync(dirname(path), {recursive: true});
    const db = new DatabaseSync(path);
    try {
        // Write-ahead logging, so a build reading the mirror while this run writes it reads the
        // last commit rather than waiting out this one (as ingest-maplify.ts).
        db.exec('PRAGMA journal_mode = WAL');
        db.exec(SCHEMA);
        const current = hasUpdatedAt(db);
        if (!current && !full) throw new Error('orcasound detections: the mirror has no updated_at yet, so only a full read can be applied');
        // With the old layout no row compares equal, so every row read is written into the new table.
        const stored = new Map(current
            ? (db.prepare('SELECT * FROM detections').all() as unknown as MirrorRow[]).map(r => [r.id, rowValues(r)])
            : (db.prepare('SELECT id FROM detections').all() as {id: string}[]).map(r => [r.id, '']));
        const rows = [...new Map(response.detections.map(d => [d.id, mirrorRow(d)])).values()];
        const altered = rows.filter(r => stored.get(r.id) !== rowValues(r));
        const read = new Set(rows.map(r => r.id));
        const missing = full ? [...stored.keys()].filter(id => !read.has(id)) : [];
        if (full && rows.length === 0 && stored.size > 0)
            throw markRefused(new Error(`orcasound detections: a full read returned nothing, and the mirror holds ${stored.size}; nothing written`));
        const refused = full && maxDeleteShare !== null && stored.size >= DELETE_FLOOR_MIN_STORED
            && missing.length > maxDeleteShare * stored.size
            ? markRefused(new Error(`orcasound detections: a full read lacks ${missing.length} of the ${stored.size} detections the mirror holds, `
                + `more than the ${Math.round(maxDeleteShare * 100)}% a scheduled run may delete; it wrote what it read and kept those. `
                + `If orcasite really deleted them, a run with --full applies it.`))
            : null;
        const deletes = refused ? [] : missing;
        const knownFeeds = new Map((db.prepare('SELECT * FROM feeds').all() as {id: string, name: string, lon: number, lat: number}[])
            .map(f => [f.id, JSON.stringify([f.name, f.lon, f.lat])]));
        const newFeeds = response.feeds.filter(f => knownFeeds.get(f.id) !== JSON.stringify([f.name, f.lon, f.lat]));
        const changed = altered.length + deletes.length + newFeeds.length;
        if (changed === 0 && !full) return {changed: 0, deleted: 0, refused};
        db.exec('BEGIN');
        try {
            if (!current) replaceOldTable(db, refused ? missing : []);
            const upsert = db.prepare(
                `INSERT OR REPLACE INTO detections (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`);
            for (const r of altered) upsert.run(...COLUMNS.map(c => r[c]));
            const remove = db.prepare('DELETE FROM detections WHERE id = ?');
            for (const id of deletes) remove.run(id);
            const feed = db.prepare('INSERT OR REPLACE INTO feeds (id, name, lon, lat) VALUES (?, ?, ?, ?)');
            for (const f of newFeeds) feed.run(f.id, f.name, f.lon, f.lat);
            // recorded even when the limit kept the deletions back, or every run would read in full
            if (full) setState(db, 'last_full_read', now.toISOString());
            db.exec('COMMIT');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
        return {changed, deleted: deletes.length, refused};
    } finally {
        db.close();
    }
}

/**
 * Inside applyChanges's transaction: replace a detections table with the old layout by an
 * empty one with the current layout, carrying over only the rows in `keep` (with no
 * `updated_at`), and drop the old layout's `covered_days`.
 */
function replaceOldTable(db: DatabaseSync, keep: readonly string[]): void {
    // the index keeps its name through the rename, so it is dropped first and made anew by SCHEMA
    db.exec('ALTER TABLE detections RENAME TO detections_before; DROP INDEX IF EXISTS detections_timestamp; DROP TABLE IF EXISTS covered_days');
    db.exec(SCHEMA);
    const copy = db.prepare(`INSERT INTO detections (${OLD_COLUMNS.join(', ')}) SELECT ${OLD_COLUMNS.join(', ')} FROM detections_before WHERE id = ?`);
    for (const id of keep) copy.run(id);
    db.exec('DROP TABLE detections_before');
}

function setState(db: DatabaseSync, key: string, value: string | null): void {
    if (value === null) db.prepare('DELETE FROM state WHERE key = ?').run(key);
    else db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)').run(key, value);
}

/** Record when this run fell back to a full read because its incremental read was empty, or null if it didn't. */
export function recordFallback(path: string, at: Date | null): void {
    const db = new DatabaseSync(path);
    try { setState(db, 'empty_read_fallback', at?.toISOString() ?? null); } finally { db.close(); }
}

/**
 * One run: an incremental read, or a full one when it is due or `manual`, applied to the
 * mirror. Returns how many rows changed and where the read started (null for a full read).
 * Throws when the read fails, or after writing what it read when the limit on deletions
 * kept them back.
 *
 * An empty incremental read falls back to a full read once. A second one in a row fails
 * the run, rather than reading in full every five minutes with nothing to say so.
 */
export async function ingest(
    path: string, {manual, log, now = new Date(), fetch = fetchChanges}:
        {manual: boolean, log: Logger, now?: Date, fetch?: typeof fetchChanges},
): Promise<{changed: number, since: string | null}> {
    const state = readState(path);
    let full = manual || needsFullRead(state, now);
    let since = full ? null : readFrom(state.latest!);
    let response = await fetch(since, log);
    let fellBack = false;
    if (!full && response.detections.length === 0) {
        if (state.emptyReadFallback !== null)
            throw new Error(`orcasound detections: nothing changed since ${since}, not even the newest detection held, `
                + `for the second run running; orcasite's updated_at filter may be broken`);
        log(`orcasound detections: nothing changed since ${since}, not even the newest detection held; reading in full`);
        full = true;
        since = null;
        response = await fetch(null, log);
        fellBack = true;
    }
    const {changed, deleted, refused} = applyChanges(path, response, {full, maxDeleteShare: manual ? null : DELETE_FLOOR_SHARE, now});
    // Recorded only now that the read is applied: if applyChanges threw, the next run's
    // empty read falls back again rather than failing.
    if (fellBack || state.emptyReadFallback !== null) recordFallback(path, fellBack ? now : null);
    log(`orcasound detections ${full ? 'in full' : `since ${since}`}: ${response.detections.length} read in ${response.pages} pages; `
        + `${changed === 0 ? 'unchanged' : `${changed} changed (${deleted} deleted)`}`);
    if (refused) throw refused;
    return {changed, since};
}

export async function main(): Promise<void> {
    const [path, flag, ...rest] = process.argv.slice(2);
    if (!path || (flag !== undefined && flag !== '--full') || rest.length > 0) {
        console.error('usage: ingest-orcasound-detections.ts <orcasound-detections.sqlite> [--full]');
        process.exit(2);
    }
    const manual = flag === '--full';
    // The tables exist before any fetch, so a derivation can attach the file even while orcasite is down.
    ensureMirror(path);
    const log: Logger = (msg, extra) => console.log(extra ? `${msg} ${JSON.stringify(extra)}` : msg);
    // where the read started, for the receipt: null for a full read
    let since: string | null = null;
    const run = await recordedRun(path, 'orcasound-detections', manual ? 'manual' : 'cron', async () => {
        const result = await ingest(path, {manual, log});
        since = result.since;
        return result.changed;
    });
    // A source that can't be reached leaves the mirror as it was, and the build goes on
    // with it (ingest-runs.ts); a run by hand fails loudly instead.
    if (!run.ok) {
        console.error(isRefused(run.error)
            ? `orcasound detections: ${String(run.error)}`
            : `orcasound detections: fetch failed; the mirror keeps its last good copy: ${String(run.error)}`);
        if (manual) throw run.error;
    }
    const receipt = process.env['STELIS_BOUNDARY_RECEIPT'];
    if (receipt) await writeFile(receipt, boundaryReceipt(run, since));
}

if (import.meta.main) {
    await main();
}
