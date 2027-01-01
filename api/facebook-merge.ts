/**
 * Keeps what a sent Facebook post says, merged over every send of the same post (decision
 * 117, bd salish-i1a.3.5): 006-facebook-posts.sql has the tables and what each column means,
 * and 007 adds whether a comment's time is exact.
 *
 * What members wrote is published only once a curator approves it, and until then only
 * curators may see it. So postsSeenOn and postSummaries (a post's first line only), which
 * give text back, are for GET /api/review/posts and /api/review/post-list, which answer
 * curators alone, and wordingsOf (with wordingContext, which gives no words) is for
 * api/export-corrections.ts, which an operator runs on the machine; a send is told only counts. The
 * questions the review's store asks (api/review-store.ts) answer yes or no, or ids.
 * facebook-merge.test.ts checks that no other code names the tables or calls them.
 *
 * The result doesn't depend on the order sends are merged in, nor change when one is merged
 * twice, because each column is the least or the greatest of what the sends gave it, or
 * never changes (a post's group, a comment's post and the comment it answers). So two
 * people may send at once, and rows collected elsewhere can be merged in later (the demo's,
 * bd salish-i1a.3.31): what is merged carries when it was first and last seen, which for a
 * single send are the same moment.
 *
 * One thing merging can't undo is a send that was read wrongly, since the wrong lines were
 * seen as late as the right ones. When the reader is fixed, delete the post's row, which
 * takes the rest with it, and merge its kept sends again (merge-kept-facebook-sends.ts).
 */

import type { DatabaseSync } from 'node:sqlite';

import { Temporal } from 'temporal-polyfill/implementation';

import { OBSERVATION_TIME_ZONE } from '../src/constants.ts';
import { currentWording, isGone, type Seen, type SeenComment, type SeenLine, type SeenPost } from '../src/facebook-merged-post.ts';
import type { PostSummary } from '../src/facebook-post-list.ts';
import { textHash } from '../src/review-correction.ts';
import type { FacebookPost } from './facebook-post.ts';
import { isoMicros } from './sightings.ts';

// The shape is the site's, which reads reports from it (src/facebook-reports.ts).
export type { SeenComment, SeenLine, SeenPost };

/** What a send added, for its sender. */
export type Added = {new_lines: number, new_comments: number, changed_comments: number};

/** What one send saw, at the moment the bookmarklet took the post. */
export function seenOnce(read: FacebookPost, address: {group: string, post: string}, takenAt: Date): SeenPost {
    const at = isoMicros(takenAt);
    const seen: Seen = {firstSeenAt: at, lastSeenAt: at};
    // Which text a "See more" cuts short isn't known, so all of this send's may be.
    const cutShort = read.cutShort > 0;
    const count = new Map<string, number>();
    return {
        ...seen, postId: address.post, groupId: address.group, media: read.media,
        linesSeenAt: cutShort ? null : at,
        // Under any other sort Facebook leaves comments out, without a button to say so.
        commentsSeenAt: read.collapsed === 0 && /^all comments$/i.test(read.sort ?? '') ? at : null,
        lines: read.lines.map((text, position) => {
            const nth = count.get(text) ?? 0;
            count.set(text, nth + 1);
            return {...seen, text, nth, position};
        }),
        comments: read.comments.map((c, position) => ({
            ...seen, id: c.id, replyTo: c.replyTo, replyToName: c.replyToName ?? '', author: c.author, position,
            postedAt: isoMicros(new Date(c.at * 1000)), exact: c.exact, ago: c.exact ? '' : c.ago, media: c.media,
            texts: [{...seen, text: c.text, cutShort}],
        })),
    };
}

const FIRST = 'first_seen_at = min(first_seen_at, excluded.first_seen_at)';
const LAST = 'last_seen_at = max(last_seen_at, excluded.last_seen_at)';
/**
 * A column as the latest send gave it. Between two seen last at the same moment, the greater
 * value, so that the order they are merged in doesn't matter.
 */
