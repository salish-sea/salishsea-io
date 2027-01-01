/**
 * A curator's decision about a report (decisions 152 and 154): what the API keeps and the
 * review page sends, and the pure rules the page shows them by. The API imports the types.
 */

import { inObservationZone, observedDate } from './constants.ts';
import { correctedReading, textHash } from './review-correction.ts';
import type { ReportTime, RestsOn } from './facebook-reports.ts';
import { reportEntity, reportIdentifiers, reportPlaces } from './review-occurrence.ts';
import type { PlaceView, ReviewRow } from './review-day.ts';

export type Status = 'waiting' | 'approved' | 'withheld' | 'not_sighting';
/** How a report shows: its status, or that its comment has gone from Facebook. */
export type Standing = Status | 'gone';

/** A wording an approval rests on. Its text is null once its comment has been missing for a week (154). */
export type Wording = Omit<RestsOn, 'text'> & {text: string | null};

/** A place whole (154), with a ferry route's line. */
export type ReadingPlace = {name: string, lon: number, lat: number, line?: [number, number][], radiusKm: number | null,
    kind: string | null, role: string | null,
    /** A point a curator put by hand, whose name, kind and role are the page's to word. */
    byHand?: true};

/** Why a curator moved a point by hand (152). */
export const REASONS = {text: 'the text says so', context: 'the reports around it', knowledge: 'what I know'} as const;
export type Reason = keyof typeof REASONS;

/** The sizes a curator's menu offers for the area round a place, in metres. */
export const AREAS_M = [500, 1500, 3000, 5000] as const;

/**
 * A curator's correction of a report's place: one of the reader's places, none, or a point
 * dragged on the map, whose reason is null until they give it. A chosen place is kept whole,
 * and `radius_m` beside it is the area the curator set in place of its own. A dragged point
 * has `area_set` when the curator chose its area from the menu rather than leaving the default.
 */
export type PlaceCorrection =
    {kind: 'place', place: ReadingPlace, radius_m?: number}
    | {kind: 'none'}
    | {kind: 'dragged', lon: number, lat: number, radius_m: number, area_set?: true, reason: Reason | null};

/** A curator's time for a report, in epoch seconds; `about` when it is only roughly known. */
export type TimeCorrection = {at: number, about: boolean};
/** What a curator typed for a report's animals, and what the site's reader makes of it. */
export type AnimalsCorrection = {text: string, identifiers: string[], entity: string | null};
/**
 * A curator's move of a report (159), by the ids the page's address uses (`addressId`): it is of
 * the same animals as the reports in `with`, none for a group of its own, and not of those in
 * `not_with`, which it was listed with. `at` is when it was made, set by the API: moves are
 * replayed in that order.
 */
export type GroupCorrection = {with: string[], not_with: string[], at?: string};

export type Corrections = {place?: PlaceCorrection, time?: TimeCorrection, animals?: AnimalsCorrection, group?: GroupCorrection};

/** A place as the page shows it, as it is kept: without what is worked out from where it is. */
export const readingPlace = (place: PlaceView): ReadingPlace => ({name: place.name, lon: place.lon, lat: place.lat,
    ...(place.line && {line: place.line}), radiusKm: place.radiusKm, kind: place.kind, role: place.role});

/** The reader's reading a curator saw when approving, with their correction of its place. */
export type Reading = {
    time: {at: number, until: number | null, from: ReportTime['from'] | 'curator' | 'source', exact: boolean} | null,
    place: ReadingPlace | null,
    animals: string[],
    heading: string | null,
    behaviour: string[],
    /** Who would be credited: the commenter's name, null for a line of the post. */
    credit: string | null,
};

/** `by` (a contributor's id) and `at` are the approval's own, which a later note or undo doesn't change. */
export type Approval = {format: 1, wordings: Wording[], reading: Reading, release: string, by: number, at: string};
/** An approval as a page sends it: the reader's own reading, to which the API applies the corrections it stores. */
export type GivenApproval = Omit<Approval, 'format' | 'by' | 'at'>;

