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

import { clockTime, readClock, type ClockRead } from './clock-time.ts';
import { OBSERVATION_TIME_ZONE } from './constants.ts';
import { classifyPost, mentionOf, staffTimes, standingTexts, REPORT_KINDS, type RowKind } from './facebook-classify.ts';
import { contextFor, ownNames, postLabels, type Borrowed } from './facebook-context.ts';
import { CLOCK_ALLOWANCE, currentWording, isGone, type SeenComment, type SeenPost } from './facebook-merged-post.ts';
import { isPersonName, loneName, nameMasker, namedIn } from './facebook-names.ts';
import type { Row } from './facebook-rows.ts';
import { foldedReplies, threadFor } from './facebook-thread.ts';
import type { PostTitle } from './facebook-title.ts';
import type { Found } from './place-finder.ts';
import { readSighting, type Reading } from './sighting-text.ts';

/** A function from a text to the places it names: placeFinder's (place-finder.ts). */
export type Finder = (text: string) => Found[];

export type ReportTime = {
    /** Epoch seconds. */
    at: number,
    /** The end of a range ("0636-0653"). */
    until: number | null,
    /**
     * `text`: the report's own words. `reply`: the observer's reply to it. Those two are when
     * the animals were seen. `posted`: when the comment was posted, from Facebook or from
     * Orca Network's staff reply giving the time; it is no sighting time.
     */
    from: 'text' | 'reply' | 'posted',
    /** The clock time, on the 24-hour clock ("14:05"), or null for Facebook's own time. */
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
    /** For a line: one seen later stands where it did, so this may be its old wording. */
    possiblyReworded: boolean,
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
    /** The observer's replies under it that are part of it rather than reports of their own (foldedReplies). */
    folded: {key: string, text: string, read: string, offset: number}[],
    /**
     * Every wording the reading rests on, the report's own first: the replies folded into it,
     * those that gave it a place, time, heading or animals, the staff's reply giving its time,
     * the lines or comment its animals are borrowed from, and the post's title. An approval
     * names these (decision 154).
     */
    restsOn: RestsOn[],
};

/**
 * A comment's wording, by the comment's id, or a line's, by its place among identical lines.
 * `post_id` is the line's or title's post when it is another than the report's own: a report a
 * curator moved there borrows from it (decision 154).
 */
export type RestsOn = {kind: 'comment' | 'line' | 'title', id: string, text: string, post_id?: string};

/** A place a reply names; its spans are into `reply.read`, the reply's text as it was read. */
export type ReplyPlace = Found & {reply: {key: string, read: string}};

/** A line or comment that is no report of its own, and why: a curator can see what was left out. */
export type LeftOut = {
    key: string,
    row: 'line' | 'comment' | 'reply',
    /** `folded` is part of the report it answers; `deleted` is a comment no longer on the post. */
    kind: RowKind | 'folded' | 'deleted',
    replyTo: string | null,
    author: string | null,
    text: string,
    /** For a folded reply, the key of the report it joined. */
    into: string | null,
};

export type PostReports = {
    title: PostTitle | null,
    /** The day the post is about: its title's, or else the Pacific day it was first seen. */
    date: string,
    reports: Report[],
    others: LeftOut[],
    /** What the post lends a report that names no animals: its lines' animals, the lines naming them, and its title. */
    lends: {labels: string[], lines: RestsOn[], title: RestsOn | null},
};

/** The standing texts among some merged posts, for reportsOf. */
export function standingTextsOf(posts: readonly SeenPost[]): Set<string> {
    return standingTexts(posts.flatMap(p => [
        ...p.lines.map(l => ({postId: p.postId, text: l.text})),
        ...p.comments.map(c => ({postId: p.postId, text: currentWording(c)?.text ?? ''})),
    ]));
}

export { currentWording };

const epoch = (iso: string) => Date.parse(iso) / 1000;

