/**
 * Writes what curators have corrected, for scoring how reports are placed (decision 124, bd
 * salish-quqf.3): one line of JSON to stdout for each change that set a place, a time or the
 * animals. Run it on the Fly machine (docs/runbook/read-path-build.md):
 *
 *     node /app/api/export-corrections.ts
 *
 * **Its output holds members' words, so keep it private: never commit it or share it.** It
 * reads the store without being able to write to it, and writes no file of its own (SQLite may
 * make its `-wal` and `-shm` beside the store, where the API isn't running to have made them).
 *
 * Each line: `report` (our id), its key (`post_id`, `source`, and `comment_id` or `line_text`
 * and `line_nth`), the `version` the change made, `by` (a contributor's id) and `at`, `change`
 * and `reader_said` as review_changes keeps them, `words` (the comment as it read at the time
 * of the change, or the line), `gone` (the comment is missing from the post, so its words are
 * left out) and `stands` (every correction the change set is still the report's: false once
 * changed, undone or put back).
 *
 * A change kept before 2026-12-31 has no area, kind or chosen place in `reader_said`, and a
 * moved point in its `change` no `radius_m`: every one was 1,500 m.
 */

import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

import type { Corrections } from '../src/review-decision.ts';
import { missingComments, wordingAt } from './facebook-merge.ts';
import { loggedPlace } from './review-store.ts';

const SCORED = ['place', 'time', 'animals'] as const;

/** The store, so that nothing here can change it: no migration is run either. */
export const openForExport = (file: string) => new DatabaseSync(file, {readOnly: true, timeout: 5000});

type Row = {
    report_id: string, version: number, changed_by: number, changed_at: string, change: string, reader_said: string | null,
    post_id: string, source: 'comment' | 'line', comment_id: string | null, line_text: string | null, line_nth: number | null,
    corrections: string,
};

type Change = {[K in typeof SCORED[number]]?: unknown} & {undo_of?: number};

/** Whether what a change set a field to is what the report's corrections say now. */
function stands(field: typeof SCORED[number], set: unknown, now: Corrections): boolean {
    if (field !== 'place') return isDeepStrictEqual(set, now[field]);
    const logged = loggedPlace(now.place);
    // A moved point logged before areas were: compared without one.
    const was = set as {kind: string, radius_m?: number};
    if (logged?.kind === 'dragged' && was.radius_m === undefined) {
        const {radius_m: _, ...rest} = logged;
        return isDeepStrictEqual(was, rest);
    }
    return isDeepStrictEqual(was, logged);
}

/** The lines, oldest change first. */
export function* correctionLines(store: DatabaseSync): Generator<string> {
    // One read, so that a change made meanwhile is in all of the export or none of it.
    store.exec('BEGIN');
    try {
        const rows = store.prepare(`SELECT c.report_id, c.version, c.changed_by, c.changed_at, c.change, c.reader_said,
                r.post_id, r.source, r.comment_id, r.line_text, r.line_nth, r.corrections
            FROM review_changes c JOIN review_reports r ON r.id = c.report_id
            ORDER BY c.changed_at, c.report_id, c.version`).all() as Row[];
        for (const row of rows) {
            const change = JSON.parse(row.change) as Change;
            // An undo restates what it puts back, which is no new correction.
            const set = SCORED.filter(f => change[f] !== undefined && change[f] !== null);
            if (change.undo_of !== undefined || !set.length) continue;
            const now = JSON.parse(row.corrections) as Corrections;
            const gone = row.comment_id !== null && missingComments(store, row.post_id).has(row.comment_id);
            yield JSON.stringify({
                report: row.report_id, post_id: row.post_id, source: row.source,
                ...(row.source === 'comment' ? {comment_id: row.comment_id} : {line_text: row.line_text, line_nth: row.line_nth}),
                version: row.version, by: row.changed_by, at: row.changed_at, change,
                reader_said: row.reader_said === null ? null : JSON.parse(row.reader_said) as unknown,
                words: row.source === 'line' ? row.line_text : gone ? null : wordingAt(store, row.comment_id!, row.changed_at),
                gone,
                stands: set.every(f => stands(f, change[f], now)),
            });
        }
    } finally {
        store.exec('COMMIT');
    }
}

if (import.meta.main) {
    const store = openForExport(process.env['STORE_PATH'] ?? '/data/store/salishsea.db');
    for (const line of correctionLines(store)) process.stdout.write(`${line}\n`);
    store.close();
}
