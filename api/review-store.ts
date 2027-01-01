/**
 * What curators decide about a day's reports (decisions 152, 154 and 160): 013-published-decisions.sql
 * has the tables. Every change is made on a version and refused if the report has moved on,
 * so no one approves what they didn't see, and every change is kept.
 *
 * An approval holds what members wrote (the wordings it names), so nothing here logs or
 * puts a value into an error message, and review_changes never holds those words. That a
 * comment has gone from Facebook is worked out when a decision is read, so it comes back if
 * a later send has the comment again; only sweepMissingWords erases.
 */

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { isoMicros } from './sightings.ts';
import { CORRECTED, correctedReading, isBout, textHash } from '../src/review-correction.ts';
import { hasReport, isCurrentWording, missingComments, postFirstSeenAt } from './facebook-merge.ts';
import type { AnimalsCorrection, Approval, Change, ChangeRequest, CorrectionChange, Corrections, Decision, GivenApproval, GroupCorrection,
    PlaceCorrection, ReaderSaid, Reading, ReadingPlace, Reason, ReportKey, SaidPlace, SaidWording, Status, TimeCorrection, Wording } from '../src/review-decision.ts';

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

type State = {status: Status, note: string | null, corrections: Corrections, approval: Approval | null};
/** A state before a change, and who made that change. */
type Earlier = State & {by: number};

type Row = {
    id: string, post_id: string | null, source: 'comment' | 'line' | 'published', comment_id: string | null, line_text: string | null,
    line_nth: number | null, published_id: string | null, published_day: string | null, version: number, status: Status, note: string | null, corrections: string, approval: string | null,
    earlier: string, missing: string, changed_by: number, changed_at: string,
};

const MAX_NOTE = 2000, MAX_NAME = 200, MAX_LIST = 100, MAX_EARLIER = 20, MAX_LINE = 1000;
// The reports of the largest group a day is likely to have, several times over.
const MAX_GROUP = 500;
// A report rests on its own wording, its thread's and a few of its post's lines. Facebook
// takes 8,000 characters in a comment. MAX_CHANGE_BYTES holds all of this as UTF-8 JSON.
const MAX_WORDINGS = 100, MAX_TEXT = 10_000, MAX_ALL_TEXT = 200_000;
export const MAX_CHANGE_BYTES = 1024 * 1024;
const ERASE_AFTER_MS = 7 * 86_400_000;
const CHOICES: ReadonlySet<string> = new Set<Status>(['waiting', 'approved', 'withheld', 'not_sighting']);
// Where the reader can say a time came from, or a published report's source. A curator's own is only ever added here (correctedReading).
const TIME_FROM = ['text', 'reply', 'posted', 'source'] as const;
// More reports than a day's file has, many times over.
const MAX_PUBLISHED = 5000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ANIMALS_TEXT = 200, MAX_IDENTIFIER = 40;
// How long before its post was first seen a sighting on it can be: a post is made for one day,
// but may first be sent well after it. And how far this server's clock may be behind a curator's.
const TIME_BEFORE_POST_S = 30 * 86_400, CLOCK_S = 300;
const REASON_IDS: ReadonlySet<string> = new Set<Reason>(['text', 'context', 'knowledge']);
// No area claimed is this wide; this only refuses nonsense.
const MAX_RADIUS_M = 100_000;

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
// The furthest from 1970 a Date holds, in seconds: a time past it can't be named as a day.
const MAX_TIME_S = 8.64e12;
const epochSeconds = (v: unknown, what: string): number => {
    const n = number(v, what);
    if (Math.abs(n) > MAX_TIME_S) throw bad(what);
    return n;
};
const list = <T>(v: unknown, what: string, read: (v: unknown) => T, max = MAX_LIST): T[] => {
    if (!Array.isArray(v) || v.length > max) throw bad(what);
    return v.map(read);
};
const strings = (v: unknown, what: string) => list(v, what, x => string(x, what));

