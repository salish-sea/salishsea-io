/**
 * Writes what curators have corrected and approved, for scoring how reports are placed
 * (decision 124, bd salish-quqf.3): one line of JSON to stdout for each change that set a
 * place, a time or the animals, and one for each approval. Run it on the Fly machine
 * (docs/runbook/read-path-build.md):
 *
 *     node /app/api/export-corrections.ts
 *
 * **Its output holds members' words, so keep it private: never commit it or share it.** It
 * reads the store without being able to write to it, and writes no file of its own (SQLite may
 * make its `-wal` and `-shm` beside a store nothing else has open). No note is exported.
 *
 * Each line has:
 * - `kind`: `correction` or `approval`.
 * - `report` (our id) and its key: `post_id`, `source`, and `comment_id` or `line_nth`.
 * - `version` the change made, `by` (a contributor's id) and `at`.
 * - `change`: the fields it set, of `place`, `time` and `animals`; for an approval, `status`.
 * - `place`, with a correction of the place: `choice` is `offered` (one of the reader's places,
 *   `offered` being its index in `reader_said.places`), `moved` (a point put by hand) or `none`;
 *   `changed` says what differs from the place the reader chose: `position`, `area`, `both` or
 *   `none`, and null where the change was kept before the choice was.
 * - `corrected`, with an approval: which of `place`, `time` and `animals` had a correction
 *   standing when it was made. None means approved as read.
 * - `reader_said` as review_changes keeps it, without `wordings`.
 * - `wordings`: what the reading rested on, the report's own first, each with `kind`, `id`,
 *   `first_seen_at`, `text` and `gone` (removed from the post: no text). A reader run on these
 *   reads what `reader_said` did. Null for a change kept before 2026-12-31.
 * - `gone`: the report's own comment or line is gone from the post.
 * - `stands`: for a correction, every field it set is still as it set it, not since set again,
 *   put back or undone (a note or a decision withdraws nothing); for an approval, it is the
 *   report's latest and the report is still approved.
 *
 * To score (decision 124): take only lines that stand. The text reader is scored only on
 * corrections made from the text, which a moved point records as its reason (`change.place.reason`
 * `text`; `context` and `knowledge` are kept apart). A choice of another offered place, or none,
 * has no recorded reason (Peter, 2026-12-31), so it isn't evidence about the text by itself. A
 * change of area alone (`changed: 'area'`) is no disagreement about position. A moved point whose
 * area is changed keeps its reason, which is for its position. An approval with `place` not among
 * `corrected` agrees with the reader, unless a later correction of the place stands.
 */

import { DatabaseSync } from 'node:sqlite';

import { STAFF_PLACED_M } from '../src/reading-margins.ts';
import type { ReaderSaid, SaidPlace } from '../src/review-decision.ts';
import { textHash } from '../src/review-correction.ts';
import { wordingsOf } from './facebook-merge.ts';

const SCORED = ['place', 'time', 'animals'] as const;
type Field = typeof SCORED[number];

/** The store, so that nothing here can change it: no migration is run either. */
export const openForExport = (file: string) => new DatabaseSync(file, {readOnly: true, timeout: 5000});

type Row = {
    report_id: string, version: number, changed_by: number, changed_at: string, change: string, reader_said: string | null,
    post_id: string, source: 'comment' | 'line', comment_id: string | null, line_text: string | null, line_nth: number | null,
    status: string,
};

/** A moved point kept before areas were set has no `radius_m`: every one was the staff's figure. */
type Place = {kind: 'place' | 'dragged' | 'none', lon?: number, lat?: number, radius_m?: number, reason?: string | null};
type Change = {place?: Place | null, time?: unknown, animals?: unknown, status?: string, undo_of?: number};

/** Which version set what each field, and the approval, now says; null where nothing does. */
type State = Record<Field | 'approval', number | null>;

/** Each change's state after it, by the report's history: an undo goes back to the state before the latest change. */
function replay(changes: readonly {version: number, change: Change}[]): Map<number, State> {
    let now: State = {place: null, time: null, animals: null, approval: null};
    const earlier: State[] = [], states = new Map<number, State>();
    for (const {version, change} of changes) {
        if (change.undo_of !== undefined) now = earlier.pop() ?? now;
        else {
            earlier.push(now);
            now = {...now};
            for (const field of SCORED) if (change[field] !== undefined) now[field] = change[field] === null ? null : version;
            if (change.status !== undefined) now.approval = change.status === 'approved' ? version : null;
        }
        states.set(version, now);
    }
    return states;
}

const samePoint = (a: {lon?: number, lat?: number}, b: {lon?: number, lat?: number}) =>
    Math.abs(a.lon! - b.lon!) < 1e-4 && Math.abs(a.lat! - b.lat!) < 1e-4;

