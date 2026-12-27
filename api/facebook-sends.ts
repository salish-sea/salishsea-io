/**
 * Posts sent from a Facebook group (decision 117, bd salish-i1a.3.3): a sender clicks the
 * bookmarklet on the day's post, and the window it opens on salishsea.io sends the post's
 * HTML here. Only a contributor marked as a sender may send (005-facebook-sends.sql), and
 * only a post of a group we read.
 *
 * Each send is read at once (facebook-post.ts), so the sender learns in the window whether
 * it worked: a post that can't be read answers 422, and the first such send in a day also
 * files an issue through the feedback notifier, since Facebook has probably changed its
 * markup and every send will fail until the reader is fixed.
 *
 * The HTML is kept as a gzipped file in a directory of its own, so that a fixed reader can
 * be run over recent sends again: a week for a send that was read, a month for one that
 * couldn't be, since that is the one a fix is for, and never more than MAX_KEPT_BYTES in
 * all. Not in the store: a busy post is 700 KB, and the build copies the whole store every
 * five minutes, while Litestream keeps its pages for 30 days. A file also holds what the
 * store needn't: the sender's own name in Facebook's page around the post. What the
 * post says is kept in the store, visible to no user (117, facebook-merge.ts).
 */

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzip as gunzipCallback, gzip as gzipCallback } from 'node:zlib';

import { mergePost, seenOnce, type Added } from './facebook-merge.ts';
import { eraseDeleted } from './review-store.ts';
import { NotOnePost, permalinkAddress, postAddress, readFacebookPost, UnreadablePost, type FacebookPost } from './facebook-post.ts';
import { isoMicros, Refused } from './sightings.ts';
import type { Me } from './users.ts';

const gzip = promisify(gzipCallback);
const gunzip = promisify(gunzipCallback);

/** The groups whose posts we read: the Orca Network Community Group, with Orca Network's agreement (117). */
export const READ_GROUPS: ReadonlySet<string> = new Set(['564701038927716']);

/**
 * The largest request body, as it arrives. The window sends the post gzipped, as the
 * bookmarklet packed it; a plain JSON body, from a window opened before that, has the same
 * limit.
 */
export const MAX_SEND_BYTES = 2 * 1024 * 1024;
/**
 * The largest a gzipped body may be once unzipped, so that a small body can't fill memory.
 * A long post's HTML is several times its gzipped size, and one was refused at 2 MB.
 */
export const MAX_UNZIPPED_SEND_BYTES = 16 * 1024 * 1024;

const DAY_MS = 86_400_000;
export const KEEP_READ_MS = 7 * DAY_MS;
export const KEEP_UNREADABLE_MS = 30 * DAY_MS;
/** At most this much HTML in all, gzipped: about 2,000 sends. The volume had 985 MB free on 2026-11-16. */
export const MAX_KEPT_BYTES = 200 * 1024 * 1024;

/**
 * How far the time the bookmarklet took the post, by the sender's clock, may be from when
 * it arrives. Ten minutes allows for a sender who has to sign in first, or a clock that is
 * a few minutes out; beyond that, Facebook's "2 hours ago" would be counted from a moment
 * we can't trust, so the sender is asked to send again.
 */
const CAPTURED_WITHIN_MS = 10 * 60_000;

/** The name an unreadable send is reported under, in the feedback table; the issue doesn't show it. */
const REPORTER = 'SalishSea.io write API';

export type SendInput = {html: string, url: string, capturedAt: Date, timeZone?: string | null};

export type SendAnswer =
    | {status: 201, body: {send_id: number, post_id: string, lines: number, comments: number, collapsed: number, sort: string | null} & Added}
    | {status: 422, body: {send_id: number, error: string}};

/**
 * What the window sent: {html, url, sent_at}, sent_at being when the bookmarklet took the
 * post, and time_zone, the browser's, which a window opened before 2026-12-23 doesn't send.
 */
export function parseSend(body: Record<string, unknown>, receivedAt: Date): SendInput {
    const {html, url, sent_at: sentAt, time_zone: zone} = body;
    if (typeof html !== 'string' || !html || typeof url !== 'string' || !url || typeof sentAt !== 'string')
        throw new Refused(400, 'send {html, url, sent_at}');
    if (url.length > 2000) throw new Refused(400, 'the address is too long');
    const capturedAt = new Date(sentAt);
    if (Number.isNaN(capturedAt.getTime())) throw new Refused(400, 'sent_at is not a time');
    const early = receivedAt.getTime() - capturedAt.getTime();
    if (early > CAPTURED_WITHIN_MS) throw new Refused(400, 'this post was taken from Facebook more than ten minutes ago: send it again');
    if (early < -CAPTURED_WITHIN_MS) throw new Refused(400, 'sent_at is in the future: check the clock of the computer that sent it');
    return {html, url, capturedAt, timeZone: typeof zone === 'string' && isTimeZone(zone) ? zone : null};
}

function isTimeZone(name: string): boolean {
    try {
        new Intl.DateTimeFormat('en-US', {timeZone: name});
        return true;
    } catch {
        return false;
    }
}