const readTime = (v: unknown): Reading['time'] => nullable(v, v => {
    const t = object(v, 'a time');
    const from = TIME_FROM.find(f => f === t['from']);
    if (!from) throw bad('a time');
    return {at: epochSeconds(t['at'], 'a time'), until: nullable(t['until'], x => epochSeconds(x, 'a time')), from, exact: t['exact'] === true};
});

const degrees = (v: unknown, limit: 90 | 180, what: string): number => {
    const n = number(v, what);
    if (Math.abs(n) > limit) throw bad(what);
    return n;
};
const radius = (v: unknown, max: number): number => {
    const n = number(v, 'an area');
    if (n <= 0 || n > max) throw bad('an area');
    return n;
};

const parseLine = (v: unknown) => list(v, 'a place', point => {
    if (!Array.isArray(point) || point.length !== 2) throw bad('a place');
    return [degrees(point[0], 180, 'a place'), degrees(point[1], 90, 'a place')] as [number, number];
}, MAX_LINE);

/** A place whole (154), with only the fields it has. */
function parsePlace(v: unknown): ReadingPlace {
    const p = object(v, 'a place');
    const line = nullable(p['line'], parseLine);
    return {name: string(p['name'], 'a place'), lon: degrees(p['lon'], 180, 'a place'), lat: degrees(p['lat'], 90, 'a place'),
        ...(line && {line}), radiusKm: nullable(p['radiusKm'], x => radius(x, MAX_RADIUS_M / 1000)),
        kind: nullable(p['kind'], x => string(x, 'a place')), role: nullable(p['role'], x => string(x, 'a place'))};
}

function parsePlaceCorrection(v: unknown): PlaceCorrection {
    const c = object(v, 'a correction of the place');
    if (c['kind'] === 'none') return {kind: 'none'};
    if (c['kind'] === 'place') {
        const area = c['radius_m'] === undefined ? undefined : radius(c['radius_m'], MAX_RADIUS_M);
        return {kind: 'place', place: parsePlace(c['place']), ...(area !== undefined && {radius_m: area})};
    }
    if (c['kind'] !== 'dragged') throw bad('a correction of the place');
    const lon = degrees(c['lon'], 180, 'a point'), lat = degrees(c['lat'], 90, 'a point'), radius_m = radius(c['radius_m'], MAX_RADIUS_M);
    const reason = c['reason'] ?? null;
    if (reason !== null && !(typeof reason === 'string' && REASON_IDS.has(reason))) throw bad('a reason');
    if (c['area_set'] !== undefined && c['area_set'] !== true) throw bad('an area');
    return {kind: 'dragged', lon, lat, radius_m, ...(c['area_set'] && {area_set: true as const}), reason: reason as Reason | null};
}

function parseTimeCorrection(v: unknown): TimeCorrection {
    const t = object(v, 'a correction of the time');
    if (typeof t['about'] !== 'boolean' || !Number.isInteger(t['at'])) throw bad('a correction of the time');
    return {at: epochSeconds(t['at'], 'a correction of the time'), about: t['about']};
}

function parseAnimalsCorrection(v: unknown): AnimalsCorrection {
    const c = object(v, 'a correction of the animals');
    const text = string(c['text'], 'the animals in 200 characters or fewer', MAX_ANIMALS_TEXT).trim();
    const identifiers = list(c['identifiers'], 'the animals', x => string(x, 'the animals', MAX_IDENTIFIER));
    const entity = nullable(c['entity'], x => string(x, 'the animals', MAX_IDENTIFIER));
    if (!text || (entity !== null && !/^SSA:\d{7}$/.test(entity)) || (!identifiers.length && entity === null)) throw bad('the animals');
    return {text, identifiers, entity};
}

function parseGroupCorrection(v: unknown): GroupCorrection {
    const what = 'a correction of the group', g = object(v, what);
    const ids = (field: 'with' | 'not_with') => list(g[field], what, x => {
        const id = string(x, what);
        // A line goes by a hash: its words mustn't outlive it in another report's decision (159).
        if (/^facebook:[^:]*:\d+:/.test(id)) throw bad(what);
        return id;
    }, MAX_GROUP);
    const [together, apart] = [ids('with'), ids('not_with')];
    if (new Set([...together, ...apart]).size !== together.length + apart.length) throw bad(what);
    return {with: together, not_with: apart};
}

