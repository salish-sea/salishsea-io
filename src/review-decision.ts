/**
 * A curator's decision about a report (decisions 152 and 154): what the API keeps and the
 * review page sends, and the pure rules the page shows them by. The API imports the types.
 */

import { inObservationZone, observedDate } from './constants.ts';
import type { RestsOn } from './facebook-reports.ts';
import { reportEntity, reportIdentifiers } from './review-occurrence.ts';
import type { ReviewRow } from './review-day.ts';

export type Status = 'waiting' | 'approved' | 'withheld' | 'not_sighting' | 'gone';
/** The states a curator can choose; `gone` is the site's alone. */
export type Choice = Exclude<Status, 'gone'>;

/** A wording an approval rests on. Its text is null once its comment was deleted (154). */
export type Wording = Omit<RestsOn, 'text'> & {text: string | null};

/** The reader's reading a curator saw when approving. */
export type Reading = {
    time: {at: number, until: number | null, from: string, exact: boolean} | null,
    place: {name: string, lon: number, lat: number, radiusKm: number | null, kind: string | null, role: string | null} | null,
    animals: string[],
    heading: string | null,
    behaviour: string[],
    /** Who would be credited: the commenter's name, null for a line of the post. */
    credit: string | null,
};

export type Approval = {format: 1, wordings: Wording[], reading: Reading, release: string};

/** Which report: its comment's id, or a line's own text. */
export type ReportKey =
    {post_id: string, source: 'comment', comment_id: string}
    | {post_id: string, source: 'line', line_text: string, line_nth: number};

export type Decision = {
    id: string,
    post_id: string,
    source: 'comment' | 'line',
    comment_id: string | null,
    line_text: string | null,
    line_nth: number | null,
    version: number,
    status: Status,
    note: string | null,
    approval: Approval | null,
    /** Null when the site made the change (a deleted comment). */
    changed_by: {id: number, name: string} | null,
    changed_at: string,
    /** Approved, but a wording it rests on is no longer the current one. */
    stale: boolean,
    /** The person asking made the latest change and may undo it. */
    can_undo: boolean,
};

export type Change = {status?: Choice, note?: string | null, undo?: true};

/** What the reader said when a change was made: no text of a member's. */
export type ReaderSaid = {
    time: Reading['time'],
    places: {name: string, lon: number, lat: number, roles: string[]}[],
    animals: string[],
};

export type ChangeRequest = {
    report: string | ReportKey,
    base_version: number,
    change: Change,
    approval?: Omit<Approval, 'format'>,
    reader_said: ReaderSaid,
};

/** The table's id of the report a decision is about (review-day.ts's row ids). */
export const rowIdOf = (d: Pick<Decision, 'post_id' | 'source' | 'comment_id' | 'line_text' | 'line_nth'>): string =>
    d.source === 'comment' ? `facebook:${d.comment_id}` : `facebook:${d.post_id}:${d.line_nth}:${d.line_text}`;

/** The key the API takes for a Facebook row's report. */
export function reportKeyOf(row: ReviewRow): ReportKey {
    const {report, postId} = row.facebookReport!;
    if (report.row !== 'line') return {post_id: postId, source: 'comment', comment_id: report.key};
    // A line's key is its post's id, its place among identical lines, and its text.
    const nth = Number(report.key.slice(postId.length + 1).split(':', 1)[0]);
    return {post_id: postId, source: 'line', line_text: report.text, line_nth: nth};
}

/** The reading of a Facebook row, as an approval keeps it. */
export function readingOf(row: ReviewRow): Reading {
    const {report, title} = row.facebookReport!;
    const {time} = report;
    const place = row.place;
    const entity = reportEntity(report, title);
    return {
        time: time && {at: time.at, until: time.until, from: time.from, exact: time.exact},
        place: place && {name: place.name, lon: place.lon, lat: place.lat, radiusKm: place.radiusKm, kind: place.kind, role: place.role},
        animals: [...reportIdentifiers(report), ...(entity ? [entity] : [])],
        heading: report.reading.direction ?? report.thread?.direction ?? null,
        behaviour: [...report.reading.behaviour],
        credit: report.author,
    };
}

export function readerSaidOf(row: ReviewRow): ReaderSaid {
    const reading = readingOf(row);
    const {report} = row.facebookReport!;
    const places = [...report.places, ...report.thread?.places ?? []].flatMap(p =>
        p.unknown || p.lon == null || p.lat == null ? [] : [{name: p.name, lon: p.lon, lat: p.lat, roles: [...p.roles]}]);
    return {time: reading.time, places, animals: reading.animals};
}

/** Why a report can't be approved, or null (152: an approval needs a time and a place). */
export function cannotApprove(row: ReviewRow): string | null {
    if (!row.place) return 'No place was read, so it can’t be approved.';
    if (row.at === null) return 'No time was read, so it can’t be approved.';
    return null;
}

/** How a report stands: an approval whose wording changed counts as waiting (154). */
export function standing(d: Decision | undefined): Status {
    if (!d) return 'waiting';
    return d.status === 'approved' && d.stale ? 'waiting' : d.status;
}

/** An approved report that the reader now reads differently from the same words (154). */
export function readDifferently(row: ReviewRow, d: Decision | undefined): boolean {
    if (d?.status !== 'approved' || d.stale || !d.approval) return false;
    return JSON.stringify(sorted(d.approval.reading)) !== JSON.stringify(sorted(readingOf(row)));
}

// The store keeps the reading as it arrived, but not necessarily its keys' order.
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]))
        : value;

export const STATUS_WORDS: Record<Status, string> = {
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
    gone: 'found this gone from Facebook',
};

/**
 * What to say when a change is refused because `current` is newer than what the curator saw,
 * `before` being the status the page had.
 */
export function refusal(current: Decision, before: Status, today: string): string {
    const who = current.changed_by?.name ?? 'The site';
    const when = changedWhen(current.changed_at, today);
    return current.status === before
        ? `Not saved: ${who} changed this at ${when}.`
        : `Not saved: ${who} ${DID[current.status]} at ${when}.`;
}