const latest = (column: string) => `${column} = CASE WHEN (excluded.last_seen_at, excluded.${column}) > (last_seen_at, ${column})
    THEN excluded.${column} ELSE ${column} END`;
/** The later of two times, either of which may be missing. */
const later = (column: string) => `${column} = nullif(max(coalesce(${column}, ''), coalesce(excluded.${column}, '')), '')`;
/**
 * posted_at, exact or ago, the three together: an exact time if any send gave one (the
 * earlier, should two differ), or else as the earliest send gave them.
 */
const bestTime = (column: string) => `${column} = CASE WHEN
    (1 - excluded.exact, iif(excluded.exact, '', excluded.first_seen_at), excluded.posted_at, excluded.ago) < (1 - exact, iif(exact, '', first_seen_at), posted_at, ago)
    THEN excluded.${column} ELSE ${column} END`;

/** Merge a post into the store. The caller holds the transaction. */
export function mergePost(store: DatabaseSync, post: SeenPost): Added {
    const added: Added = {new_lines: 0, new_comments: 0, changed_comments: 0};

    store.prepare(`INSERT INTO facebook_posts (post_id, group_id, media, first_seen_at, last_seen_at, lines_seen_at, comments_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (post_id) DO UPDATE SET ${latest('media')}, ${FIRST}, ${LAST},
            ${later('lines_seen_at')}, ${later('comments_seen_at')}`)
        .run(post.postId, post.groupId, JSON.stringify(post.media), post.firstSeenAt, post.lastSeenAt, post.linesSeenAt, post.commentsSeenAt);

    const hasLine = store.prepare('SELECT 1 FROM facebook_lines WHERE post_id = ? AND text = ? AND nth = ?');
    const putLine = store.prepare(`INSERT INTO facebook_lines (post_id, text, nth, position, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (post_id, text, nth) DO UPDATE SET ${latest('position')}, ${FIRST}, ${LAST}`);
    for (const l of post.lines) {
        if (!hasLine.get(post.postId, l.text, l.nth)) added.new_lines++;
        putLine.run(post.postId, l.text, l.nth, l.position, l.firstSeenAt, l.lastSeenAt);
    }

    const hasComment = store.prepare('SELECT 1 FROM facebook_comments WHERE comment_id = ?');
    const putComment = store.prepare(`INSERT INTO facebook_comments (comment_id, post_id, reply_to, reply_to_name, author, position,
            posted_at, exact, ago, media, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (comment_id) DO UPDATE SET reply_to_name = max(reply_to_name, excluded.reply_to_name),
            ${latest('author')}, ${latest('position')}, ${latest('media')},
            ${bestTime('posted_at')}, ${bestTime('exact')}, ${bestTime('ago')}, ${FIRST}, ${LAST}`);
    const hasText = store.prepare('SELECT 1 FROM facebook_comment_texts WHERE comment_id = ? AND text = ?');
    const putText = store.prepare(`INSERT INTO facebook_comment_texts (comment_id, text, cut_short, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (comment_id, text) DO UPDATE SET cut_short = min(cut_short, excluded.cut_short), ${FIRST}, ${LAST}`);
    for (const c of post.comments) {
        const known = hasComment.get(c.id) !== undefined;
        if (!known) added.new_comments++;
        else if (c.texts.some(t => !t.cutShort && !hasText.get(c.id, t.text))) added.changed_comments++;
        putComment.run(c.id, post.postId, c.replyTo, c.replyToName, c.author, c.position, c.postedAt, c.exact ? 1 : 0, c.ago,
            JSON.stringify(c.media), c.firstSeenAt, c.lastSeenAt);
        for (const t of c.texts) putText.run(c.id, t.text, t.cutShort ? 1 : 0, t.firstSeenAt, t.lastSeenAt);
    }
    return added;
}

