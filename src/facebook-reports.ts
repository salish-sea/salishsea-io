/**
 * Reads a whole Facebook post, as merged over every send of it (facebook-merged-post.ts),
 * into its sighting reports (bd salish-i1a.3.30): which lines and comments are reports, what
 * the reader of sighting text and the place finder make of each, when it was, and what it
 * borrows from its post, its thread and its observer's replies. Every place a report names is
 * kept, with its namesakes, for a curator to choose among; nothing here chooses a position.
 *
 * It runs in the browser and can run in the build, so it imports nothing from Node.
 */

import { Temporal } from 'temporal-polyfill/implementation';

import { clockTime } from './clock-time.ts';
import { OBSERVATION_TIME_ZONE } from './constants.ts';
import { classifyPost, mentionOf, staffTime, standingTexts, REPORT_KINDS, type RowKind } from './facebook-classify.ts';
import { contextFor, type Borrowed } from './facebook-context.ts';
import type { SeenComment, SeenPost, SeenWording } from './facebook-merged-post.ts';
import { loneName, maskNames, namedIn } from './facebook-names.ts';
import type { Row } from './facebook-rows.ts';
import { threadFor } from './facebook-thread.ts';
import type { PostTitle } from './facebook-title.ts';
import type { Found } from './place-finder.ts';
import { readSighting, type Reading } from './sighting-text.ts';

/** A function from a text to the places it names: placeFinder's (place-finder.ts). */
export type Finder = (text: string) => Found[];

export type ReportTime = {
    /** Epoch seconds: a clock time on the day the post's title names, or when a comment was posted. */
    at: number,
    /** The end of a range ("0636-0653"). */
    until: number | null,
    /**
     * `text`: the report's own words. `reply`: the observer's reply to it. Those two are when
     * the animals were seen. `posted`: when the comment was posted, from Orca Network's staff
     * reply giving the time, or from Facebook; it is no sighting time.
     */
    from: 'text' | 'reply' | 'posted',
    /** The clock time as read ("11:35"), or null for Facebook's own time. */
    clock: string | null,
    /** False for a time counted back from Facebook's "2 hours ago". */
    exact: boolean,
};

export type Report = {
    /** The comment's id, or for a line the post's id, the line's place among identical lines, and its text. */
    key: string,
    row: 'line' | 'comment' | 'reply',
    /** For a reply, the key of the comment at the head of its thread. */
    replyTo: string | null,
    author: string | null,
    /** The text as the post now has it. */
    text: string,
    /** Whether that wording may have been cut short by "See more". */
    cutShort: boolean,
    /** What was read: the text without the name a reply starts with, which is `text` from `offset` on. */
    read: string,
    offset: number,
    time: ReportTime | null,
    reading: Reading,
    /** The animals it means but doesn't name, and where they come from. */
    borrowed: Borrowed | null,
    /** The places its text names, in text order; each span is into `read`. */
    places: Found[],
    /** What the observer's replies add to it, each place with the reply it is from. */
    thread: {clock: string | null, direction: string | null, animals: string[], from: string[], places: ReplyPlace[]} | null,
    /** The observer's untimed replies to a question under it, which are part of it rather than reports of their own. */
    folded: {key: string, text: string, read: string, offset: number}[],
};

/** A place a reply names; its spans are into `reply.read`, the reply's text as it was read. */
export type ReplyPlace = Found & {reply: {key: string, read: string}};

/** The standing texts among some merged posts, for reportsOf. */
export function standingTextsOf(posts: readonly SeenPost[]): Set<string> {
    return standingTexts(posts.flatMap(p => [
        ...p.lines.map(l => ({postId: p.postId, text: l.text})),
        ...p.comments.map(c => ({postId: p.postId, text: currentWording(c)?.text ?? ''})),
    ]));
}

/**
 * The wording a comment has now: the one seen last, but one that may have been cut short by
 * "See more" only if there is no whole one. Between two seen last at once, the greater text,
 * as the merge breaks its ties.
 */
