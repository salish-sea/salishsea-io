/**
 * What curators decide about a day's reports (decisions 152 and 154): 009-review-decisions.sql
 * has the tables. Every change is made on a version and refused if the report has moved on,
 * so no one approves what they didn't see, and every change is kept.
 *
 * An approval holds what members wrote (the wordings it names), so nothing here logs or
 * puts a value into an error message, and review_changes never holds those words.
 */

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { isoMicros } from './sightings.ts';
import { deletedComments, hasReport, isCurrentWording } from './facebook-merge.ts';
import type { Approval, Change, ChangeRequest, Choice, Decision, ReaderSaid, Reading, ReportKey, Status, Wording } from '../src/review-decision.ts';

/** A change refused because the report is not as the curator saw it. Answered as a 409. */
export class Conflict extends Error {
    readonly reason: 'version' | 'wording' | 'undo';
    readonly report: Decision | null;
    constructor(reason: Conflict['reason'], report: Decision | null) {
        super({version: 'the report has changed', wording: 'the words have changed', undo: 'only your own latest change can be undone'}[reason]);
        this.reason = reason;
        this.report = report;
    }
}

/** A request that can't be acted on; `status` is the HTTP status to answer with. */
export class Unacceptable extends Error {
    readonly status: 400 | 404 | 422;
    constructor(status: Unacceptable['status'], message: string) {
        super(message);
        this.status = status;
    }
}

type State = {status: Status, note: string | null, approval: Approval | null};
/** A state before a change, and who made that change. */
type Earlier = State & {by: number | null};

type Row = {
    id: string, post_id: string, source: 'comment' | 'line', comment_id: string | null, line_text: string | null,
    line_nth: number | null, version: number, status: Status, note: string | null, approval: string | null,
    earlier: string, changed_by: number | null, changed_at: string,
};

const MAX_NOTE = 2000, MAX_WORDINGS = 100, MAX_TEXT = 10_000, MAX_NAME = 200, MAX_LIST = 100;
const CHOICES: ReadonlySet<string> = new Set<Choice>(['waiting', 'approved', 'withheld', 'not_sighting']);

const bad = (what: string) => new Unacceptable(400, `send ${what}`);
const object = (v: unknown, what: string): Record<string, unknown> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(what);
    return v as Record<string, unknown>;
};
const string = (v: unknown, what: string, max = MAX_NAME): string => {
    if (typeof v !== 'string' || v.length > max) throw bad(what);
    return v;
};
const nullable = <T>(v: unknown, read: (v: unknown) => T): T | null => v === null || v === undefined ? null : read(v);
const number = (v: unknown, what: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(what);
    return v;
};
const list = <T>(v: unknown, what: string, read: (v: unknown) => T, max = MAX_LIST): T[] => {
    if (!Array.isArray(v) || v.length > max) throw bad(what);
    return v.map(read);
};
const strings = (v: unknown, what: string) => list(v, what, x => string(x, what));

const readTime = (v: unknown): Reading['time'] => nullable(v, v => {
    const t = object(v, 'a time');
    return {at: number(t['at'], 'a time'), until: nullable(t['until'], x => number(x, 'a time')),
        from: string(t['from'], 'a time'), exact: t['exact'] === true};
});

/** The reading, with only the fields it has. */
function parseReading(v: unknown): Reading {
    const r = object(v, 'approval.reading');
    const place = nullable(r['place'], v => {
        const p = object(v, 'a place');
        return {name: string(p['name'], 'a place'), lon: number(p['lon'], 'a place'), lat: number(p['lat'], 'a place'),
            radiusKm: nullable(p['radiusKm'], x => number(x, 'a place')), kind: nullable(p['kind'], x => string(x, 'a place')),
            role: nullable(p['role'], x => string(x, 'a place'))};
    });
    return {time: readTime(r['time']), place, animals: strings(r['animals'], 'the animals'),
        heading: nullable(r['heading'], x => string(x, 'the heading')), behaviour: strings(r['behaviour'], 'the behaviour'),
        credit: nullable(r['credit'], x => string(x, 'the credit'))};
}

