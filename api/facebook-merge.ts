/**
 * Keeps what a sent Facebook post says, merged over every send of the same post (decision
 * 117, bd salish-i1a.3.5): 006-facebook-posts.sql has the tables and what each column means,
 * and 007 adds whether a comment's time is exact.
 *
 * Nothing here is visible to any user or published, so this module gives its callers counts
 * and never text. facebook-merge.test.ts checks that no other code names the tables.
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

import type { FacebookPost } from './facebook-post.ts';
import { isoMicros } from './sightings.ts';

type Seen = {firstSeenAt: string, lastSeenAt: string};

export type SeenLine = Seen & {text: string, nth: number, position: number};
export type SeenComment = Seen & {
    id: string, replyTo: string | null, replyToName: string, author: string, position: number,
    postedAt: string, exact: boolean, ago: string, media: string[],
    texts: (Seen & {text: string, cutShort: boolean})[],
};
/** A post as one send, or several, saw it. Every time is isoMicros's, whose text sorts by time. */
export type SeenPost = Seen & {
    postId: string, groupId: string, media: string[],
    linesSeenAt: string | null, commentsSeenAt: string | null,
    lines: SeenLine[], comments: SeenComment[],
};

/** What a send added, for its sender. */
export type Added = {new_lines: number, new_comments: number, changed_comments: number};

/** What one send saw, at the moment the bookmarklet took the post. */
export function seenOnce(read: FacebookPost, address: {group: string, post: string}, takenAt: Date): SeenPost {
    const at = isoMicros(takenAt);
    const seen = {firstSeenAt: at, lastSeenAt: at};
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