export function currentWording(comment: Pick<SeenComment, 'texts'>): SeenWording | undefined {
    const whole = comment.texts.filter(t => !t.cutShort);
    return (whole.length ? whole : comment.texts).reduce<SeenWording | undefined>((best, t) =>
        !best || t.lastSeenAt > best.lastSeenAt || (t.lastSeenAt === best.lastSeenAt && t.text > best.text) ? t : best, undefined);
}

/**
 * A sender's clock may be up to ten minutes slow (api/facebook-sends.ts), so a line or comment
 * only that send saw can look gone from the post until the next: it is gone only if it was last
 * seen longer than that before the latest send that would have carried it.
 */
const CLOCK_ALLOWANCE = 10 * 60;
const epoch = (iso: string) => Date.parse(iso) / 1000;
const isGone = (lastSeenAt: string, wholeAt: string | null) => wholeAt !== null && epoch(wholeAt) - epoch(lastSeenAt) > CLOCK_ALLOWANCE;

/** A row with what reading a post needs beyond the rules' own. */
type PostRow = Row<Found> & {read: string, offset: number, cutShort: boolean, full: Reading, comment: SeenComment | null};

/**
 * The post's title (null when it is not a day post, and then there are no reports) and its
 * reports: the post's own lines first, then comments and replies, each in position order.
 * `standing` is standingTextsOf the posts at hand.
 */