function parseReaderSaid(v: unknown): ReaderSaid {
    const r = object(v, 'reader_said');
    return {
        time: readTime(r['time']),
        places: list(r['places'], 'reader_said.places', v => {
            const p = object(v, 'a place');
            return {name: string(p['name'], 'a place'), lon: number(p['lon'], 'a place'), lat: number(p['lat'], 'a place'),
                roles: strings(p['roles'], 'a place')};
        }),
        animals: strings(r['animals'], 'reader_said.animals'),
    };
}

function parseWording(v: unknown): Wording {
    const w = object(v, 'a wording');
    const kind = w['kind'];
    if (kind !== 'comment' && kind !== 'line' && kind !== 'title') throw bad('a wording');
    const id = string(w['id'], 'a wording');
    if (kind !== 'comment' && !/^\d{1,6}$/.test(id)) throw bad('a wording');
    return {kind, id, text: string(w['text'], 'a wording', MAX_TEXT)};
}

function parseKey(v: unknown): string | ReportKey {
    if (typeof v === 'string') return string(v, 'a report');
    const k = object(v, 'a report');
    const post_id = string(k['post_id'], 'a report');
    if (k['source'] === 'comment') return {post_id, source: 'comment', comment_id: string(k['comment_id'], 'a report')};
    if (k['source'] !== 'line') throw bad('a report');
    const line_nth = number(k['line_nth'], 'a report');
    if (!Number.isInteger(line_nth) || line_nth < 0) throw bad('a report');
    return {post_id, source: 'line', line_text: string(k['line_text'], 'a report', MAX_TEXT), line_nth};
}

export function parseChange(body: Record<string, unknown>): ChangeRequest {
    const base_version = body['base_version'];
    if (!Number.isInteger(base_version) || (base_version as number) < 0) throw bad('base_version');
    const c = object(body['change'], 'change');
    const change: Change = {};
    if (c['status'] !== undefined) {
        if (typeof c['status'] !== 'string' || !CHOICES.has(c['status'])) throw bad('a status');
        change.status = c['status'] as Choice;
    }
    if (c['note'] !== undefined) change.note = nullable(c['note'], x => string(x, 'a note', MAX_NOTE).trim()) || null;
    if (c['undo'] !== undefined) {
        if (c['undo'] !== true || change.status !== undefined || change.note !== undefined) throw bad('undo alone');
        change.undo = true;
    }
    if (change.status === undefined && change.note === undefined && !change.undo) throw bad('a change');
    let approval: Omit<Approval, 'format'> | undefined;
    if (change.status === 'approved') {
        const a = object(body['approval'], 'approval');
        const wordings = list(a['wordings'], 'approval.wordings', parseWording, MAX_WORDINGS);
        approval = {wordings, reading: parseReading(a['reading']), release: string(a['release'], 'approval.release')};
    }
    return {report: parseKey(body['report']), base_version: base_version as number, change, ...(approval && {approval}),
        reader_said: parseReaderSaid(body['reader_said'])};
}

function rowFor(store: DatabaseSync, key: string | ReportKey): Row | undefined {
    if (typeof key === 'string') return store.prepare('SELECT * FROM review_reports WHERE id = ?').get(key) as Row | undefined;
    return (key.source === 'comment'
        ? store.prepare("SELECT * FROM review_reports WHERE source = 'comment' AND post_id = ? AND comment_id = ?")
            .get(key.post_id, key.comment_id)
        : store.prepare("SELECT * FROM review_reports WHERE source = 'line' AND post_id = ? AND line_text = ? AND line_nth = ?")
            .get(key.post_id, key.line_text, key.line_nth)) as Row | undefined;
}