/**
 * Read a send, keep its HTML, record it, and merge what it says into the post's earlier sends. Refuses a post of a group we don't read, and a
 * readable post whose id it can't tell; keeps an unreadable one whose group it can tell.
 */
export async function receiveSend(store: DatabaseSync, dir: string, who: Me, input: SendInput,
    receivedAt: Date): Promise<SendAnswer> {
    // "2 hours ago" counts back from when the post was taken, by the sender's clock; a
    // clock that is a little fast must not date comments in the future.
    const takenAt = Math.min(input.capturedAt.getTime(), receivedAt.getTime());
    let read: FacebookPost | null = null;
    let error: string | null = null;
    try {
        read = readFacebookPost(input.html, Math.floor(takenAt / 1000), input.timeZone ?? undefined);
    } catch (e) {
        if (e instanceof NotOnePost) throw new Refused(400, 'this page shows more than one post: open the post itself, and send it again');
        if (!(e instanceof UnreadablePost)) throw e;
        error = e.message;
    }

    // The comments' permalinks say which post this is better than the page's address,
    // which is the feed when the post was opened over it, and may name the group by a
    // chosen name rather than its number. The address is the fallback, and must agree.
    // A post that can't be read still has permalinks, read from its text.
    const fromUrl = postAddress(input.url);
    const fromPermalinks = read ? read.address : permalinkAddress(input.html);
    if (fromPermalinks && fromUrl && fromPermalinks.post !== fromUrl.post)
        throw new Refused(400, 'the page\'s address names a different post from its comments');
    const group = fromPermalinks?.group ?? fromUrl?.group ?? groupIn(input.url);
    const postId = fromPermalinks?.post ?? fromUrl?.post ?? null;
    if (!group || !READ_GROUPS.has(group))
        throw new Refused(400, 'SalishSea.io reads only the Orca Network Community Group, from the post\'s own page');
    if (read && !postId) throw new Refused(400, 'open the post on its own page, and send it again');
    // Over the feed, the bookmarklet takes the post's dialog; without one it took the whole
    // feed, whose lines are every post's.
    if (!fromUrl && !/^\s*<\w+[^>]*\brole="dialog"/.test(input.html))
        throw new Refused(400, 'open the post on its own page, and send it again');

    const html = Buffer.from(input.html, 'utf8');
    const file = `${receivedAt.toISOString().replace(/[-:]|\.\d+/g, '')}-${postId ?? 'unknown'}-${read ? 'read' : 'unreadable'}-${randomUUID().slice(0, 8)}.html.gz`;
    // Written whole and then renamed, so a file is either all there or not at all; a file
    // whose row never lands is deleted with the others by its age.
    await mkdir(dir, {recursive: true});
    const temporary = path.join(dir, `${file}.tmp`);
    await writeFile(temporary, await gzip(html));
    await rename(temporary, path.join(dir, file));

    // The row, and whether this is the day's first report of an unreadable send, together:
    // with nothing awaited between them, two sends at once can't each leave it to the other.
    let id: number;
    let added: Added | null = null;
    store.exec('BEGIN IMMEDIATE');
    try {
        const report = error !== null && !reportedSince(store, new Date(receivedAt.getTime() - DAY_MS));
        ({id} = store.prepare(`INSERT INTO facebook_sends (received_at, captured_at, user_id, url, group_id, post_id,
                html_bytes, html_sha256, file, lines, comments, error, reported, time_zone)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).get(
            isoMicros(receivedAt), isoMicros(input.capturedAt), who.user_id, input.url, group, postId,
            html.length, createHash('sha256').update(html).digest('hex'), file,
            read?.lines.length ?? null, read?.comments.length ?? null, error, report ? 1 : 0, input.timeZone ?? null) as {id: number});
        if (report) reportUnreadable(store, error!, receivedAt);
        if (read) {
            added = mergePost(store, seenOnce(read, {group, post: postId!}, new Date(takenAt)));
            eraseDeleted(store, postId!);
        }
        store.exec('COMMIT');
    } catch (e) {
        store.exec('ROLLBACK');
        throw e;
    }

    // Each write is followed by a sweep, so the cap holds however fast sends come.
    await sweepSends(dir, receivedAt).catch(e => console.error('api: sweeping sent posts:', e));

    // Not a reason to refuse the send, but if it goes on, Facebook has changed how it shows them.
    const estimated = read?.comments.filter(c => !c.exact).length;
    if (estimated) console.warn(`api: ${estimated} of ${read!.comments.length} comments in Facebook send ${id} had no exact time that could be used`);

    if (!read || !added) {
        return {status: 422, body: {send_id: id, error: `SalishSea.io couldn't read this post: ${error}. Facebook may have changed its page; we've been told.`}};
    }
    return {status: 201, body: {send_id: id, post_id: postId!, lines: read.lines.length, comments: read.comments.length,
        collapsed: read.collapsed, sort: read.sort, ...added}};
}

/** The group a page on Facebook belongs to, from /groups/<group>/…, for a page that isn't a post's. */
function groupIn(url: string): string | null {
    try {
        const u = new URL(url);
        if (!/^(www\.|web\.|m\.)?facebook\.com$/.test(u.hostname)) return null;
        return /^\/groups\/([\w.]+)(\/|$)/.exec(u.pathname)?.[1] ?? null;
    } catch {
        return null;
    }
}

/**
 * Whether an unreadable send has been reported since `since`. Known by the sends that were
 * reported, not by feedback, which anyone may write under any name, nor by every unreadable
 * send, which would let unreported ones put the next report off for ever.
 */
function reportedSince(store: DatabaseSync, since: Date): boolean {
    return store.prepare('SELECT 1 FROM facebook_sends WHERE reported = 1 AND received_at > ?').get(isoMicros(since)) !== undefined;
}

/**
 * Feedback, which the notifier files as a public GitHub issue, for the first unreadable
 * send in a day. The message carries the reader's error, which names no member.
 */
function reportUnreadable(store: DatabaseSync, error: string, now: Date): void {
    store.prepare('INSERT INTO feedback (created_at, name, message) VALUES (?, ?, ?)').run(isoMicros(now), REPORTER,
        `A post sent from Facebook couldn't be read: ${error}. Facebook has probably changed its markup, so every send ` +
        'will fail until api/facebook-post.ts is fixed (bd salish-i1a.3.4). The sends are kept on the Fly volume, under ' +
        '/data/facebook-sends, for 30 days; facebook_sends in the store lists them. Further failures today are not reported.');
}

/**
 * Read every send whose HTML is still kept again, and merge it, after a fix to the reader.
 * Merging a send twice changes nothing, so this can be run at any time; a send that can't
 * be read is left as it was.
 */
export async function mergeKeptSends(store: DatabaseSync, dir: string): Promise<{merged: number, unreadable: number, deleted: number} & Added> {
    const total = {merged: 0, unreadable: 0, deleted: 0, new_lines: 0, new_comments: 0, changed_comments: 0};
    const sends = store.prepare('SELECT file, group_id, post_id, captured_at, received_at, time_zone FROM facebook_sends ORDER BY id').all() as
        {file: string, group_id: string, post_id: string | null, captured_at: string, received_at: string, time_zone: string | null}[];
    const posts = new Set<string>();
    for (const s of sends) {
        let html: string;
        try {
            html = (await gunzip(await readFile(path.join(dir, s.file)))).toString('utf8');
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
            total.deleted++;
            continue;
        }
        const takenAt = Math.min(Date.parse(s.captured_at), Date.parse(s.received_at));
        let read: FacebookPost;
        try {
            read = readFacebookPost(html, Math.floor(takenAt / 1000), s.time_zone ?? undefined);
        } catch (e) {
            if (!(e instanceof UnreadablePost || e instanceof NotOnePost)) throw e;
            total.unreadable++;
            continue;
        }
        const post = read.address?.post ?? s.post_id;
        // A send recorded under another post or group than it now reads as wants a person to look.
        if (!post || (read.address && read.address.group !== s.group_id) || (s.post_id && post !== s.post_id)) {
            total.unreadable++;
            continue;
        }
        store.exec('BEGIN IMMEDIATE');
        try {
            const added = mergePost(store, seenOnce(read, {group: s.group_id, post}, new Date(takenAt)));
            store.exec('COMMIT');
            posts.add(post);
            total.merged++;
            for (const k of ['new_lines', 'new_comments', 'changed_comments'] as const) total[k] += added[k];
        } catch (e) {
            store.exec('ROLLBACK');
            throw e;
        }
    }
    // Once all of a post's sends are in: a comment isn't gone for being missing from some of them.
    store.exec('BEGIN IMMEDIATE');
    try {
        for (const post of posts) eraseDeleted(store, post);
        store.exec('COMMIT');
    } catch (e) {
        store.exec('ROLLBACK');
        throw e;
    }
    return total;
}

/**
 * Delete the HTML no longer kept: a read send's after KEEP_READ_MS, an unreadable one's
 * after KEEP_UNREADABLE_MS, and then the oldest until at most MAX_KEPT_BYTES remain. By the
 * files in the directory, so a file whose row never landed goes too. Returns how many it deleted.
 */
export async function sweepSends(dir: string, now = new Date(), maxBytes = MAX_KEPT_BYTES): Promise<number> {
    let names: string[];
    try {
        names = await readdir(dir);
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 0;
        throw e;
    }
    const files = [];
    for (const name of names) {
        let mtimeMs: number, size: number;
        try {
            ({mtimeMs, size} = await stat(path.join(dir, name)));
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; // renamed or deleted since the listing
            throw e;
        }
        const keep = name.endsWith('.tmp') ? 3_600_000 : name.includes('-unreadable-') ? KEEP_UNREADABLE_MS : KEEP_READ_MS;
        files.push({name, mtimeMs, size, expired: now.getTime() - mtimeMs > keep});
    }
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = files.reduce((sum, f) => sum + (f.expired ? 0 : f.size), 0);
    let deleted = 0;
    for (const f of files) {
        if (!f.expired && total <= maxBytes) continue;
        if (!f.expired) total -= f.size;
        await rm(path.join(dir, f.name), {force: true});
        deleted++;
    }
    return deleted;
}