export function reportsOf(post: SeenPost, finder: Finder, standing: ReadonlySet<string> = new Set()): {title: PostTitle | null, reports: Report[]} {
    const authors = post.comments.flatMap(c => [c.author, c.replyToName]).filter(Boolean);
    const credited = post.lines.flatMap(l => loneName(l.text, finder) ?? []);
    const known = [...authors, ...credited];
    // Names are kept from the place finder: the people in the thread, and lines that are only
    // a name, from the start; those a credit line or a thanks names once rows have their kinds.
    const find = (text: string, names: readonly string[]) => finder(maskNames(text, names));

    const row = (base: Pick<Row, 'key' | 'kind' | 'text' | 'author' | 'commentId' | 'replyTo' | 'gone' | 'seq'>,
        cutShort: boolean, comment: SeenComment | null): PostRow => {
        const read = comment ? mentionOf(base.text, authors).rest : base.text;
        const full = readSighting(read);
        return {
            ...base, firstSeen: epoch(post.firstSeenAt), cutShort, comment, read, offset: base.text.length - read.length,
            clock: clockTime(read), full, reading: full, places: find(read, known),
        };
    };
    // Lines at one position are an old wording and its rewording; the one seen last comes first.
    const lines = [...post.lines]
        .sort((a, b) => a.position - b.position || b.lastSeenAt.localeCompare(a.lastSeenAt) || a.text.localeCompare(b.text))
        .map((l, i) => row({key: `${post.postId}:${l.nth}:${l.text}`, kind: 'line', text: l.text, author: null, commentId: null,
            replyTo: null, gone: isGone(l.lastSeenAt, post.linesSeenAt), seq: i}, false, null));
    const comments = [...post.comments]
        .sort((a, b) => a.position - b.position || a.postedAt.localeCompare(b.postedAt) || a.id.localeCompare(b.id))
        .map((c, i) => {
            const wording = currentWording(c);
            return row({key: c.id, kind: c.replyTo ? 'reply' : 'comment', text: wording?.text ?? '', author: c.author, commentId: c.id,
                replyTo: c.replyTo, gone: isGone(c.lastSeenAt, post.commentsSeenAt), seq: lines.length + i}, wording?.cutShort ?? false, c);
        });
    // A comment gone from the post has been deleted: it is no report, and adds nothing to one.
    const rows = [...lines, ...comments.filter(c => !c.gone)];

    const first = classifyPost(rows, standing);
    if (!first.title) return {title: null, reports: []};
    const named = namedIn(rows.filter(r => !r.gone), first.kinds);
    if (named.length) for (const r of rows) r.places = find(r.read, [...known, ...named]);
    // Again, so that a name no longer read as a place can't make a row a report.
    const {title, kinds} = named.length ? classifyPost(rows, standing) : first;

    const reports = new Set(rows.filter(r => REPORT_KINDS.has(kinds.get(r.key) as RowKind)).map(r => r.key));
    const threads = threadFor(rows, kinds, reports);
    const context = contextFor(rows, standing, reports, threads);
    const staffTimes = new Map<string, string>();
    for (const r of rows) {
        const clock = clockTime(staffTime(r) ?? '');
        if (clock && r.replyTo && !staffTimes.has(r.replyTo)) staffTimes.set(r.replyTo, clock);
    }

    // An observer's reply to a question under their own report ("where are you viewing from?"
    // "Across from Burfoot"), with no time of its own, is part of that report, not a second sighting.
    const byKey = new Map(rows.map(r => [r.key, r]));
    const foldedInto = new Map<string, PostRow[]>();
    const folded = new Set<string>();
    for (const r of rows) {
        if (r.kind !== 'reply' || !reports.has(r.key) || r.clock) continue;
        const parent = byKey.get(r.replyTo!);
        if (!parent || !reports.has(parent.key) || parent.author !== r.author) continue;
        const asked = rows.some(q => q.replyTo === r.replyTo && q.seq < r.seq && q.author !== r.author && kinds.get(q.key) === 'question');
        if (!asked) continue;
        folded.add(r.key);
        foldedInto.set(parent.key, [...(foldedInto.get(parent.key) ?? []), r]);
    }

    // Which row each place was found in, for the places a thread adds.
    const foundIn = new Map(rows.flatMap(r => r.places.map(p => [p, r] as const)));
    const time = (r: PostRow): ReportTime | null => {
        const fromReply = threads.get(r.key)?.clock ?? null;
        const fromStaff = r.commentId ? staffTimes.get(r.commentId) ?? null : null;
        const clock = r.clock ?? fromReply ?? fromStaff;
        if (clock) {
            const from = r.clock ? 'text' : fromReply ? 'reply' : 'posted';
            // When a comment was posted may be another day than the sightings the post is for.
            const near = from === 'posted' && r.comment!.exact ? epoch(r.comment!.postedAt) : null;
            return {...(near === null ? onDay(title!.date, clock) : nearest(near, clock)), from, clock, exact: true};
        }
        return r.comment ? {at: epoch(r.comment.postedAt), until: null, from: 'posted', clock: null, exact: r.comment.exact} : null;
    };

    return {
        title,
        reports: rows.filter(r => reports.has(r.key) && !folded.has(r.key)).map(r => {
            const gain = threads.get(r.key);
            return {
                key: r.key, row: r.kind, replyTo: r.replyTo, author: r.author, text: r.text, cutShort: r.cutShort,
                read: r.read, offset: r.offset, time: time(r), reading: r.full, borrowed: context.get(r.key) ?? null,
                places: [...r.places],
                thread: gain ? {
                    clock: gain.clock, direction: gain.direction, animals: gain.animals, from: gain.from,
                    places: gain.places.map(p => {
                        const src = foundIn.get(p)!;
                        return {...p, reply: {key: src.key, read: src.read}};
                    }),
                } : null,
                folded: (foldedInto.get(r.key) ?? []).map(f => ({key: f.key, text: f.text, read: f.read, offset: f.offset})),
            };
        }),
    };
}

/** A clock time on whichever day puts it nearest to a moment. */
function nearest(moment: number, clock: string): {at: number, until: number | null} {
    const day = Temporal.Instant.fromEpochMilliseconds(moment * 1000).toZonedDateTimeISO(OBSERVATION_TIME_ZONE).toPlainDate();
    return [-1, 0, 1].map(days => onDay(day.add({days}).toString(), clock))
        .reduce((best, t) => Math.abs(t.at - moment) < Math.abs(best.at - moment) ? t : best);
}

/** A clock time, or a range of them, on a day in the Salish Sea's time zone, as epoch seconds. */
function onDay(date: string, clock: string): {at: number, until: number | null} {
    const at = (hhmm: string) => Temporal.PlainDateTime.from(`${date}T${hhmm}`).toZonedDateTime(OBSERVATION_TIME_ZONE).epochMilliseconds / 1000;
    const [start, end] = clock.split('–');
    return {at: at(start!), until: end ? at(end) : null};
}