/** A report as a curator is told it: `viewer` is their contributor's id. */
function toDecision(store: DatabaseSync, row: Row, viewer: number): Decision {
    const approval = row.approval === null ? null : JSON.parse(row.approval) as Approval;
    const who = row.changed_by === null ? null
        : store.prepare('SELECT id, name FROM contributors WHERE id = ?').get(row.changed_by) as {id: number, name: string} | undefined;
    const earlier = JSON.parse(row.earlier) as Earlier[];
    return {
        id: row.id, post_id: row.post_id, source: row.source, comment_id: row.comment_id, line_text: row.line_text,
        line_nth: row.line_nth, version: row.version, status: row.status, note: row.note, approval,
        changed_by: who ? {id: who.id, name: who.name} : null, changed_at: row.changed_at,
        stale: approval !== null && approval.wordings.some(w => !isCurrentWording(store, row.post_id, w)),
        can_undo: row.changed_by === viewer && earlier.at(-1)?.by === viewer,
    };
}

/** The decisions about reports of these posts, whatever day they were made on (154). */
export function decisionsFor(store: DatabaseSync, postIds: readonly string[], viewer: number): Decision[] {
    const of = store.prepare('SELECT * FROM review_reports WHERE post_id = ? ORDER BY rowid');
    return postIds.flatMap(id => (of.all(id) as Row[]).map(row => toDecision(store, row, viewer)));
}

/** Make one change, in one transaction. `by` is the curator's contributor id. */
export function makeChange(store: DatabaseSync, by: number, request: ChangeRequest, now = new Date()): Decision {
    store.exec('BEGIN IMMEDIATE');
    try {
        const made = change(store, by, request, isoMicros(now));
        store.exec('COMMIT');
        return made;
    } catch (error) {
        store.exec('ROLLBACK');
        throw error;
    }
}