/** Which report: its comment's id, a line's own text, or for a published one its id on the site (160). */
export type ReportKey =
    {post_id: string, source: 'comment', comment_id: string}
    | {post_id: string, source: 'line', line_text: string, line_nth: number}
    | {source: 'published', published_id: string};

export type Decision = {
    id: string,
    /** Null for a published report, and so is all that says which part of a post a report is. */
    post_id: string | null,
    source: 'comment' | 'line' | 'published',
    comment_id: string | null,
    line_text: string | null,
    line_nth: number | null,
    /** A published report's id on the site, and the day it was shown on when last changed here. */
    published_id: string | null,
    published_day: string | null,
    version: number,
    status: Status,
    note: string | null,
    corrections: Corrections,
    /** Who moved it to the group its corrections say. */
    moved_by?: {id: number, name: string},
    approval: Approval | null,
    changed_by: {id: number, name: string},
    changed_at: string,
    /** Who approved it and when, while approved. */
    approved: {by: {id: number, name: string}, at: string} | null,
    /** Its comment is missing from the post, though a later send may have it again. */
    gone: boolean,
    /** Approved, but a wording it rests on is no longer the current one. */
    stale: boolean,
    /** The person asking made the latest change and may undo it. */
    can_undo: boolean,
    /**
     * For a published report, what its source said of each thing corrected when it was corrected,
     * and of the rest when the latest change was made (160).
     */
    said?: ReaderSaid,
};

/** Corrections to make; null puts what was read back. */
export type CorrectionChange = {[K in keyof Corrections]?: Exclude<Corrections[K], undefined> | null};

export type Change = {status?: Status, note?: string | null, undo?: true} & CorrectionChange;

/**
 * A place the reader offered: its area in metres and its kind, and `chosen` on the one the
 * reader put the report at. A ferry route has its line, and `radius_m` is then the margin
 * round it. Changes kept before 2026-12-31 have no area, kind or chosen.
 */
export type SaidPlace = {name: string, lon: number, lat: number, line?: [number, number][], roles: string[],
    radius_m: number | null, kind: string | null, chosen: boolean};

/**
 * A wording the reading rests on (`Report.restsOn`), named without its words: the comment's id,
 * or the line's place among identical lines; when that wording was first seen; and its text's
 * hash (`textHash`), which tells which wording of a comment, or which line of the post, it is.
 */
export type SaidWording = {kind: RestsOn['kind'], id: string, first_seen_at: string, hash: string};

/**
 * What the reader said when a change was made: no text of a member's. `wordings` is what the
 * reading rests on, the report's own first; changes kept before 2026-12-31 have none.
 * For a published report it is what its source said: one place, chosen, the codes and the
 * scientific name of its animals, no wordings, and `text_hash`, its text's (`textHash`).
 */
export type ReaderSaid = {
    time: Reading['time'],
    places: SaidPlace[],
    animals: string[],
    wordings: SaidWording[],
    text_hash?: string,
    /** The commit of the site the page was built from; absent from older changes. */
    release?: string,
};

export type ChangeRequest = {
    report: string | ReportKey,
    base_version: number,
    change: Change,
    approval?: GivenApproval,
    reader_said: ReaderSaid,
    /** The day the report is shown on: with a time, which must be of that day, and with any change to a published report. */
    day?: string,
};

/** The table's id of the report a decision is about (review-day.ts's row ids). */
export const rowIdOf = (d: Pick<Decision, 'post_id' | 'source' | 'comment_id' | 'line_text' | 'line_nth' | 'published_id'>): string =>
    d.source === 'published' ? d.published_id! : d.source === 'comment' ? `facebook:${d.comment_id}` : `facebook:${d.post_id}:${d.line_nth}:${d.line_text}`;