/** What a correction of the place chose, and how it differs from the reader's own choice. */
function placeLabel(set: Place, said: ReaderSaid | null) {
    const places: Partial<SaidPlace>[] = said?.places ?? [];
    // A change kept before the reader's choice was: it can't be told.
    const known = !!said && places.every(p => p.chosen !== undefined);
    const chosen = places.find(p => p.chosen);
    const found = set.kind !== 'place' ? -1 : [...places.keys()].filter(i => samePoint(set, places[i]!))
        .sort((a, b) => Number(!!places[b]!.chosen) - Number(!!places[a]!.chosen))[0] ?? -1;
    const offered = found < 0 ? null : found;
    const choice = set.kind === 'dragged' ? 'moved' : set.kind === 'none' ? 'none' : 'offered';
    if (!known) return {choice, offered, changed: null};
    const position = set.kind === 'none' ? !!chosen : !chosen || !samePoint(set, chosen);
    const radius = set.kind === 'none' ? undefined
        : set.radius_m ?? (set.kind === 'dragged' ? STAFF_PLACED_M : offered === null ? undefined : places[offered]!.radius_m);
    const area = !!chosen && radius !== undefined && radius !== chosen.radius_m;
    return {choice, offered, changed: position && area ? 'both' : position ? 'position' : area ? 'area' : 'none'};
}

/** The lines, oldest change first. */
export function* correctionLines(store: DatabaseSync): Generator<string> {
    // One read, so that a change made meanwhile is in all of the export or none of it.
    store.exec('BEGIN');
    try {
        const rows = (store.prepare(`SELECT c.report_id, c.version, c.changed_by, c.changed_at, c.change, c.reader_said,
                r.post_id, r.source, r.comment_id, r.line_text, r.line_nth, r.status
            FROM review_changes c JOIN review_reports r ON r.id = c.report_id
            ORDER BY c.report_id, c.version`).all() as Row[]).map(row => ({...row, change: JSON.parse(row.change) as Change}));
        const histories = new Map<string, typeof rows>();
        for (const row of rows) histories.set(row.report_id, [...histories.get(row.report_id) ?? [], row]);

        const lines: {at: string, report: string, version: number, line: string}[] = [];
        for (const history of histories.values()) {
            const states = replay(history);
            const latest = states.get(history.at(-1)!.version)!;
            for (const row of history) {
                const {change, version} = row;
                // An undo restates what it puts back, which is nothing new.
                if (change.undo_of !== undefined) continue;
                const set = SCORED.filter(f => change[f] !== undefined && change[f] !== null);
                const approval = change.status === 'approved';
                if (!set.length && !approval) continue;
                const said = row.reader_said === null ? null : JSON.parse(row.reader_said) as ReaderSaid;
                const {wordings: rests, ...reader_said} = said ?? {wordings: undefined};
                const texts = rests && wordingsOf(store, row.post_id, rests);
                const own = row.source === 'comment'
                    ? {kind: 'comment' as const, id: row.comment_id!, hash: ''}
                    : {kind: 'line' as const, id: String(row.line_nth), hash: textHash(row.line_text!)};
                const picked = Object.fromEntries(set.map(f => [f, change[f]]));
                const moved = change.place;
                if (moved?.kind === 'dragged') picked['place'] = {...moved, radius_m: moved.radius_m ?? STAFF_PLACED_M};
                lines.push({at: row.changed_at, report: row.report_id, version, line: JSON.stringify({
                    kind: approval ? 'approval' : 'correction',
                    report: row.report_id, post_id: row.post_id, source: row.source,
                    ...(row.source === 'comment' ? {comment_id: row.comment_id} : {line_nth: row.line_nth}),
                    version, by: row.changed_by, at: row.changed_at,
                    change: approval ? {status: 'approved'} : picked,
                    ...(moved && {place: placeLabel(moved, said)}),
                    ...(approval && {corrected: SCORED.filter(f => states.get(version)![f] !== null)}),
                    reader_said: said && reader_said,
                    wordings: rests?.map(({kind, id, first_seen_at}, i) => ({kind, id, first_seen_at, ...texts![i]})) ?? null,
                    gone: wordingsOf(store, row.post_id, [own])[0]!.gone,
                    stands: approval ? latest.approval === version && row.status === 'approved' : set.every(f => latest[f] === version),
                })});
            }
        }
        lines.sort((a, b) => a.at.localeCompare(b.at) || a.report.localeCompare(b.report) || a.version - b.version);
        for (const {line} of lines) yield line;
    } finally {
        store.exec('COMMIT');
    }
}

if (import.meta.main) {
    const store = openForExport(process.env['STORE_PATH'] ?? '/data/store/salishsea.db');
    for (const line of correctionLines(store)) process.stdout.write(`${line}\n`);
    store.close();
}
