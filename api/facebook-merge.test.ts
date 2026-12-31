/**
 * Merging sends of one post, on made-up posts: real ones carry members' names.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { mergePost, seenOnce, type SeenPost } from './facebook-merge.ts';
import type { FacebookComment, FacebookPost } from './facebook-post.ts';
import { mergeKeptSends, receiveSend } from './facebook-sends.ts';
import { openStore } from './store/store.ts';
import { me, signIn } from './users.ts';

const ADDRESS = {group: '564701038927716', post: '1'};
const TITLE = 'Monday, November 16th - ORCAS (Puget Sound)';
const at = (clock: string) => new Date(`2026-11-16T${clock}:00Z`);
const stored = (clock: string) => `2026-11-16T${clock}:00.000000Z`;

const comment = (id: string, text: string, posted: string, over: Partial<FacebookComment> = {}): FacebookComment => ({
    id, text, at: at(posted).getTime() / 1000, exact: false, ago: '20 minutes ago', author: 'Pat Example',
    kind: 'comment', replyTo: null, replyToName: null, media: [], ...over,
});
const read = (lines: string[], comments: FacebookComment[], over: Partial<FacebookPost> = {}): FacebookPost =>
    ({lines: [TITLE, ...lines], comments, media: [], collapsed: 0, cutShort: 0, sort: 'All comments', address: ADDRESS, ...over});
const send = (clock: string, ...post: Parameters<typeof read>): SeenPost => seenOnce(read(...post), ADDRESS, at(clock));

let store: DatabaseSync;
beforeEach(() => { store = openStore(':memory:'); });
afterEach(() => { store.close(); });

const TABLES = {facebook_posts: 'post_id', facebook_lines: 'text, nth', facebook_comments: 'comment_id', facebook_comment_texts: 'comment_id, text'};
const dump = (db = store) => Object.fromEntries(Object.entries(TABLES).map(([t, key]) =>
    [t, db.prepare(`SELECT * FROM ${t} ORDER BY ${key}`).all().map(row => ({...row}))]));
const permutations = <T>(xs: T[]): T[][] =>
    xs.length < 2 ? [xs] : xs.flatMap((x, i) => permutations(xs.toSpliced(i, 1)).map(rest => [x, ...rest]));

describe('mergePost', () => {
    test('one send is kept whole, and the sender told what was new', () => {
        const reply = comment('102', '3-4. Including a male.', '11:45', {kind: 'reply', replyTo: '101', replyToName: 'Orca Network', media: ['https://www.facebook.com/photo/?fbid=9']});
        expect(mergePost(store, send('12:00', ['10:30 Orcas'], [comment('101', '1145 SB', '11:40'), reply])))
            .toEqual({new_lines: 2, new_comments: 2, changed_comments: 0});
        const rows = dump();
        expect(rows['facebook_posts']).toEqual([{post_id: '1', group_id: ADDRESS.group, media: '[]', first_seen_at: stored('12:00'),
            last_seen_at: stored('12:00'), lines_seen_at: stored('12:00'), comments_seen_at: stored('12:00')}]);
        expect(rows['facebook_comments']![1]).toEqual({comment_id: '102', post_id: '1', reply_to: '101', reply_to_name: 'Orca Network',
            author: 'Pat Example', position: 1, posted_at: stored('11:45'), exact: 0, ago: '20 minutes ago',
            media: '["https://www.facebook.com/photo/?fbid=9"]', first_seen_at: stored('12:00'), last_seen_at: stored('12:00')});
        expect(rows['facebook_comment_texts']![1]).toMatchObject({comment_id: '102', text: '3-4. Including a male.', cut_short: 0});
    });

    test('the same post sent again adds only what is new', () => {
        mergePost(store, send('12:00', ['10:30 Orcas'], [comment('101', '1145 SB', '11:40')]));
        expect(mergePost(store, send('12:30', ['10:30 Orcas', '12:20 Off Alki'], [comment('101', '1145 SB', '11:40'), comment('103', 'Thanks', '12:25')])))
            .toEqual({new_lines: 1, new_comments: 1, changed_comments: 0});
    });

    test('an edited comment keeps both wordings, and a reworded line leaves the old one gone', () => {
        mergePost(store, send('12:00', ['10:30 Orcas'], [comment('101', '1150 westbound at Point No Point', '11:50')]));
        expect(mergePost(store, send('12:40', ['10:30 T137s'], [comment('101', '1230 passing Kingston', '11:50')])))
            .toEqual({new_lines: 1, new_comments: 0, changed_comments: 1});
        const rows = dump();
        expect(rows['facebook_comment_texts']!.map(t => [t['text'], t['last_seen_at']])).toEqual([
            ['1150 westbound at Point No Point', stored('12:00')], ['1230 passing Kingston', stored('12:40')]]);
        const seen = rows['facebook_posts']![0]!['lines_seen_at'] as string;
        expect(rows['facebook_lines']!.filter(l => (l['last_seen_at'] as string) < seen).map(l => l['text'])).toEqual(['10:30 Orcas']);
    });

    test('a comment\'s time is the earliest send\'s, not a later "a day ago"', () => {
        const later = seenOnce(read([], [comment('101', 'x', '00:00', {ago: 'a day ago'})]), ADDRESS, new Date('2026-11-17T00:00:00Z'));
        mergePost(store, later);
        mergePost(store, send('12:00', [], [comment('101', 'x', '11:40')]));
        expect(dump()['facebook_comments']![0]).toMatchObject({posted_at: stored('11:40'), ago: '20 minutes ago', last_seen_at: '2026-11-17T00:00:00.000000Z'});
    });

    test('an exact time replaces an estimate, and no later estimate replaces it', () => {
        const time = () => { const {posted_at, exact, ago} = dump()['facebook_comments']![0]!; return [posted_at, exact, ago]; };
        mergePost(store, send('12:00', [], [comment('101', 'x', '11:40')]));
        expect(time()).toEqual([stored('11:40'), 0, '20 minutes ago']);
        mergePost(store, send('12:30', [], [comment('101', 'x', '11:39', {exact: true, ago: '50 minutes ago'})]));
        expect(time()).toEqual([stored('11:39'), 1, '']);
        mergePost(store, send('11:50', [], [comment('101', 'x', '11:30')]));
        expect(time()).toEqual([stored('11:39'), 1, '']);
    });

    test('identical lines of a post are kept apart', () => {
        mergePost(store, send('12:00', ['Orca Network', '10:30 Orcas', 'Orca Network'], []));
        expect(dump()['facebook_lines']!.filter(l => l['text'] === 'Orca Network').map(l => [l['nth'], l['position']])).toEqual([[0, 1], [1, 3]]);
    });

    test('a send with something cut short marks no line gone, and its wording gives way to a whole one', () => {
        mergePost(store, send('12:00', ['10:30 Orcas off Alki'], [comment('101', 'A long report', '11:40')]));
        expect(mergePost(store, send('12:10', ['10:30 Orcas… See more'], [comment('101', 'A long… See more', '11:40')], {cutShort: 1, collapsed: 1})))
            .toMatchObject({changed_comments: 0});
        const rows = dump();
        expect(rows['facebook_posts']![0]).toMatchObject({lines_seen_at: stored('12:00'), comments_seen_at: stored('12:00'), last_seen_at: stored('12:10')});
        expect(rows['facebook_comment_texts']!.map(t => [t['text'], t['cut_short']])).toEqual([['A long report', 0], ['A long… See more', 1]]);
        // the same wording, later seen in a send with nothing cut short, was whole
        mergePost(store, send('12:20', [], [comment('101', 'A long… See more', '11:40')]));
        expect(dump()['facebook_comment_texts']!.map(t => t['cut_short'])).toEqual([0, 0]);
        // and it stays whole when another send with something cut short repeats it
        mergePost(store, send('12:30', [], [comment('101', 'A long report', '11:40')], {cutShort: 1}));
        expect(dump()['facebook_comment_texts']!.map(t => t['cut_short'])).toEqual([0, 0]);
    });

    test('only a send with every comment open, under All comments, can show that a comment is gone', () => {
        mergePost(store, send('12:00', [], []));
        mergePost(store, send('12:10', [], [], {collapsed: 1}));
        mergePost(store, send('12:20', [], [], {sort: 'Most relevant'}));
        mergePost(store, send('12:30', [], [], {sort: null}));
        expect(dump()['facebook_posts']![0]).toMatchObject({comments_seen_at: stored('12:00'), lines_seen_at: stored('12:30')});
    });

    test('the result is the same whatever order sends arrive in, and when each is merged twice', () => {
        const seen = {firstSeenAt: stored('11:55'), lastSeenAt: stored('12:30')};
        const several: SeenPost = {...seen, postId: '1', groupId: ADDRESS.group, media: [], linesSeenAt: stored('12:30'), commentsSeenAt: null,
            lines: [{...seen, text: '10:30 Orcas', nth: 0, position: 7}],
            comments: [{...seen, firstSeenAt: stored('12:20'), id: '103', replyTo: '101', replyToName: '', author: 'Pat Example', position: 9,
                postedAt: stored('12:00'), exact: false, ago: '', media: [], texts: [{...seen, text: 'y', cutShort: false}]}],
        };
        const sends = [
            send('12:00', ['10:30 Orcas', 'Orca Network'], [comment('101', 'first wording', '11:40'), comment('102', 'x', '11:50')]),
            send('12:10', ['10:30 Orcas… See more'], [comment('101', 'first… See more', '11:45', {ago: '25 minutes ago'})], {cutShort: 1, collapsed: 2}),
            send('12:20', ['Orca Network', '10:30 T137s', 'Orca Network'], [comment('102', 'x', '11:07', {ago: 'about an hour ago', media: ['m'], exact: true}), comment('101', 'second wording', '11:20')], {media: ['p']}),
            // taken at the same moment as the last, and different
            send('12:20', ['10:30 T137s'], [comment('101', 'second wording', '11:20', {author: 'Pat E. Example'}), comment('102', 'x', '11:05', {exact: true}),
                comment('103', 'y', '12:00', {ago: '21 minutes ago', kind: 'reply', replyTo: '101', replyToName: 'Pat Example'})], {sort: null}),
            // several sends merged elsewhere, which didn't keep whom a reply answers
            several,
        ];
        const results = permutations(sends).map(order => {
            const db = openStore(':memory:');
            for (const s of [...order, ...order]) mergePost(db, s);
            const rows = dump(db);
            db.close();
            return rows;
        });
        expect(results).toHaveLength(120);
        for (const r of results) expect(r).toEqual(results[0]);
        expect(results[0]!['facebook_comments']![1]).toMatchObject({comment_id: '102', posted_at: stored('11:05'), exact: 1, ago: ''});
        expect(results[0]!['facebook_comments']![2]).toMatchObject({comment_id: '103', reply_to_name: 'Pat Example', position: 9, last_seen_at: stored('12:30')});
    });

    test('deleting a post deletes all that was kept of it', () => {
        mergePost(store, send('12:00', ['10:30 Orcas'], [comment('101', 'x', '11:40')]));
        store.exec("DELETE FROM facebook_posts WHERE post_id = '1'");
        expect(Object.values(dump())).toEqual([[], [], [], []]);
    });
});

describe('receiveSend', () => {
    test('merges what the post says, as of when the bookmarklet took it, not when it arrived', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'facebook-merge-'));
        try {
            const sender = me(store, signIn(store, {sub: 'g1', name: 'Sender', email: null, email_verified: false, picture: null}))!;
            const page = `https://www.facebook.com/groups/${ADDRESS.group}/posts/77/`;
            const html = `<div role="dialog"><div dir="auto">${TITLE}</div><div role="button">All comments</div>
                <div role="article" aria-label="Comment by Pat Example 2 hours ago"><a href="${page}?comment_id=101">2h</a><div dir="auto">1145 off Alki</div></div></div>`;
            await receiveSend(store, dir, sender, {html, url: page, capturedAt: at('19:55')}, at('20:00'));
            const rows = dump();
            expect(rows['facebook_posts']).toEqual([{post_id: '77', group_id: ADDRESS.group, media: '[]', first_seen_at: stored('19:55'),
                last_seen_at: stored('19:55'), lines_seen_at: stored('19:55'), comments_seen_at: stored('19:55')}]);
            expect(rows['facebook_lines']!.map(l => l['text'])).toEqual([TITLE]);
            expect(rows['facebook_comments']).toMatchObject([{comment_id: '101', post_id: '77', posted_at: stored('17:55')}]);
            expect(rows['facebook_comment_texts']).toMatchObject([{comment_id: '101', text: '1145 off Alki'}]);
            // a clock a little fast must not date anything in the future
            await receiveSend(store, dir, sender, {html, url: page, capturedAt: at('20:12')}, at('20:10'));
            expect(dump()['facebook_posts']![0]).toMatchObject({last_seen_at: stored('20:10')});
        } finally {
            await rm(dir, {recursive: true, force: true});
        }
    });
});

test('mergeKeptSends merges again what is still kept, and passes over the rest', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'facebook-merge-'));
    try {
        const sender = me(store, signIn(store, {sub: 'g1', name: 'Sender', email: null, email_verified: false, picture: null}))!;
        const sendPost = (post: string, label = 'Comment by Pat Example 2 hours ago', timeZone: string | null = null) => {
            const page = `https://www.facebook.com/groups/${ADDRESS.group}/posts/${post}/`;
            return receiveSend(store, dir, sender, {url: page, timeZone, capturedAt: at('19:55'), html: `<div role="dialog"><div dir="auto">${TITLE}</div>
                <div role="article" aria-label="${label}"><a aria-describedby="when" href="${page}?comment_id=${post}1">2h</a>
                <div id="when">Monday, November 16, 2026 at 7:30 AM</div><div dir="auto">1145 off Alki</div></div></div>`}, at('20:00'));
        };
        await sendPost('77', undefined, 'Pacific/Honolulu');
        await sendPost('78');
        await sendPost('79', 'Kommentar von Pat Example');
        const whole = dump();
        expect(whole['facebook_comments']).toMatchObject([{posted_at: stored('17:30'), exact: 1}, {posted_at: stored('15:30'), exact: 1}]);
        const again = {merged: 2, unreadable: 1, deleted: 0, new_lines: 0, new_comments: 0, changed_comments: 0};
        expect(await mergeKeptSends(store, dir)).toEqual(again);
        expect(dump()).toEqual(whole);
        store.exec('DELETE FROM facebook_posts');
        expect(await mergeKeptSends(store, dir)).toEqual({...again, new_lines: 2, new_comments: 2});
        expect(dump()).toEqual(whole);
        store.exec("UPDATE facebook_sends SET post_id = '80' WHERE post_id = '77'");
        expect(await mergeKeptSends(store, dir)).toEqual({...again, merged: 1, unreadable: 2});
        store.exec("UPDATE facebook_sends SET post_id = '77' WHERE post_id = '80'");
        await rm(path.join(dir, readdirSync(dir).find(f => f.includes('-78-'))!));
        expect(await mergeKeptSends(store, dir)).toEqual({...again, merged: 1, deleted: 1});
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});

/**
 * Only curators are shown what members wrote and nothing published takes it (117, 120). A
 * list of routes to try would miss the next one, so this looks for the tables' names
 * instead, and for callers of the two functions that give any of their text back.
 */