/**
 * Comments in position order, but a reply never before what it answers: a reply the latest
 * send didn't carry keeps an older position, which may now be above it. The replies of its
 * thread that followed it move with it, so that an answer stays after its question.
 */
function inOrder(comments: readonly SeenComment[]): SeenComment[] {
    const out = [...comments].sort((a, b) => a.position - b.position || a.postedAt.localeCompare(b.postedAt) || a.id.localeCompare(b.id));
    for (const reply of out.filter(c => c.replyTo)) {
        const from = out.indexOf(reply);
        const inThread = (c: SeenComment) => c.id === reply.replyTo || c.replyTo === reply.replyTo;
        const head = out.findIndex(c => c.id === reply.replyTo);
        const name = reply.replyToName;
        let after = head;
        if (name && name !== reply.author && !out.slice(0, from).some(c => inThread(c) && c.author === name))
            after = Math.max(head, out.findIndex(c => inThread(c) && c.author === name));
        if (after <= from) continue;
        const moved = out.slice(from, after).filter(c => c === reply || c.replyTo === reply.replyTo);
        const anchor = out[after]!;
        for (const c of moved) out.splice(out.indexOf(c), 1);
        out.splice(out.indexOf(anchor) + 1, 0, ...moved);
    }
    return out;
}

/** A row with what reading a post needs beyond the rules' own. */
type PostRow = Row<Found> & {read: string, offset: number, cutShort: boolean, full: Reading, comment: SeenComment | null,
    /** For a line, when it was first seen (epoch seconds): it was written by then. */
    writtenBy?: number};

/**
 * The post's title, the day it is about, its reports, and the lines and comments that are
 * none: the post's own lines first, then comments and replies, each in position order.
 * `standing` is standingTextsOf the posts at hand.
 */