const PARSE: {[K in keyof Corrections]-?: (v: unknown) => Exclude<Corrections[K], undefined>} =
    {place: parsePlaceCorrection, time: parseTimeCorrection, animals: parseAnimalsCorrection, group: parseGroupCorrection};

/** The corrections a change makes, if any. */
const correctionsIn = (change: Change) => CORRECTED.filter(k => change[k] !== undefined);

/** The reading, with only the fields it has. */
function parseReading(v: unknown): Reading {
    const r = object(v, 'approval.reading');
    const place = nullable(r['place'], parsePlace);
    return {time: readTime(r['time']), place, animals: strings(r['animals'], 'the animals'),
        heading: nullable(r['heading'], x => string(x, 'the heading')), behaviour: strings(r['behaviour'], 'the behaviour'),
        credit: nullable(r['credit'], x => string(x, 'the credit'))};
}

function parseSaidPlace(v: unknown): SaidPlace {
    const p = object(v, 'a place');
    if (typeof p['chosen'] !== 'boolean' || p['radius_m'] === undefined || p['kind'] === undefined) throw bad('a place');
    const line = nullable(p['line'], parseLine);
    return {name: string(p['name'], 'a place'), lon: degrees(p['lon'], 180, 'a place'), lat: degrees(p['lat'], 90, 'a place'),
        ...(line && {line}), roles: strings(p['roles'], 'a place'), radius_m: nullable(p['radius_m'], x => radius(x, MAX_RADIUS_M)),
        kind: nullable(p['kind'], x => string(x, 'a place')), chosen: p['chosen']};
}

function parseSaidWording(v: unknown): SaidWording {
    const w = object(v, 'a wording');
    const kind = w['kind'];
    if (kind !== 'comment' && kind !== 'line' && kind !== 'title') throw bad('a wording');
    const id = string(w['id'], 'a wording'), hash = string(w['hash'], 'a wording');
    if ((kind !== 'comment' && !/^\d{1,6}$/.test(id)) || !/^[0-9a-f]{8}$/.test(hash)) throw bad('a wording');
    return {kind, id, first_seen_at: string(w['first_seen_at'], 'a wording', 40), hash};
}

function textHashIn(v: unknown): string {
    const hash = string(v, 'reader_said.text_hash');
    if (!/^[0-9a-f]{8}$/.test(hash)) throw bad('reader_said.text_hash');
    return hash;
}

function parseReaderSaid(v: unknown): ReaderSaid {
    const r = object(v, 'reader_said');
    const places = list(r['places'], 'reader_said.places', parseSaidPlace);
    if (places.filter(p => p.chosen).length > 1) throw bad('one chosen place');
    return {time: readTime(r['time']), places, animals: strings(r['animals'], 'reader_said.animals'),
        wordings: list(r['wordings'], 'reader_said.wordings', parseSaidWording, MAX_WORDINGS),
        ...(r['text_hash'] !== undefined && {text_hash: textHashIn(r['text_hash'])}),
        ...(r['release'] !== undefined && {release: string(r['release'], 'reader_said.release')})};
}

function parseWording(v: unknown): Wording {
    const w = object(v, 'a wording');
    const kind = w['kind'];
    if (kind !== 'comment' && kind !== 'line' && kind !== 'title') throw bad('a wording');
    const id = string(w['id'], 'a wording');
    if (kind !== 'comment' && !/^\d{1,6}$/.test(id)) throw bad('a wording');
    return {kind, id, text: string(w['text'], 'a wording', MAX_TEXT)};
}

/** A published report's id on the site. That it is one can't be told here: the files are the build's (160). */
function publishedId(v: unknown): string {
    const id = string(v, 'a report');
    // A Facebook report's row id may hold what a member wrote.
    if (!id || id.startsWith('facebook:')) throw bad('a report');
    return id;
}