/** The key the API takes for a row's report. */
export function reportKeyOf(row: ReviewRow): ReportKey {
    if (!row.facebookReport) return {source: 'published', published_id: row.id};
    const {report, postId} = row.facebookReport;
    if (report.row !== 'line') return {post_id: postId, source: 'comment', comment_id: report.key};
    // A line's key is its post's id, its place among identical lines, and its text.
    const nth = Number(report.key.slice(postId.length + 1).split(':', 1)[0]);
    return {post_id: postId, source: 'line', line_text: report.text, line_nth: nth};
}

/**
 * What the reader makes of a Facebook row, whatever a curator has corrected, with the animals
 * its post lends it in the group it is in (159).
 */
export function readerReading(row: ReviewRow): Reading {
    const {report, title} = row.facebookReport!;
    const {time} = report;
    const place = row.readerPlaces[0];
    const entity = reportEntity(report, title);
    return {
        time: time && {at: time.at, until: time.until, from: time.from, exact: time.exact},
        place: place ? readingPlace(place) : null,
        animals: [...reportIdentifiers(report), ...(entity ? [entity] : [])],
        heading: report.reading.direction ?? report.thread?.direction ?? null,
        behaviour: [...report.reading.behaviour],
        credit: report.author,
    };
}

/** The reading of a Facebook row with its corrections, as an approval keeps it. */
export const readingOf = (row: ReviewRow): Reading => correctedReading(readerReading(row), row.corrections);

/** What a published report's source says of it, whatever a curator has corrected (160). */
function sourceSaidOf({occurrence, readerPlaces}: ReviewRow): ReaderSaid {
    const {observed_at_ms, observed_until, identifiers, taxon, body} = occurrence!;
    return {
        time: {at: observed_at_ms / 1000, until: observed_until ? Date.parse(observed_until) / 1000 : null, from: 'source', exact: true},
        places: readerPlaces.map((p): SaidPlace => ({name: p.name.slice(0, 200), lon: p.lon, lat: p.lat, roles: [],
            // The API takes none wider than 100 km, which says nothing of where the animals were.
            radius_m: p.radiusKm === null || p.radiusKm > 100 ? null : Math.round(p.radiusKm * 1000) || null, kind: p.kind, chosen: true})),
        animals: [...identifiers ?? [], ...taxon.scientific_name ? [taxon.scientific_name] : []],
        wordings: [],
        // The text itself is the source's to take down.
        text_hash: textHash(body ?? ''),
    };
}

/**
 * What of a published report is published differently since a curator decided about it: its time,
 * place, animals and text. The radius of its place is left out, since for most sources it is this
 * site's own estimate (`accuracy`, docs/data-provenance.md).
 */
export function changedSince(row: ReviewRow, d: Decision | undefined): string[] {
    if (!d?.said || !row.occurrence) return [];
    const was = d.said, now = sourceSaidOf(row), [p, q] = [was.places[0], now.places[0]];
    const moved = p && q ? Math.abs(p.lon - q.lon) > 1e-5 || Math.abs(p.lat - q.lat) > 1e-5 : p !== q;
    return [...was.time?.at !== now.time!.at || was.time.until !== now.time!.until ? ['time'] : [],
        ...moved ? ['place'] : [],
        ...[...was.animals].sort().join('\n') !== [...now.animals].sort().join('\n') ? ['animals'] : [],
        ...was.text_hash !== now.text_hash ? ['text'] : []];
}

/** Whether anything a curator decided about a report stands, and has not all been undone or put back. */
export const decidedOn = (d: Decision | undefined): d is Decision =>
    !!d && (d.status !== 'waiting' || d.note !== null || Object.keys(d.corrections).length > 0);

/**
 * What the reader said of the report, with everything its post could lend it, whatever group it
 * is in; for a published report, what its source says.
 */