export function reportsOf(post: SeenPost, finder: Finder, standing: ReadonlySet<string> = new Set()): PostReports {
    const authors = post.comments.flatMap(c => [c.author, c.replyToName]).filter(Boolean);
    // Names are kept from the place finder: the people in the thread, and lines that are only
    // a name, from the start; those a credit line or a thanks names once rows have their kinds.
    const known = [...new Set(authors)].filter(a => isPersonName(a, finder))
        .concat(post.lines.flatMap(l => loneName(l.text, finder) ?? []));
    let mask = nameMasker(known);
    const find = (text: string) => finder(mask(text));

    const row = (base: Pick<Row, 'key' | 'kind' | 'text' | 'author' | 'commentId' | 'replyTo' | 'gone' | 'firstSeen' | 'seq'>,
        cutShort: boolean, comment: SeenComment | null): PostRow => {
        const read = comment ? mentionOf(base.text, authors).rest : base.text;
        const full = readSighting(read);
        return {
            ...base, cutShort, comment, read, offset: base.text.length - read.length,
            clock: clockTime(read), full, reading: full, places: find(read),
        };
    };
    // Lines at one position are an old wording and its rewording; the one seen last comes first.
    const lines = [...post.lines]
        .sort((a, b) => a.position - b.position || b.lastSeenAt.localeCompare(a.lastSeenAt) || a.text.localeCompare(b.text))
        .map((l, i): PostRow => ({...row({key: `${post.postId}:${l.nth}:${l.text}`, kind: 'line', text: l.text, author: null, commentId: null,
            replyTo: null, gone: isGone(l.lastSeenAt, post.linesSeenAt), firstSeen: epoch(l.firstSeenAt), seq: i}, false, null), writtenBy: epoch(l.firstSeenAt)}));
    const comments = inOrder(post.comments)
        .map((c, i) => {
            const wording = currentWording(c);
            return row({key: c.id, kind: c.replyTo ? 'reply' : 'comment', text: wording?.text ?? '', author: c.author, commentId: c.id,
                replyTo: c.replyTo, gone: isGone(c.lastSeenAt, post.commentsSeenAt), firstSeen: epoch(c.firstSeenAt), seq: lines.length + i}, wording?.cutShort ?? false, c);
        });
    // A thread is read in the order its rows were first seen, but what a reply answers may have
    // been seen after it (Facebook folds earlier replies away): it is then read just after that.
    for (const [i, r] of comments.entries()) {
        const name = r.comment!.replyToName;
        if (!r.replyTo || !name || name === r.author) continue;
        const answered = comments.slice(0, i).filter(q => q.replyTo === r.replyTo && q.author === name);
        if (answered.length) r.firstSeen = Math.max(r.firstSeen, Math.min(...answered.map(q => q.firstSeen)));
    }
    // A comment gone from the post has been deleted: it is no report, and adds nothing to one.
    const rows = [...lines, ...comments.filter(c => !c.gone)];

    // A title written some way parseTitle doesn't know must not hide the day's reports.
    const first = classifyPost(rows, standing, {untitled: true});
    const named = namedIn(rows.filter(r => !r.gone), first.kinds, finder);
    if (named.length) {
        mask = nameMasker([...known, ...named]);
        for (const r of rows) r.places = find(r.read);
    }
    // Again, so that a name no longer read as a place can't make a row a report.
    const {title, kinds} = named.length ? classifyPost(rows, standing, {untitled: true}) : first;
    const date = title?.date ?? pacificDay(epoch(post.firstSeenAt));

    const reports = new Set(rows.filter(r => REPORT_KINDS.has(kinds.get(r.key) as RowKind)).map(r => r.key));
    const questions = new Map<string, string>();
    const parts = foldedReplies(rows, kinds, reports, questions);
    const joined = new Map([...parts].flatMap(([into, replies]) => replies.map(r => [r.key, into] as const)));
    // The keys of the rows that gave each report something, for what it rests on.
    const gave = new Map<string, Set<string>>();
    const threads = threadFor(rows, kinds, reports, gave);
    const context = contextFor(rows, standing, reports, threads);
    const staffReplies = new Map<string, string>();
    const staff = staffTimes(rows, r => (r as PostRow).comment?.replyToName || undefined, staffReplies);

    const byKey = new Map(rows.map(r => [r.key, r]));
    // Which row each place was found in, for the places a thread adds.
    const foundIn = new Map(rows.flatMap(r => r.places.map(p => [p, r] as const)));
    const time = (r: PostRow): ReportTime | null => {
        const clocked = (from: ReportTime['from'], when: When): ReportTime =>
            ({...when, from, clock: clockOf(when), exact: true});
        const own = readClock(r.read);
        if (own) return clocked('text', r.comment ? beforePosting(own, r.comment, date) : onTheTitleDay(own, r.writtenBy!, date));
        const source = byKey.get(threads.get(r.key)?.clockFrom ?? '') as PostRow | undefined;
        const theirs = source && readClock(source.read);
        if (theirs) return clocked('reply', nearReport(theirs, r.comment!, source.comment!, date));
        if (!r.comment) return null;
        // Facebook's exact time is when it was posted; the staff's reply says no more than that.
        const given = r.comment.exact ? null : readClock(staff.get(r.key) ?? '');
        if (given) return clocked('posted', beforePosting(given, r.comment, date));
        return {at: epoch(r.comment.postedAt), until: null, from: 'posted', clock: null, exact: r.comment.exact};
    };
    const lineNth = new Map<string, number>(post.lines.map(l => [`${post.postId}:${l.nth}:${l.text}`, l.nth] as const));
    const titleRow = title ? lines.filter(r => !r.gone).sort((a, b) => a.seq - b.seq)[0] : undefined;
    const rests = (r: PostRow, borrowed: Borrowed | null, folded: readonly PostRow[], timed: ReportTime | null): RestsOn[] => {
        const out = new Map<string, RestsOn>();
        const add = (kind: RestsOn['kind'], row: PostRow) => {
            const id = row.commentId ?? String(lineNth.get(row.key));
            // By the row's key: a line's place among identical lines is 0 for nearly every line.
            if (!out.has(row.key)) out.set(row.key, {kind: row.commentId === null ? kind : 'comment', id, text: row.text});
        };
        add('line', r);
        for (const f of folded) {
            add('line', f);
            const question = questions.get(f.key);
            if (question) add('line', byKey.get(question) as PostRow);
        }
        const fromThread = (key: string) => { for (const k of gave.get(key) ?? []) add('line', byKey.get(k) as PostRow); };
        fromThread(r.key);
        // The staff's reply counts only where its time is the one taken.
        const staffKey = staffReplies.get(r.key);
        if (timed?.from === 'posted' && timed.clock && staffKey) add('line', byKey.get(staffKey) as PostRow);
        const parent = r.replyTo ? rows.find(p => p.commentId !== null && p.commentId === r.replyTo) : undefined;
        if (borrowed?.from === 'comment') {
            if (parent) add('line', parent);
        } else if (borrowed?.from === 'reply') {
            // A reply takes what its parent's thread named only under a parent of its own that names nothing.
            if (parent) add('line', parent);
            fromThread(parent?.key ?? r.key);
        } else if (borrowed?.from === 'post') {
            for (const l of lines) if (!l.gone && !standing.has(l.text) && ownNames(l).some(n => borrowed.labels.includes(n.label))) add('line', l);
        }
        if (titleRow) add('title', titleRow);
        return [...out.values()];
    };
    // A line with a later one where it stood.
    const reworded = new Set(post.lines.filter(l => post.lines.some(o => o.position === l.position && o.lastSeenAt > l.lastSeenAt))
        .map(l => `${post.postId}:${l.nth}:${l.text}`));

    const labels = postLabels(rows, standing);
    const namingLines = lines.filter(l => !l.gone && !standing.has(l.text) && ownNames(l).some(n => labels.includes(n.label)));
    const wordingOf = (kind: 'line' | 'title', r: PostRow): RestsOn => ({kind, id: String(lineNth.get(r.key)), text: r.text});

    // Deleted comments are not among `rows`; put each back in its place for the list of what was left out.
    const everything = [...lines, ...comments];
    return {
        title,
        date,
        lends: {labels, lines: namingLines.map(l => wordingOf('line', l)), title: titleRow ? wordingOf('title', titleRow) : null},
        others: everything.filter(r => joined.has(r.key) || !reports.has(r.key) || (r.comment && r.gone)).map(r => ({
            key: r.key, row: r.kind, replyTo: r.replyTo, author: r.author, text: r.text,
            kind: r.comment && r.gone ? 'deleted' as const : joined.has(r.key) ? 'folded' as const : kinds.get(r.key)!,
            into: joined.get(r.key) ?? null,
        })),
        reports: rows.filter(r => reports.has(r.key) && !joined.has(r.key)).map(r => {
            const gain = threads.get(r.key);
            const timed = time(r), borrowed = context.get(r.key) ?? null;
            const folded = (parts.get(r.key) ?? []) as PostRow[];
            return {
                key: r.key, row: r.kind, replyTo: r.replyTo, author: r.author, text: r.text, cutShort: r.cutShort,
                possiblyReworded: reworded.has(r.key),
                read: r.read, offset: r.offset, time: timed, reading: r.full, borrowed,
                restsOn: rests(r, borrowed, folded, timed),
                places: [...r.places],
                thread: gain ? {
                    clock: gain.clock, direction: gain.direction, animals: gain.animals, from: gain.from,
                    places: gain.places.map(p => {
                        const src = foundIn.get(p)!;
                        return {...p, reply: {key: src.key, read: src.read}};
                    }),
                } : null,
                folded: folded.map(f => ({key: f.key, text: f.text, read: f.read, offset: f.offset})),
            };
        }),
    };
}

