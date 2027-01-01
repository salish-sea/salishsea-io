/**
 * Writes what curators have corrected and approved, for scoring how reports are placed
 * (decision 124, bd salish-quqf.3): one line of JSON to stdout for each change that set a
 * place, a time, the animals or the group, and one for each approval. Run it on the Fly machine
 * (docs/runbook/read-path-build.md):
 *
 *     node /app/api/export-corrections.ts
 *
 * **Its output holds members' words, so keep it private: never commit it or share it.** It
 * reads the store without being able to write to it, and writes no file of its own (SQLite may
 * make its `-wal` and `-shm` beside a store nothing else has open). No note or name is exported,
 * though members' words may contain names.
 *
 * Corrections of reports already published (decision 160) are left out: no reading of a Facebook
 * post is scored by them.
 *
 * Each line has:
 * - `kind`: `correction` or `approval`.
 * - `report` (our id) and its key: `post_id`, `source`, and `comment_id` or `line_nth`.
 * - `version` the change made, `by` (a contributor's id) and `at`.
 * - `change`: the fields it set, of `place`, `time`, `animals` and `group`; for an approval,
 *   `status`.
 * - `place`, with a correction of the place: `choice` is `offered` (one of the reader's places,
 *   `offered` being its index in `reader_said.places`), `moved` (a point put by hand) or `none`;
 *   `changed` says what differs from the place the reader chose: `position`, `area`, `both` or
 *   `none`, and null where the change was kept before the choice was. A moved point differs in
 *   area only if the curator set its area (`change.place.area_set`).
 * - `corrected`, with an approval: which of `place`, `time`, `animals` and `group` had a
 *   correction standing when it was made. None means approved as read.
 * - `corrected_now`, with an approval: the same as things are now, counting later changes made
 *   to the same wording of the report, and not ones made after it was reworded.
 * - `reader_said` as review_changes keeps it, without `wordings`. `release` is the commit of the
 *   site the curator's page was built from, where it was sent.
 * - `wordings`: what the reading rested on, the report's own first, each with `kind`, `id`,
 *   `first_seen_at`, `text` and `gone` (removed from the post: no text). With them, where the
 *   store holds it: `position` (its order among the post's lines, or among its comments, as
 *   last sent), and for a comment `reply_to` (a comment's id), `posted_at` and `exact` (whether
 *   that time is exact). Null for a change kept before 2026-12-31.
 * - `wording_current`: whether the report's own wording is still the one the curator saw; false
 *   once it is edited or removed. Null where `wordings` is.
 * - `gone`: the report's own comment or line is gone from the post.
 * - `stands`: for each field the line set (`status` for an approval), whether it still holds for
 *   the wording the curator saw. It no longer does once it is undone, or once a later change
 *   sets the same field while the report's own text is the same (the first of `wordings`).
 *   A change made after the observer edits the report is about other words, so it leaves the
 *   earlier one standing. An approval of words since edited therefore stands here as a label for
 *   those words, though decision 154 counts the report as waiting: see `wording_current`. A note
 *   withdraws nothing. For a change kept before 2026-12-31, whose wording isn't known, any later
 *   change of the field withdraws it, and an approval also needs the report to be approved.
 *
 * What a reader run again on these reproduces: the places the report's own words name, as
 * `reader_said.places` has them. It does not reproduce anything that depends on authors' names,
 * which are not exported: the page keeps them from the place finder, and uses them to tell who
 * a reply answers, so a place or time taken from the thread may differ.
 *
 * To score (decision 124): take only fields that stand. The text reader is scored only on
 * corrections made from the text, which a moved point records as its reason (`change.place.reason`
 * `text`; `context` and `knowledge` are kept apart). A choice of another offered place, or none,
 * has no recorded reason (Peter, 2026-12-31), so it isn't evidence about the text by itself. A
 * change of area alone (`changed: 'area'`) is no disagreement about position. A moved point whose
 * area is changed keeps its reason, which is for its position. An approval agrees with the
 * reader's place only if `place` is in neither `corrected` nor `corrected_now`. The
 * curator saw the animals as read in the group the report was in, where its post may have lent it
 * none of its names (decision 159), and `reader_said` has them with all its post could lend. So an
 * approval confirms the reader's animals only where the report's own words name them, and never
 * where `group` is in either.
 */

import { DatabaseSync } from 'node:sqlite';

import { STAFF_PLACED_M } from '../src/reading-margins.ts';
import { textHash } from '../src/review-correction.ts';
import type { ReaderSaid, SaidPlace } from '../src/review-decision.ts';
import { isCurrentWording, wordingContext, wordingsOf } from './facebook-merge.ts';

const FIELDS = ['place', 'time', 'animals', 'group'] as const;
type Field = typeof FIELDS[number] | 'status';

/** The store, so that nothing here can change it: no migration is run either. */
export const openForExport = (file: string) => new DatabaseSync(file, {readOnly: true, timeout: 5000});

type Row = {
    report_id: string, version: number, changed_by: number, changed_at: string, change: string, reader_said: string | null,
    post_id: string, source: 'comment' | 'line', comment_id: string | null, line_text: string | null, line_nth: number | null,
    status: string,
};

/**
 * A correction of the place as review_changes has it. A moved point kept before areas were set
 * has no `radius_m`: every one was the staff's figure. A chosen place kept before 2026-12-31
 * has no `offered`.
 */
type Place = {kind: 'place' | 'dragged' | 'none', lon?: number, lat?: number, radius_m?: number, area_set?: true,
    offered?: number | null, name?: string, reason?: string | null};