function parseKey(v: unknown): string | ReportKey {
    if (typeof v === 'string') return string(v, 'a report');
    const k = object(v, 'a report');
    if (k['source'] === 'published') return {source: 'published', published_id: publishedId(k['published_id'])};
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
        change.status = c['status'] as Status;
    }
    if (c['note'] !== undefined) change.note = nullable(c['note'], x => string(x, 'a note', MAX_NOTE).trim()) || null;
    for (const field of CORRECTED) {
        if (c[field] === undefined) continue;
        if (change.status !== undefined) throw bad('a correction or a status, not both');
        Object.assign(change, {[field]: c[field] === null ? null : PARSE[field](c[field])});
    }
    const corrects = correctionsIn(change).length > 0;
    if (c['undo'] !== undefined) {
        if (c['undo'] !== true || change.status !== undefined || change.note !== undefined || corrects)
            throw bad('undo alone');
        change.undo = true;
    }
    if (change.status === undefined && change.note === undefined && !corrects && !change.undo) throw bad('a change');
    let approval: GivenApproval | undefined;
    // A correction comes with what would be approved, used if the report is approved (154).
    if (change.status === 'approved' || (corrects && body['approval'] !== undefined)) {
        const a = object(body['approval'], 'approval');
        const wordings = list(a['wordings'], 'approval.wordings', parseWording, MAX_WORDINGS);
        if (wordings.reduce((n, w) => n + w.text!.length, 0) > MAX_ALL_TEXT) throw bad('approval.wordings');
        approval = {wordings, reading: parseReading(a['reading']), release: string(a['release'], 'approval.release')};
    }
    const day = body['day'] === undefined ? undefined : string(body['day'], 'day');
    if (day !== undefined && !DAY.test(day)) throw bad('the day');
    if (change.time && !day) throw bad('the day with a time');
    return {report: parseKey(body['report']), base_version: base_version as number, change, ...(approval && {approval}), ...(day && {day}),
        reader_said: parseReaderSaid(body['reader_said'])};
}

/** Which published reports a page asks for the decisions on: {day, ids}. */
export function parsePublishedRead(body: Record<string, unknown>): {day: string, ids: string[]} {
    const day = string(body['day'], 'day');
    if (!DAY.test(day)) throw bad('the day');
    return {day, ids: list(body['ids'], 'ids', publishedId, MAX_PUBLISHED)};
}

function rowFor(store: DatabaseSync, key: string | ReportKey): Row | undefined {
    if (typeof key === 'string') return store.prepare('SELECT * FROM review_reports WHERE id = ?').get(key) as Row | undefined;
    if (key.source === 'published')
        return store.prepare("SELECT * FROM review_reports WHERE source = 'published' AND published_id = ?").get(key.published_id) as Row | undefined;
    return (key.source === 'comment'
        ? store.prepare("SELECT * FROM review_reports WHERE source = 'comment' AND post_id = ? AND comment_id = ?")
            .get(key.post_id, key.comment_id)
        : store.prepare("SELECT * FROM review_reports WHERE source = 'line' AND post_id = ? AND line_text = ? AND line_nth = ?")
            .get(key.post_id, key.line_text, key.line_nth)) as Row | undefined;
}

/** A report as a curator is told it: `viewer` is their contributor's id. */
function toDecision(store: DatabaseSync, row: Row, viewer: number): Decision {
    const approval = row.approval === null ? null : JSON.parse(row.approval) as Approval;
    const contributor = (id: number) => {
        const found = store.prepare('SELECT id, name FROM contributors WHERE id = ?').get(id) as {id: number, name: string};
        return {id: found.id, name: found.name};
    };
    const earlier = JSON.parse(row.earlier) as Earlier[];
    const corrections = JSON.parse(row.corrections) as Corrections & {group?: {by?: number}};
    const {by: mover, ...group} = corrections.group ?? {};
    if (corrections.group) corrections.group = group as GroupCorrection;
    return {
        id: row.id, post_id: row.post_id, source: row.source, comment_id: row.comment_id, line_text: row.line_text,
        line_nth: row.line_nth, published_id: row.published_id, published_day: row.published_day, version: row.version, status: row.status, note: row.note,
        corrections, ...(mover !== undefined && {moved_by: contributor(mover)}), approval,
        changed_by: contributor(row.changed_by), changed_at: row.changed_at,
        approved: approval && {by: contributor(approval.by), at: approval.at},
        gone: row.comment_id !== null && missingComments(store, row.post_id!).has(row.comment_id),
        stale: approval !== null && approval.wordings.some(w => !isCurrentWording(store, row.post_id!, w)),
        can_undo: row.changed_by === viewer && earlier.at(-1)?.by === viewer,
        ...(row.source === 'published' && {said: saidOf(store, row)}),
    };
}