type When = {at: number, until: number | null};

const zoned = (at: number) => Temporal.Instant.fromEpochMilliseconds(at * 1000).toZonedDateTimeISO(OBSERVATION_TIME_ZONE);
const pacificDay = (at: number) => zoned(at).toPlainDate().toString();
const hhmm = (at: number) => zoned(at).toPlainTime().toString({smallestUnit: 'minute'});
const clockOf = ({at, until}: When) => until === null ? hhmm(at) : `${hhmm(at)}–${hhmm(until)}`;

/** A clock time, or a range of them, on a day in the Salish Sea's time zone, as epoch seconds; `shift` moves it by hours. */
function onDay(date: string, {clock}: ClockRead, shift = 0): When {
    // The shift is of the clock, not of elapsed time: on the day the clocks change, 13:15 is not twelve hours after 01:15.
    const at = (time: string) => Temporal.PlainDateTime.from(`${date}T${time}`).add({hours: shift})
        .toZonedDateTime(OBSERVATION_TIME_ZONE).epochMilliseconds / 1000;
    const [start, end] = clock.split('–');
    return {at: at(start!), until: end ? at(end) : null};
}

/** The moments a clock time may mean on some days: with no half of the day given, either half. */
function moments(read: ClockRead, days: readonly string[]): When[] {
    const other = Number(read.clock.slice(0, 2)) < 12 ? 12 : -12;
    return days.flatMap(day => (read.eitherHalf ? [0, other] : [0]).map(shift => onDay(day, read, shift)));
}