test('only the merge names the tables that hold what members wrote, and only the API reads them back', () => {
    const root = path.join(import.meta.dirname, '..');
    const allowed = ['api/facebook-merge.ts', 'api/facebook-merge.test.ts', 'api/review-changes.test.ts', 'api/store/migrations/006-facebook-posts.sql',
        'api/store/migrations/007-facebook-exact-times.sql'];
    const files = ['api', 'fly', 'infra', 'scripts', 'src', 'stelis'].flatMap(dir =>
        readdirSync(path.join(root, dir), {recursive: true, withFileTypes: true})
            .filter(f => f.isFile() && /\.(ts|mjs|js|sql|rkt|sh)$/.test(f.name))
            .map(f => path.relative(root, path.join(f.parentPath, f.name)))
            .filter(f => !/(^|\/)(node_modules|cdk\.out|dist)\//.test(f)));
    const containing = (pattern: RegExp) => files.filter(f => pattern.test(readFileSync(path.join(root, f), 'utf8'))).sort();
    expect(containing(/facebook_(posts|lines|comments|comment_texts)\b/)).toEqual(allowed.sort());
    for (const reader of [/\bpostsSeenOn\b/, /\bpostSummaries\b/])
        expect(containing(reader)).toEqual(['api/facebook-merge.ts', 'api/server.ts']);
    expect(containing(/\bwordingsOf\b/)).toEqual(['api/export-corrections.ts', 'api/facebook-merge.ts']);
});
