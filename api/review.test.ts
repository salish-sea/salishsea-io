/**
 * The curator's mark and GET /api/review/posts (decision 120), on made-up posts: real ones
 * carry members' names.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { mergePost, seenOnce, type SeenPost } from './facebook-merge.ts';
import type { FacebookComment, FacebookPost } from './facebook-post.ts';
import { serve } from './server.ts';
import { isoMicros } from './sightings.ts';
import type { PostSummary } from '../src/facebook-post-list.ts';
import { mint } from './session.ts';
import { migrations, openStore } from './store/store.ts';
import { me, signIn, type Me } from './users.ts';

const GROUP = '564701038927716';
const comment = (id: string, text: string, over: Partial<FacebookComment> = {}): FacebookComment => ({
    id, text, at: Date.parse('2026-11-16T12:00:00Z') / 1000, exact: false, ago: '2 hours ago', author: 'Pat Example',
    kind: 'comment', replyTo: null, replyToName: null, media: [], ...over,
});
const sent = (post: string, at: string, lines: string[], comments: FacebookComment[] = [], over: Partial<FacebookPost> = {}): SeenPost => {
    const address = {group: GROUP, post};
    return seenOnce({lines, comments, media: [], collapsed: 0, cutShort: 0, sort: 'All comments', address, ...over},
        address, new Date(at));
};

const KEY = Buffer.alloc(32, 3);
let store: DatabaseSync, server: Server, base: string;
let curator: Me, other: Me;
const person = (sub: string) => me(store, signIn(store, {sub, name: sub, email: null, email_verified: false, picture: null}))!;

beforeEach(async () => {
    store = openStore(':memory:');
    curator = person('curator');
    other = person('other');
    store.prepare('UPDATE contributors SET curator = 1 WHERE id = ?').run(curator.contributor.id);
    // every other mark there is, none of which is the curator's
    store.prepare('UPDATE contributors SET editor = 1, facebook_sender = 1 WHERE id = ?').run(other.contributor.id);
    server = serve({store, key: KEY, keys: async () => new Map(), origins: new Set(['https://salishsea.io'])}, 0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
    server.close();
    store.close();
});

const get = (path: string, who: Me | null) => fetch(`${base}${path}`,
    {headers: who ? {cookie: `salishsea_session=${mint(KEY, who.user_id, 0)}`} : {}});
const review = async (day: string) => {
    const response = await get(`/api/review/posts?day=${day}`, curator);
    expect(response.status).toBe(200);
    return await response.json() as {day: string, posts: SeenPost[]};
};
const ids = async (day: string) => (await review(day)).posts.map(p => p.postId);

test('the migration marks nobody a curator, those already in the store included', () => {
    const old = new DatabaseSync(':memory:');
    const curators = migrations().find(m => m.name === '008-curators.sql')!;
    for (const m of migrations().filter(m => m.version < curators.version)) old.exec(m.sql);
    old.exec("INSERT INTO contributors (entity_id, name, editor, facebook_sender) VALUES ('e', 'Pat', 1, 1)");
    old.exec(curators.sql);
    expect(old.prepare('SELECT curator FROM contributors').get()).toEqual({__proto__: null, curator: 0});
    expect(() => old.exec('UPDATE contributors SET curator = 2')).toThrow(/CHECK/);
    old.close();
});

test('GET /api/me says who is a curator', async () => {
    const answer = async (who: Me) => (await (await get('/api/me', who)).json() as Me).contributor.curator;
    expect([await answer(curator), await answer(other)]).toEqual([true, false]);
});

describe('GET /api/review/posts', () => {
    test('401 signed out, 403 not a curator, and neither is told anything', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', ['10:30 Orcas'], [comment('101', 'a private remark')]));
        for (const [who, status] of [[null, 401], [other, 403]] as const) {
            for (const path of ['/api/review/posts?day=2026-11-16', '/api/review/posts?day=nonsense']) {
                const response = await get(path, who);
                expect(response.status).toBe(status);
                expect(Object.keys(await response.json() as object)).toEqual(['error']);
            }
        }
    });

    test('a curator stops being one at once', async () => {
        store.prepare('UPDATE contributors SET curator = 0').run();
        expect((await get('/api/review/posts?day=2026-11-16', curator)).status).toBe(403);
    });

    test('400 for what is not a date', async () => {
        for (const query of ['', '?day=', '?day=2026-11-1', '?day=2026-02-30', '?day=2026-13-01', '?day=20261116', '?day=2026-11-16T00:00'])
            expect([query, (await get(`/api/review/posts${query}`, curator)).status]).toEqual([query, 400]);
    });

    test('is the curator\'s alone to keep', async () => {
        const response = await get('/api/review/posts?day=2026-11-16', curator);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await response.json()).toEqual({day: '2026-11-16', posts: [], reports: []});
    });

    test('a day is a Pacific day, in winter and in summer time', async () => {
        // 23:59 on the 16th and 00:01 on the 17th, Pacific standard time
        mergePost(store, sent('late', '2026-11-17T07:59:00Z', [], [comment('101', 'x')]));
        mergePost(store, sent('early', '2026-11-17T08:01:00Z', [], [comment('201', 'y')]));
        expect([await ids('2026-11-16'), await ids('2026-11-17')]).toEqual([['late'], ['early']]);
        // the same in daylight time, where midnight is at 07:00 UTC
        mergePost(store, sent('june', '2026-06-02T06:59:00Z', ['a line']));
        mergePost(store, sent('july', '2026-06-02T07:00:00Z', ['a line']));
        expect([await ids('2026-06-01'), await ids('2026-06-02')]).toEqual([['june'], ['july']]);
    });

    test('a post comes whole on each day something of it was first seen, a new wording included', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', ['10:30 Orcas'], [comment('101', 'first')]));
        mergePost(store, sent('1', '2026-11-17T20:00:00Z', ['10:30 Orcas'], [comment('101', 'first')]));
        expect(await ids('2026-11-17')).toEqual([]);
        mergePost(store, sent('1', '2026-11-17T21:00:00Z', ['10:30 Orcas'], [comment('101', 'second')]));
        expect(await ids('2026-11-17')).toEqual(['1']);
        mergePost(store, sent('1', '2026-11-18T20:00:00Z', ['10:30 Orcas'], [comment('101', 'second'), comment('102', 'new')]));
        for (const day of ['2026-11-16', '2026-11-18']) {
            const [post] = (await review(day)).posts;
            expect(post!.comments.map(c => c.id)).toEqual(['101', '102']);
        }
    });

    test('gives a post back as it was seen', async () => {
        const post = sent('1', '2026-11-16T20:00:00Z', ['Monday', '10:30 Orcas'], [
            comment('101', '1145 off Alki', {exact: true, media: ['https://www.facebook.com/photo/?fbid=9']}),
            comment('102', 'Thanks', {kind: 'reply', replyTo: '101', replyToName: 'Pat Example'}),
        ], {media: ['https://www.facebook.com/photo/?fbid=8']});
        mergePost(store, post);
        expect((await review('2026-11-16')).posts).toEqual([post]);
    });

    test('lines and comments come in position order, and a comment\'s current wording last', async () => {
        const day = (hour: string) => `2026-11-16T${hour}:00:00Z`;
        mergePost(store, sent('1', day('18'), ['b'], [comment('902', 'z'), comment('101', 'first')]));
        mergePost(store, sent('1', day('19'), ['a', 'b'], [comment('101', 'second'), comment('902', 'z')]));
        mergePost(store, sent('1', day('20'), ['a', 'b'], [comment('101', 'sec… See more'), comment('902', 'z')], {cutShort: 1}));
        const [post] = (await review('2026-11-16')).posts;
        expect(post!.lines.map(l => l.text)).toEqual(['a', 'b']);
        expect(post!.comments.map(c => c.id)).toEqual(['101', '902']);
        expect(post!.comments[0]!.texts.map(t => [t.text, t.cutShort]))
            .toEqual([['sec… See more', true], ['first', false], ['second', false]]);
    });
});

describe('GET /api/review/post-list', () => {
    const list = async () => {
        const response = await get('/api/review/post-list', curator);
        expect([response.status, response.headers.get('cache-control')]).toEqual([200, 'private, no-store']);
        return (await response.json() as {posts: PostSummary[]}).posts;
    };
    /** The row the write API keeps of a send, by the sender's clock and the API's. */
    const row = (who: Me, post: string, captured: string, received = captured, error: string | null = null) =>
        store.prepare(`INSERT INTO facebook_sends (received_at, captured_at, user_id, url, group_id, post_id, html_bytes, html_sha256, file, lines, comments, error)
            VALUES (?, ?, ?, 'u', ?, ?, 1, 'h', 'f', ?, ?, ?)`).run(isoMicros(new Date(received)), isoMicros(new Date(captured)), who.user_id, GROUP, post,
            error ? null : 1, error ? null : 1, error);

    test('401 signed out, 403 not a curator', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', ['a title']));
        for (const [who, status] of [[null, 401], [other, 403]] as const) {
            const response = await get('/api/review/post-list', who);
            expect(response.status).toBe(status);
            expect(Object.keys(await response.json() as object)).toEqual(['error']);
        }
    });

    test('gives each post\'s first line as it stands, its latest send and who made it, and no comment', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', ['ORCAS', '10:30 Orcas'], [comment('101', 'a private remark')]));
        row(curator, '1', '2026-11-16T20:00:00Z');
        mergePost(store, sent('1', '2026-11-16T22:00:00Z', ['T137s', '10:30 Orcas'], [comment('102', 'another')], {collapsed: 1}));
        // The sender's clock is a minute fast, so the post counts as taken when it arrived.
        row(other, '1', '2026-11-16T22:01:00Z', '2026-11-16T22:00:00Z');
        row(curator, '1', '2026-11-16T23:00:00Z', undefined, 'no comments found');
        expect(await list()).toEqual([{
            post_id: '1', group_id: GROUP, first_line: {text: 'T137s', first_seen_at: '2026-11-16T22:00:00.000000Z'}, comments: 2,
            first_sent_at: '2026-11-16T20:00:00.000000Z', last_sent_at: '2026-11-16T22:00:00.000000Z', complete_at: '2026-11-16T20:00:00.000000Z',
            sent_by: {id: other.contributor.id, name: 'other'},
        }]);
    });

    test('a title reworded minutes later is given as it now reads', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', ['ORCAS']));
        mergePost(store, sent('1', '2026-11-16T20:05:00Z', ['T137s']));
        expect((await list())[0]!.first_line!.text).toBe('T137s');
    });

    test('a post brought over with no send kept has no sender, nor one with no text a first line', async () => {
        mergePost(store, sent('1', '2026-11-16T20:00:00Z', [], [comment('101', 'x')]));
        expect(await list()).toMatchObject([{first_line: null, sent_by: null, comments: 1}]);
    });
});