/** The decisions about reports of these posts, whatever day they were made on (154). */
export function decisionsFor(store: DatabaseSync, postIds: readonly string[], viewer: number): Decision[] {
    const of = store.prepare('SELECT * FROM review_reports WHERE post_id = ? ORDER BY rowid');
    return postIds.flatMap(id => (of.all(id) as Row[]).map(row => toDecision(store, row, viewer)));
}

/**
 * What the source of a published report said of each thing a curator corrected, when that
 * correction was made, and of the rest at the latest change. So a note added after the source
 * fixed its own entry doesn't hide that an older correction still overrides the fix. Its text is
 * as it was at the oldest correction that stands, since any of them may rest on it.
 */
function saidOf(store: DatabaseSync, {id}: Row): ReaderSaid {
    const changes = (store.prepare('SELECT change, reader_said FROM review_changes WHERE report_id = ? ORDER BY version').all(id) as
        {change: string, reader_said: string}[]).map(row => ({
        change: JSON.parse(row.change) as {place?: unknown, time?: unknown, animals?: unknown, group?: unknown, undo_of?: number},
        said: JSON.parse(row.reader_said) as ReaderSaid,
    }));
    // The changes not undone: an undo takes back the latest.
    const kept: typeof changes = [];
    for (const made of changes) {
        if (made.change.undo_of !== undefined) kept.pop();
        else kept.push(made);
    }
    const latest = changes.at(-1)!.said;
    /** The change that set the correction of a field that stands, if one does. */
    const setBy = (field: 'place' | 'time' | 'animals' | 'group') => {
        const last = kept.findLast(made => made.change[field] !== undefined);
        return last && last.change[field] !== null ? last : undefined;
    };
    const [place, time, animals, group] = [setBy('place'), setBy('time'), setBy('animals'), setBy('group')];
    const oldest = kept.find(made => made === place || made === time || made === animals || made === group);
    return {...latest, places: (place?.said ?? latest).places, time: (time?.said ?? latest).time,
        animals: (animals?.said ?? latest).animals, text_hash: (oldest?.said ?? latest).text_hash!};
}

/**
 * The decisions about these published reports, whatever day they were made on, and any about a
 * report last shown on this day, which its source may have withdrawn or moved since (160).
 */