/**
 * Seen in the latest send that would have carried it, or in one since. No allowance for a
 * sender's clock: an approval must not rest on words a send has already shown to be gone.
 */
const seenInLatest = (lastSeenAt: string, wholeAt: string | null | undefined) => !wholeAt || lastSeenAt >= wholeAt;

/** When a post was first seen, or null when the store has no such post. */
export function postFirstSeenAt(store: DatabaseSync, postId: string): string | null {
    const post = store.prepare('SELECT first_seen_at FROM facebook_posts WHERE post_id = ?').get(postId) as {first_seen_at: string} | undefined;
    return post?.first_seen_at ?? null;
}

/** Whether the post has this comment, or this line, at all. */
export function hasReport(store: DatabaseSync, postId: string,
    part: {source: 'comment', comment_id: string} | {source: 'line', line_text: string, line_nth: number}): boolean {
    return part.source === 'comment'
        ? store.prepare('SELECT 1 FROM facebook_comments WHERE post_id = ? AND comment_id = ?').get(postId, part.comment_id) !== undefined
        : store.prepare('SELECT 1 FROM facebook_lines WHERE post_id = ? AND text = ? AND nth = ?')
            .get(postId, part.line_text, part.line_nth) !== undefined;
}

/**
 * Whether a wording is the one its comment or line has now, compared by its text (154): an
 * edit later reverted leaves the old text current again. A comment or a line missing from
 * the latest send that had every one of them has no current wording.
 */
export function isCurrentWording(store: DatabaseSync, postId: string,
    wording: {kind: 'comment' | 'line' | 'title', id: string, text: string | null}): boolean {
    const {kind, id, text} = wording;
    if (text === null) return false;
    const post = store.prepare('SELECT lines_seen_at, comments_seen_at FROM facebook_posts WHERE post_id = ?').get(postId) as
        {lines_seen_at: string | null, comments_seen_at: string | null} | undefined;
    if (kind !== 'comment') {
        const line = store.prepare('SELECT last_seen_at FROM facebook_lines WHERE post_id = ? AND text = ? AND nth = ?')
            .get(postId, text, Number(id)) as {last_seen_at: string} | undefined;
        return !!line && seenInLatest(line.last_seen_at, post?.lines_seen_at);
    }
    const comment = store.prepare('SELECT last_seen_at FROM facebook_comments WHERE post_id = ? AND comment_id = ?')
        .get(postId, id) as {last_seen_at: string} | undefined;
    if (!comment || !seenInLatest(comment.last_seen_at, post?.comments_seen_at)) return false;
    const texts = (store.prepare('SELECT text, cut_short, first_seen_at, last_seen_at FROM facebook_comment_texts WHERE comment_id = ?')
        .all(id) as {text: string, cut_short: number, first_seen_at: string, last_seen_at: string}[])
        .map(t => ({text: t.text, cutShort: t.cut_short === 1, firstSeenAt: t.first_seen_at, lastSeenAt: t.last_seen_at}));
    return currentWording({texts})?.text === text;
}

/**
 * A post's comments that are missing from it, as the page shows them (with the allowance for
 * a sender's clock), each by id with when it was last seen. A later send may have them again.
 */
export function missingComments(store: DatabaseSync, postId: string): Map<string, string> {
    const post = store.prepare('SELECT comments_seen_at FROM facebook_posts WHERE post_id = ?').get(postId) as
        {comments_seen_at: string | null} | undefined;
    const comments = store.prepare('SELECT comment_id, last_seen_at FROM facebook_comments WHERE post_id = ?')
        .all(postId) as {comment_id: string, last_seen_at: string}[];
    return new Map(comments.filter(c => isGone(c.last_seen_at, post?.comments_seen_at ?? null)).map(c => [c.comment_id, c.last_seen_at]));
}

/**
 * The text of each of these wordings of a post, a wording being named by its comment's id or
 * its line's place among identical lines, and its text's hash. A comment missing from the post,
 * or a line gone from it, is `gone` and gives no text; nor does one the store doesn't hold.
 */