export function readerSaidOf(row: ReviewRow, release?: string): ReaderSaid {
    if (!row.facebookReport) return {...sourceSaidOf(row), ...(release !== undefined && {release})};
    const own = row.facebookReport.own;
    const {report} = own ?? row.facebookReport!;
    const reading = readerReading(own ? {...row, facebookReport: {...row.facebookReport!, ...own}} : row);
    const found = reportPlaces(report);
    // The places the curator is offered, the reader's choice first where it has one.
    const places = row.readerPlaces.map((p, i): SaidPlace => ({name: p.name, lon: p.lon, lat: p.lat, ...(p.line && {line: p.line}),
        roles: [...new Set(found.filter(f => f.name === p.name).flatMap(f => f.roles))],
        radius_m: p.radiusKm === null ? null : Math.round(p.radiusKm * 1000), kind: p.kind,
        chosen: i === 0 && reading.place !== null}));
    return {time: reading.time, places, animals: reading.animals, wordings: row.facebookReport!.said,
        ...(release !== undefined && {release})};
}

/** A point moved by hand with no reason yet (152). */
export const needsReason = (row: ReviewRow) => row.corrections.place?.kind === 'dragged' && row.corrections.place.reason === null;

/** Why a report can't be approved, or null (152: an approval needs a time, a place and a reason for a moved point). */
export function cannotApprove(row: ReviewRow): string | null {
    if (!row.place) return row.corrections.place ? 'It has no place, so it can’t be approved.' : 'No place was read, so it can’t be approved.';
    if (row.at === null) return 'No time was read, so it can’t be approved.';
    if (needsReason(row)) return 'Say why it moved before approving it.';
    return null;
}

/** How a report stands: an approval whose wording changed counts as waiting (154). */
export function standing(d: Decision | undefined): Standing {
    if (!d) return 'waiting';
    if (d.gone) return 'gone';
    return d.status === 'approved' && d.stale ? 'waiting' : d.status;
}

/** Whether a row shows the reading that was approved. */
export function showsReading(row: ReviewRow, approved: Reading): boolean {
    // A corrected place is the correction's, which an approval always has: rewording how it shows,
    // or a new area for points put by hand, marks nothing.
    const compared = (r: Reading) => JSON.stringify(sorted(row.corrections.place ? {...r, place: null} : r));
    return compared(approved) === compared(readingOf(row));
}

/** The reading a report stands approved with, or null. */
export const approvedReading = (d: Decision | undefined): Reading | null =>
    d?.status === 'approved' && !d.stale && d.approval ? d.approval.reading : null;

/** An approved report that the reader now reads differently from the same words (154). */
export function readDifferently(row: ReviewRow, d: Decision | undefined): boolean {
    const approved = approvedReading(d);
    return !!approved && !showsReading(row, approved);
}

// The store keeps the reading as it arrived, but not necessarily its keys' order.
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]))
        : value;

export const STATUS_WORDS: Record<Standing, string> = {
    waiting: 'waiting', approved: 'approved', withheld: 'withheld', not_sighting: 'not a sighting', gone: 'gone from Facebook',
};

/** "10:42", or "Nov 13, 10:42" on another day than `today`, both on Washington's clock. */
export function changedWhen(at: string, today: string): string {
    const when = inObservationZone(at);
    const clock = when.toPlainTime().toString({smallestUnit: 'minute'});
    if (observedDate(at).toString() === today) return clock;
    return `${when.toPlainDate().toLocaleString('en-US', {month: 'short', day: 'numeric'})}, ${clock}`;
}

const DID: Record<Status, string> = {
    waiting: 'put this back to waiting', approved: 'approved this', withheld: 'withheld this', not_sighting: 'marked this not a sighting',
};

/**
 * What to say when a change is refused because `current` is newer than what the curator saw,
 * `before` being the status the page had.
 */
export function refusal(current: Decision, before: Status, today: string): string {
    if (current.status === before) return `Not saved: ${current.changed_by.name} changed this at ${changedWhen(current.changed_at, today)}.`;
    // An approval put back by an undo is still its approver's.
    const {by, at} = current.approved ?? {by: current.changed_by, at: current.changed_at};
    return `Not saved: ${by.name} ${DID[current.status]} at ${changedWhen(at, today)}.`;
}