export function publishedDecisions(store: DatabaseSync, day: string, ids: readonly string[], viewer: number): Decision[] {
    const of = store.prepare("SELECT * FROM review_reports WHERE source = 'published' AND published_id = ?");
    const onDay = store.prepare("SELECT * FROM review_reports WHERE source = 'published' AND published_day = ? ORDER BY rowid").all(day) as Row[];
    const rows = new Map([...onDay, ...ids.flatMap(id => of.all(id) as Row[])].map(row => [row.id, row]));
    return [...rows.values()].map(row => toDecision(store, row, viewer));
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
    const {report: key, base_version, change, reader_said, day} = request;
    let row = rowFor(store, key);
    if (row && row.version !== base_version) throw new Conflict('version', toDecision(store, row, by));
    if (!row) {
        if (typeof key === 'string' || base_version !== 0) throw new Unacceptable(404, 'no such report');
        if (key.source !== 'published' && !hasReport(store, key.post_id, key)) throw new Unacceptable(404, 'no such report on that post');
    }
    const part = row ?? key as ReportKey;
    const postId = part.source === 'published' ? null : part.post_id!;
    if (part.source === 'published') checkPublished(part.published_id!, request);

    const earlier: Earlier[] = row ? JSON.parse(row.earlier) : [];
    const before: State = row
        ? {status: row.status, note: row.note, corrections: JSON.parse(row.corrections) as Corrections,
            approval: row.approval === null ? null : JSON.parse(row.approval) as Approval}
        : {status: 'waiting', note: null, corrections: {}, approval: null};
    let next: State, record: {status?: Status, note?: string | null, place?: ReturnType<typeof loggedPlace>,
        undo_of?: number} & Omit<CorrectionChange, 'place'>;
    if (change.undo) {
        const last = earlier.at(-1);
        if (!row || row.changed_by !== by || !last || last.by !== by)
            throw new Conflict('undo', row ? toDecision(store, row, by) : null);
        earlier.pop();
        // A state kept before there were corrections has none.
        next = {status: last.status, note: last.note, corrections: last.corrections ?? {}, approval: last.approval};
        record = {status: next.status, note: next.note, place: loggedPlace(next.corrections.place, reader_said.places),
            undo_of: row.version};
        for (const field of ['time', 'animals', 'group'] as const) {
            if (next.corrections[field] || before.corrections[field]) Object.assign(record, {[field]: next.corrections[field] ?? null});
        }
    } else {
        if (change.time) checkTime(postId === null ? undefined : postFirstSeenAt(store, postId), change.time, Date.parse(at) / 1000, [day!, ...reader_said.time ? [dayOf(reader_said.time.at)] : []]);
        if (change.group) checkGroup(row, key, change.group);
        next = {...before};
        const approve = () => ({...approvalOf(store, postId!, row, key, next.corrections, request.approval!, by), by, at});
        if (change.note !== undefined) next.note = change.note;
        if (change.status !== undefined) {
            next.status = change.status;
            next.approval = change.status === 'approved' ? approve() : null;
        }
        const fields = correctionsIn(change);
        // A move withdraws an approval, and so does a correction that leaves it with no time or place.
        let withdrawn = false;
        if (fields.length) {
            next.corrections = {...before.corrections};
            for (const field of fields) {
                // Who moved a report, and when, is kept with the move: a later note is another
                // curator's, and moves are replayed in the order they were made (159).
                if (change[field]) Object.assign(next.corrections, {[field]: field === 'group' ? {...change.group, by, at} : change[field]});
                else delete next.corrections[field];
            }
            if (before.approval) {
                // An approval that stands is recorded again with the correction (154). One whose
                // words have changed counts as waiting already, and is not made again by a
                // correction; nor can one be without a time and a place, or of a report whose group,
                // and so maybe its animals, have changed (159). Each is let go, so that no approval
                // kept says other than the report's.
                const stands = before.approval.wordings.every(w => isCurrentWording(store, postId!, w));
                if (stands && !request.approval) throw new Unacceptable(422, 'a correction of an approved report says what is approved');
                const reading = stands && change.group === undefined ? correctedReading(request.approval!.reading, next.corrections) : null;
                if (reading?.time && reading.place) next.approval = approve();
                else {
                    [next.status, next.approval] = ['waiting', null];
                    // Not where its words had changed: that is nothing the curator decided.
                    withdrawn = stands;
                }
            }
        }
        record = {...(change.status !== undefined && {status: change.status}), ...(withdrawn && {status: next.status}),
            ...(change.note !== undefined && {note: change.note}),
            ...(change.place !== undefined && {place: loggedPlace(change.place, reader_said.places)}),
            ...(change.time !== undefined && {time: change.time}), ...(change.animals !== undefined && {animals: change.animals}),
            ...(change.group !== undefined && {group: change.group})};
        earlier.push({...before, by});
        earlier.splice(0, earlier.length - MAX_EARLIER);
    }

    const version = (row?.version ?? 0) + 1;
    const id = row?.id ?? randomUUID();
    if (row) {
        store.prepare(`UPDATE review_reports SET version = ?, status = ?, note = ?, corrections = ?, approval = ?, earlier = ?,
                published_day = ?, changed_by = ?, changed_at = ? WHERE id = ?`)
            .run(version, next.status, next.note, JSON.stringify(next.corrections), next.approval && JSON.stringify(next.approval),
                JSON.stringify(earlier), row.source === 'published' ? day! : null, by, at, id);
    } else {
        const k = key as ReportKey;
        const published = k.source === 'published';
        store.prepare(`INSERT INTO review_reports (id, post_id, source, comment_id, line_text, line_nth, published_id, published_day,
                version, status, note, corrections, approval, earlier, changed_by, changed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(id, published ? null : k.post_id, k.source, k.source === 'comment' ? k.comment_id : null,
                k.source === 'line' ? k.line_text : null, k.source === 'line' ? k.line_nth : null,
                published ? k.published_id : null, published ? day! : null, version, next.status, next.note, JSON.stringify(next.corrections),
                next.approval && JSON.stringify(next.approval), JSON.stringify(earlier), by, at);
    }
    logChange(store, id, version, by, at, record, reader_said);
    row = rowFor(store, id)!;
    return toDecision(store, row, by);
}

const PACIFIC = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'});
/** The day a time is of on Washington's clock, "2026-11-12". */
const dayOf = (at: number) => PACIFIC.format(at * 1000);

/**
 * A time stays on the day the report is shown on: another day isn't offered. `postSeen` is when
 * the report's post was first seen, null where there is no such post, and undefined for a
 * published report, which is on none.
 */
function checkTime(postSeen: string | null | undefined, {at}: TimeCorrection, now: number, days: readonly string[]): void {
    if (days.some(d => d !== dayOf(at))) throw new Unacceptable(400, 'send a time on the day the report is shown');
    if (postSeen === null) throw new Unacceptable(404, 'no such post');
    if (at > now + CLOCK_S || (postSeen !== undefined && at < Date.parse(postSeen) / 1000 - TIME_BEFORE_POST_S))
        throw new Unacceptable(400, 'send a time near the post’s');
}

/** What a curator can't change of a published report (160). */
function checkPublished(id: string, {change, day, reader_said}: ChangeRequest): void {
    // A published report is on the map whatever is decided here, so none can be said to be withheld.
    if (change.status !== undefined) throw new Unacceptable(422, 'a published report’s status can’t be decided yet');
    if (isBout(id) && (change.place || change.time)) throw new Unacceptable(422, 'a hydrophone bout’s place and time can’t be corrected');
    if (day === undefined) throw bad('the day a published report is shown on');
    if (reader_said.text_hash === undefined) throw bad('reader_said.text_hash');
}

/** A report isn't said to be with, or apart from, itself. */
function checkGroup(row: Row | undefined, key: string | ReportKey, group: GroupCorrection): void {
    const k = row ?? key as ReportKey;
    // As the page's address names them (`addressId`, review-day.ts).
    const own = k.source === 'published' ? k.published_id!
        : k.source === 'comment' ? `facebook:${k.comment_id}`
        : `facebook:line:${textHash(`facebook:${k.post_id}:${k.line_nth}:${k.line_text}`)}`;
    if (group.with.includes(own) || group.not_with.includes(own)) throw bad('a correction of the group');
}

/** What the history says of a correction of the place: where it put the report, in no words. */
function loggedPlace(c: PlaceCorrection | null | undefined, offered: readonly SaidPlace[]) {
    if (!c) return null;
    if (c.kind === 'none') return {kind: c.kind};
    if (c.kind === 'dragged') return {kind: c.kind, lon: c.lon, lat: c.lat, radius_m: c.radius_m,
        ...(c.area_set && {area_set: c.area_set}), reason: c.reason};
    const {name, lon, lat} = c.place;
    // Which of the reader's places it is, by name too: two can be at one point.
    const index = offered.findIndex(p => p.name === name && Math.abs(p.lon - lon) < 1e-4 && Math.abs(p.lat - lat) < 1e-4);
    // A chosen place's area is logged only where the curator set it: reader_said has its own.
    return {kind: c.kind, name, offered: index < 0 ? null : index, lon, lat, ...(c.radius_m !== undefined && {radius_m: c.radius_m})};
}

/**
 * The approval to keep, with the corrections in place of what was read (154). Refused
 * unless it then says a time and a place, a moved point has its reason (152), and every wording
 * is current.
 */
function approvalOf(store: DatabaseSync, postId: string, row: Row | undefined, key: string | ReportKey, corrections: Corrections,
    given: GivenApproval, viewer: number): Omit<Approval, 'by' | 'at'> {
    const moved = corrections.place;
    if (moved?.kind === 'dragged' && moved.reason === null) throw new Unacceptable(422, 'a moved point needs a reason');
    const reading = correctedReading(given.reading, corrections);
    if (!reading.time || !reading.place) throw new Unacceptable(422, 'an approval needs a time and a place');
    const part = row ? {source: row.source, comment_id: row.comment_id, line_text: row.line_text, line_nth: row.line_nth}
        : key as ReportKey;
    const own = given.wordings.some(w => part.source === 'comment'
        ? w.kind === 'comment' && 'comment_id' in part && w.id === part.comment_id
        : w.kind === 'line' && 'line_text' in part && w.text === part.line_text && w.id === String(part.line_nth));
    if (!own) throw new Unacceptable(422, 'an approval names the report\'s own wording');
    if (!given.wordings.every(w => isCurrentWording(store, postId, w)))
        throw new Conflict('wording', row ? toDecision(store, row, viewer) : null);
    return {format: 1, wordings: given.wordings, release: given.release, reading};
}

function logChange(store: DatabaseSync, id: string, version: number, by: number, at: string,
    record: object, reader: ReaderSaid): void {
    store.prepare('INSERT INTO review_changes (report_id, version, changed_by, changed_at, change, reader_said) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, version, by, at, JSON.stringify(record), JSON.stringify(reader));
}

/**
 * Erases, from every approval held, the words of a comment that has been missing from its
 * post for a week, and the name of its author where the report was theirs (154). Run hourly.
 * A comment seen again before then is forgotten about. No change of a curator's is made or
 * undone, so there is no new version.
 */
export function sweepMissingWords(store: DatabaseSync, now = new Date()): void {
    store.exec('BEGIN IMMEDIATE');
    try {
        const rows = store.prepare("SELECT * FROM review_reports WHERE source != 'published' AND (approval IS NOT NULL OR earlier != '[]' OR missing != '{}')")
            .all() as Row[];
        const update = store.prepare('UPDATE review_reports SET approval = ?, earlier = ?, missing = ? WHERE id = ?');
        for (const row of rows) {
            const approval = row.approval === null ? null : JSON.parse(row.approval) as Approval;
            const earlier = JSON.parse(row.earlier) as Earlier[];
            const held = new Set([approval, ...earlier.map(e => e.approval)]
                .flatMap(a => a?.wordings.flatMap(w => w.kind === 'comment' && w.text !== null ? [w.id] : []) ?? []));
            const gone = held.size ? missingComments(store, row.post_id!) : new Map<string, string>();
            const since = JSON.parse(row.missing) as Record<string, string>;
            // One seen since it was found missing has come back and gone again: its week starts over.
            const missing = Object.fromEntries([...held].filter(id => gone.has(id))
                .map(id => [id, since[id] && gone.get(id)! <= since[id] ? since[id] : isoMicros(now)]));
            const due = new Set(Object.keys(missing).filter(id => now.getTime() - Date.parse(missing[id]!) >= ERASE_AFTER_MS));
            for (const id of due) delete missing[id];
            const erase = (a: Approval | null): Approval | null => a && {...a,
                wordings: a.wordings.map(w => w.kind === 'comment' && due.has(w.id) ? {...w, text: null} : w),
                reading: row.comment_id !== null && due.has(row.comment_id) ? {...a.reading, credit: null} : a.reading};
            const after = [approval === null ? null : JSON.stringify(erase(approval)),
                JSON.stringify(earlier.map(e => ({...e, approval: erase(e.approval)}))), JSON.stringify(missing)] as const;
            if (after[0] !== row.approval || after[1] !== row.earlier || after[2] !== row.missing) update.run(...after, row.id);
        }
        store.exec('COMMIT');
    } catch (error) {
        store.exec('ROLLBACK');
        throw error;
    }
}