export function wordingsOf(store: DatabaseSync, postId: string,
    wordings: readonly {kind: 'comment' | 'line' | 'title', id: string, hash: string}[]): {text: string | null, gone: boolean}[] {
    const post = store.prepare('SELECT lines_seen_at FROM facebook_posts WHERE post_id = ?').get(postId) as
        {lines_seen_at: string | null} | undefined;
    const missing = missingComments(store, postId);
    const texts = store.prepare(`SELECT t.text FROM facebook_comment_texts t JOIN facebook_comments c USING (comment_id)
        WHERE c.post_id = ? AND c.comment_id = ?`);
    const lines = store.prepare('SELECT text, last_seen_at FROM facebook_lines WHERE post_id = ? AND nth = ?');
    return wordings.map(({kind, id, hash}) => {
        if (kind === 'comment') {
            if (missing.has(id)) return {text: null, gone: true};
            const found = (texts.all(postId, id) as {text: string}[]).find(t => textHash(t.text) === hash);
            return {text: found?.text ?? null, gone: false};
        }
        const line = (lines.all(postId, Number(id)) as {text: string, last_seen_at: string}[]).find(l => textHash(l.text) === hash);
        const gone = !!line && isGone(line.last_seen_at, post?.lines_seen_at ?? null);
        return {text: gone ? null : line?.text ?? null, gone};
    });
}

/**
 * Where a wording stands in its post, as last sent: its order among the lines, or among the
 * comments, and for a comment which one it answers and when it was posted. Nothing of it names
 * anyone or holds a word of theirs; undefined where the store doesn't hold it.
 */
export function wordingContext(store: DatabaseSync, postId: string,
    {kind, id, hash}: {kind: 'comment' | 'line' | 'title', id: string, hash: string}) {
    if (kind === 'comment') {
        const found = store.prepare('SELECT reply_to, posted_at, exact, position FROM facebook_comments WHERE post_id = ? AND comment_id = ?')
            .get(postId, id);
        return found && {reply_to: found['reply_to'], posted_at: found['posted_at'], exact: found['exact'] === 1, position: found['position']};
    }
    const found = store.prepare('SELECT text, position FROM facebook_lines WHERE post_id = ? AND nth = ?').all(postId, Number(id))
        .find(l => textHash(l['text'] as string) === hash);
    return found && {position: found['position']};
}

/**
 * The posts with a line, a comment or a comment's wording first seen on `day`, a Pacific
 * date: an observer who edits an earlier report into a later one has a new report, and an
 * edit replaces an approved report (decision 152). Each post comes whole, with what was first seen on
 * other days too, and with lines and comments that have since gone from it: compare their
 * lastSeenAt with the post's linesSeenAt and commentsSeenAt to tell.
 *
 * Posts are in the order first seen, lines and comments in position order, and a comment's
 * wordings in an order that puts the current one last: the one seen last, but one that may
 * have been cut short only if there is no whole one.
 */