const daysAround = (at: number, ...offsets: number[]) => offsets.map(days => zoned(at).toPlainDate().add({days}).toString());

/** Whether a posted time is counted back from so long ago that its day is unsure. */
const coarse = (c: SeenComment) => !c.exact && /day|week|month|year/i.test(c.ago);

const latestBy = (bound: number, among: readonly When[]) =>
    among.filter(w => w.at <= bound).sort((a, b) => b.at - a.at)[0];

/**
 * The time a comment's words mean: the latest moment that matches the clock and is not after
 * the comment was posted, give or take a sender's clock. Where Facebook says only that it was
 * posted days ago, that bound says little: the post's own day is tried first, and of the two
 * halves of it the one nearer midday.
 */
function beforePosting(read: ClockRead, comment: SeenComment, date: string): When {
    const posted = epoch(comment.postedAt);
    const bound = posted + CLOCK_ALLOWANCE;
    const midday = onDay(date, {clock: '12:00', eitherHalf: false}).at;
    const onTheDay = () => moments(read, [date]).filter(w => w.at <= bound).sort((a, b) => Math.abs(a.at - midday) - Math.abs(b.at - midday))[0];
    return (coarse(comment) ? onTheDay() : undefined)
        ?? latestBy(bound, moments(read, daysAround(posted, -1, 0)))
        ?? onDay(date, read);
}

/**
 * The time a line of the post means: on the post's own day, the latest moment that matches
 * the clock and is not after the line was first seen, which may be long after it was written.
 * So with no half of the day given, a time in the night is not taken: of "10:30" seen late
 * in the evening, the morning is meant.
 */
function onTheTitleDay(read: ClockRead, writtenBy: number, date: string): When {
    const daytime = (w: When) => { const hour = zoned(w.at).hour; return hour >= 6 && hour < 21; };
    return latestBy(writtenBy + CLOCK_ALLOWANCE, moments(read, [date]).filter(w => !read.eitherHalf || daytime(w)))
        ?? onDay(date, read);
}

/**
 * The time an observer's answer gives their report: of the moments that match the clock and
 * are not after the answer was posted, the nearest to when the report was. An answer to
 * "what time was this?" may come next day.
 */
function nearReport(read: ClockRead, report: SeenComment, answer: SeenComment, date: string): When {
    const posted = epoch(report.postedAt);
    const days = coarse(report) ? [date] : daysAround(posted, -1, 0, 1);
    return moments(read, days).filter(w => coarse(answer) || w.at <= epoch(answer.postedAt) + CLOCK_ALLOWANCE)
        .sort((a, b) => Math.abs(a.at - posted) - Math.abs(b.at - posted))[0]
        ?? onDay(date, read);
}