type Change = {place?: Place | null, time?: unknown, animals?: unknown, group?: unknown, status?: string, undo_of?: number};
type Logged = {version: number, change: Change, said: ReaderSaid | null};

/** Whether two changes were made to the same words of the report, as far as is known. */
const sameWording = (a: Logged, b: Logged) => {
    const [x, y] = [a, b].map(c => c.said?.wordings?.[0]?.hash);
    return x === undefined || y === undefined || x === y;
};

const samePoint = (a: {lon?: number, lat?: number}, b: {lon?: number, lat?: number}) =>
    Math.abs(a.lon! - b.lon!) < 1e-4 && Math.abs(a.lat! - b.lat!) < 1e-4;

/** What a correction of the place chose, and how it differs from the reader's own choice. */
function placeLabel(set: Place, said: ReaderSaid | null) {
    const places: Partial<SaidPlace>[] = said?.places ?? [];
    // A change kept before the reader's choice was: it can't be told.
    const known = !!said && places.every(p => p.chosen !== undefined);
    const chosen = places.find(p => p.chosen);
    const found = set.kind !== 'place' ? -1
        : set.offered !== undefined ? set.offered ?? -1
        : [...places.keys()].filter(i => samePoint(set, places[i]!))
            .sort((a, b) => Number(!!places[b]!.chosen) - Number(!!places[a]!.chosen))[0] ?? -1;
    const offered = found < 0 ? null : found;
    const choice = set.kind === 'dragged' ? 'moved' : set.kind === 'none' ? 'none' : 'offered';
    if (!known) return {choice, offered, changed: null};
    const position = set.kind === 'none' ? !!chosen : !chosen || !samePoint(set, chosen);
    const radius = set.kind === 'dragged' ? (set.area_set ? set.radius_m : undefined)
        : set.kind === 'place' ? set.radius_m ?? (offered === null ? undefined : places[offered]!.radius_m) : undefined;
    const area = !!chosen && radius != null && radius !== chosen.radius_m;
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
            WHERE r.source != 'published' ORDER BY c.report_id, c.version`).all() as Row[]).map(row => ({...row, change: JSON.parse(row.change) as Change,
                said: row.reader_said === null ? null : JSON.parse(row.reader_said) as ReaderSaid}));
        const histories = new Map<string, typeof rows>();
        for (const row of rows) histories.set(row.report_id, [...histories.get(row.report_id) ?? [], row]);

        const lines: {at: string, report: string, version: number, line: string}[] = [];
        for (const history of histories.values()) {
            // The changes not undone, and what they were as of each: an undo takes back the latest.
            const kept: typeof rows = [], asOf = new Map<number, typeof rows>();
            for (const row of history) {
                if (row.change.undo_of !== undefined) kept.pop();
                else kept.push(row);
                asOf.set(row.version, [...kept]);
            }
            for (const row of history) {
                const {change, version, said} = row;
                // An undo restates what it puts back, which is nothing new.
                if (change.undo_of !== undefined) continue;
                const set = FIELDS.filter(f => change[f] !== undefined && change[f] !== null);
                const approval = change.status === 'approved';
                if (!set.length && !approval) continue;
                const {wordings: rests, ...reader_said} = said ?? {wordings: undefined};
                const texts = rests && wordingsOf(store, row.post_id, rests);
                const own = row.source === 'comment'
                    ? {kind: 'comment' as const, id: row.comment_id!, hash: ''}
                    : {kind: 'line' as const, id: String(row.line_nth), hash: textHash(row.line_text!)};
                const picked = Object.fromEntries(set.map(f => [f, change[f]]));
                const moved = change.place;
                if (moved?.kind === 'dragged') picked['place'] = {...moved, radius_m: moved.radius_m ?? STAFF_PLACED_M};

                const stands = (field: Field) => kept.includes(row)
                    && !kept.some(later => later.version > version && later.change[field] !== undefined && sameWording(row, later))
                    // Before wordings were kept, an approval could be dropped with no record of it.
                    && !(field === 'status' && !rests && row.status !== 'approved');
                // The fields whose latest change among `changes` set something.
                const correctedBy = (changes: typeof rows) =>
                    FIELDS.filter(f => (changes.findLast(c => c.change[f] !== undefined)?.change[f] ?? null) !== null);

                lines.push({at: row.changed_at, report: row.report_id, version, line: JSON.stringify({
                    kind: approval ? 'approval' : 'correction',
                    report: row.report_id, post_id: row.post_id, source: row.source,
                    ...(row.source === 'comment' ? {comment_id: row.comment_id} : {line_nth: row.line_nth}),
                    version, by: row.changed_by, at: row.changed_at,
                    change: approval ? {status: 'approved'} : picked,
                    ...(moved && {place: placeLabel(moved, said)}),
                    ...(approval && {
                        corrected: correctedBy(asOf.get(version)!),
                        corrected_now: correctedBy(kept.filter(c => c.version <= version || sameWording(row, c))),
                    }),
                    reader_said: said && reader_said,
                    wordings: rests?.map((wording, i) => ({kind: wording.kind, id: wording.id, first_seen_at: wording.first_seen_at,
                        ...texts![i], ...wordingContext(store, row.post_id, wording)})) ?? null,
                    wording_current: rests?.[0]
                        ? isCurrentWording(store, row.post_id, {kind: rests[0].kind, id: rests[0].id, text: texts![0]!.text}) : null,
                    gone: wordingsOf(store, row.post_id, [own])[0]!.gone,
                    stands: Object.fromEntries((approval ? ['status' as const] : set).map(f => [f, stands(f)])),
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