export function postsSeenOn(store: DatabaseSync, day: Temporal.PlainDate): SeenPost[] {
    const midnight = (date: Temporal.PlainDate) =>
        isoMicros(new Date(date.toZonedDateTime(OBSERVATION_TIME_ZONE).epochMilliseconds));
    const posts = store.prepare(`SELECT * FROM facebook_posts WHERE post_id IN (
            SELECT post_id FROM facebook_lines WHERE first_seen_at >= :from AND first_seen_at < :to
            UNION SELECT post_id FROM facebook_comments WHERE first_seen_at >= :from AND first_seen_at < :to
            UNION SELECT c.post_id FROM facebook_comment_texts t JOIN facebook_comments c USING (comment_id)
                WHERE t.first_seen_at >= :from AND t.first_seen_at < :to)
        ORDER BY first_seen_at, post_id`)
        .all({from: midnight(day), to: midnight(day.add({days: 1}))}) as Record<string, string | null>[];

    const lines = store.prepare('SELECT * FROM facebook_lines WHERE post_id = ? ORDER BY position, first_seen_at, text, nth');
    const comments = store.prepare('SELECT * FROM facebook_comments WHERE post_id = ? ORDER BY position, first_seen_at, comment_id');
    const texts = store.prepare('SELECT * FROM facebook_comment_texts WHERE comment_id = ? ORDER BY cut_short DESC, last_seen_at, text');
    const seen = (row: Record<string, unknown>): Seen =>
        ({firstSeenAt: row['first_seen_at'] as string, lastSeenAt: row['last_seen_at'] as string});

    return posts.map(p => ({
        ...seen(p), postId: p['post_id']!, groupId: p['group_id']!, media: JSON.parse(p['media']!) as string[],
        linesSeenAt: p['lines_seen_at']!, commentsSeenAt: p['comments_seen_at']!,
        lines: lines.all(p['post_id']!).map(l => ({
            ...seen(l), text: l['text'] as string, nth: l['nth'] as number, position: l['position'] as number,
        })),
        comments: comments.all(p['post_id']!).map(c => ({
            ...seen(c), id: c['comment_id'] as string, replyTo: c['reply_to'] as string | null,
            replyToName: c['reply_to_name'] as string, author: c['author'] as string, position: c['position'] as number,
            postedAt: c['posted_at'] as string, exact: c['exact'] === 1, ago: c['ago'] as string,
            media: JSON.parse(c['media'] as string) as string[],
            texts: texts.all(c['comment_id'] as string).map(t => ({
                ...seen(t), text: t['text'] as string, cutShort: t['cut_short'] === 1,
            })),
        })),
    }));
}

/**
 * Every post sent, with its first line, how many comments are kept, and when it was last sent
 * and by whom: for finding the posts to send again (bd salish-i1a.3.35). The sender is the
 * one whose send took the post at last_seen_at, so a post brought over from the trial site,
 * whose senders weren't kept, has none until it is sent again.
 */
export function postSummaries(store: DatabaseSync): PostSummary[] {
    const posts = store.prepare(`SELECT p.*, u.contributor_id, c.name,
            (SELECT count(*) FROM facebook_comments WHERE post_id = p.post_id) AS comments
        FROM facebook_posts p
        LEFT JOIN users u ON u.id = (SELECT s.user_id FROM facebook_sends s
            WHERE s.post_id = p.post_id AND s.error IS NULL AND min(s.captured_at, s.received_at) = p.last_seen_at
            ORDER BY s.id DESC LIMIT 1)
        LEFT JOIN contributors c ON c.id = u.contributor_id
        ORDER BY p.first_seen_at, p.post_id`).all() as {
            post_id: string, group_id: string, first_seen_at: string, last_seen_at: string, lines_seen_at: string | null,
            comments_seen_at: string | null, contributor_id: number | null, name: string | null, comments: number}[];
    // A line reworded within isGone's allowance for clocks leaves both wordings standing: the one seen last is current.
    const lines = store.prepare('SELECT text, first_seen_at, last_seen_at FROM facebook_lines WHERE post_id = ? ORDER BY position, last_seen_at DESC, text, nth');
    return posts.map(p => {
        const first = (lines.all(p.post_id) as {text: string, first_seen_at: string, last_seen_at: string}[])
            .find(l => !isGone(l.last_seen_at, p.lines_seen_at));
        return {
            post_id: p.post_id, group_id: p.group_id,
            first_line: first ? {text: first.text, first_seen_at: first.first_seen_at} : null,
            comments: p.comments, first_sent_at: p.first_seen_at, last_sent_at: p.last_seen_at, complete_at: p.comments_seen_at,
            sent_by: p.contributor_id === null ? null : {id: p.contributor_id, name: p.name!},
        };
    });
}