function change(store: DatabaseSync, by: number, request: ChangeRequest, at: string): Decision {
    const {report: key, base_version, change, reader_said} = request;
    let row = rowFor(store, key);
    if (row && row.version !== base_version) throw new Conflict('version', toDecision(store, row, by));
    if (!row) {
        if (typeof key === 'string' || base_version !== 0) throw new Unacceptable(404, 'no such report');
        if (!hasReport(store, key.post_id, key)) throw new Unacceptable(404, 'no such report on that post');
    }
    const postId = row ? row.post_id : (key as ReportKey).post_id;

    const earlier: Earlier[] = row ? JSON.parse(row.earlier) : [];
    const before: State = row
        ? {status: row.status, note: row.note, approval: row.approval === null ? null : JSON.parse(row.approval) as Approval}
        : {status: 'waiting', note: null, approval: null};
    let next: State, record: {status?: Status, note?: string | null, undo_of?: number};
    if (change.undo) {
        const last = earlier.at(-1);
        if (!row || row.changed_by !== by || !last || last.by !== by)
            throw new Conflict('undo', row ? toDecision(store, row, by) : null);
        earlier.pop();
        next = {status: last.status, note: last.note, approval: last.approval};
        record = {status: next.status, note: next.note, undo_of: row.version};
    } else {
        next = {...before};
        if (change.note !== undefined) next.note = change.note;
        if (change.status !== undefined) {
            next.status = change.status;
            next.approval = null;
            if (change.status === 'approved') next.approval = approvalOf(store, postId, row, key, request.approval!, by);
        }
        record = {...(change.status !== undefined && {status: change.status}), ...(change.note !== undefined && {note: change.note})};
        earlier.push({...before, by});
    }

    const version = (row?.version ?? 0) + 1;
    const id = row?.id ?? randomUUID();
    if (row) {
        store.prepare(`UPDATE review_reports SET version = ?, status = ?, note = ?, approval = ?, earlier = ?, changed_by = ?,
                changed_at = ? WHERE id = ?`)
            .run(version, next.status, next.note, next.approval && JSON.stringify(next.approval), JSON.stringify(earlier), by, at, id);
    } else {
        const k = key as ReportKey;
        store.prepare(`INSERT INTO review_reports (id, post_id, source, comment_id, line_text, line_nth, version, status, note,
                approval, earlier, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(id, k.post_id, k.source, k.source === 'comment' ? k.comment_id : null, k.source === 'line' ? k.line_text : null,
                k.source === 'line' ? k.line_nth : null, version, next.status, next.note,
                next.approval && JSON.stringify(next.approval), JSON.stringify(earlier), by, at);
    }
    logChange(store, id, version, by, at, record, reader_said);
    row = rowFor(store, id)!;
    return toDecision(store, row, by);
}

/** The approval to keep, refused unless it says a time and a place and every wording is current. */
function approvalOf(store: DatabaseSync, postId: string, row: Row | undefined, key: string | ReportKey,
    given: Omit<Approval, 'format'>, viewer: number): Approval {
    if (!given.reading.time || !given.reading.place) throw new Unacceptable(422, 'an approval needs a time and a place');
    const part = row ? {source: row.source, comment_id: row.comment_id, line_text: row.line_text, line_nth: row.line_nth}
        : key as ReportKey;
    const own = given.wordings.some(w => part.source === 'comment'
        ? w.kind === 'comment' && 'comment_id' in part && w.id === part.comment_id
        : w.kind === 'line' && 'line_text' in part && w.text === part.line_text && w.id === String(part.line_nth));
    if (!own) throw new Unacceptable(422, 'an approval names the report\'s own wording');
    if (!given.wordings.every(w => isCurrentWording(store, postId, w)))
        throw new Conflict('wording', row ? toDecision(store, row, viewer) : null);
    return {format: 1, ...given};
}

function logChange(store: DatabaseSync, id: string, version: number, by: number | null, at: string,
    record: object, reader: ReaderSaid | null): void {
    store.prepare('INSERT INTO review_changes (report_id, version, changed_by, changed_at, change, reader_said) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, version, by, at, JSON.stringify(record), reader && JSON.stringify(reader));
}

/**
 * After a send is merged: the words of a deleted comment are erased from every approval that
 * named them, and its own report is marked gone from Facebook, without its approval or what
 * undo would put back (154). Its history of changes stays. The caller holds the transaction.
 */
export function eraseDeleted(store: DatabaseSync, postId: string, now = new Date()): void {
    const rows = store.prepare('SELECT * FROM review_reports WHERE post_id = ?').all(postId) as Row[];
    if (!rows.length) return;
    const gone = deletedComments(store, postId);
    if (!gone.size) return;
    const update = store.prepare('UPDATE review_reports SET approval = ?, earlier = ? WHERE id = ?');
    const erase = (approval: Approval | null): Approval | null => approval && {...approval,
        wordings: approval.wordings.map(w => w.kind === 'comment' && gone.has(w.id) ? {...w, text: null} : w)};
    for (const row of rows) {
        if (row.comment_id !== null && gone.has(row.comment_id)) {
            if (row.status === 'gone') continue;
            const version = row.version + 1, at = isoMicros(now);
            store.prepare(`UPDATE review_reports SET status = 'gone', approval = NULL, earlier = '[]', version = ?,
                    changed_by = NULL, changed_at = ? WHERE id = ?`).run(version, at, row.id);
            logChange(store, row.id, version, null, at, {status: 'gone'}, null);
            continue;
        }
        const approval = row.approval === null ? null : JSON.parse(row.approval) as Approval;
        const earlier = JSON.parse(row.earlier) as Earlier[];
        const after = JSON.stringify(earlier.map(e => ({...e, approval: erase(e.approval)})));
        const kept = approval === null ? null : JSON.stringify(erase(approval));
        if (kept !== row.approval || after !== row.earlier) update.run(kept, after, row.id);
    }
}
