/**
 * POST /api/review/changes and the decisions GET /api/review/posts returns (decisions 152 and
 * 154), on made-up posts: real ones carry members' names.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import type { ChangeRequest, Decision } from '../src/review-decision.ts';
import { mergePost, seenOnce, type SeenPost } from './facebook-merge.ts';
import type { FacebookComment, FacebookPost } from './facebook-post.ts';
import { eraseDeleted } from './review-store.ts';
import { serve } from './server.ts';
import { mint } from './session.ts';
import { openStore } from './store/store.ts';
import { me, signIn, type Me } from './users.ts';

const GROUP = '564701038927716';
const TITLE = 'Thursday, November 12th - ORCAS (Port Susan)';
const LINE = '10:05 - Orcas off Kayak Point heading south.';
const WORDS = '10:25 passing Camano Head, heading north';
const comment = (id: string, text: string, over: Partial<FacebookComment> = {}): FacebookComment => ({
    id, text, at: Date.parse('2026-11-12T19:00:00Z') / 1000, exact: true, ago: '', author: 'Wren Example',
    kind: 'comment', replyTo: null, replyToName: null, media: [], ...over,
});
const sent = (at: string, comments: FacebookComment[], lines = [TITLE, LINE], over: Partial<FacebookPost> = {}): SeenPost => {
    const address = {group: GROUP, post: '900'};
    return seenOnce({lines, comments, media: [], collapsed: 0, cutShort: 0, sort: 'All comments', address, ...over},
        address, new Date(at));
};
const send = (post: SeenPost) => {
    mergePost(store, post);
    eraseDeleted(store, '900');
};

const KEY = Buffer.alloc(32, 3);
const ORIGIN = 'https://salishsea.io';
let store: DatabaseSync, server: Server, base: string;
let wren: Me, scott: Me, other: Me;
const person = (sub: string) => me(store, signIn(store, {sub, name: sub, email: null, email_verified: false, picture: null}))!;

beforeEach(async () => {
    store = openStore(':memory:');
    [wren, scott, other] = [person('Peter'), person('Scott'), person('Other')];
    store.prepare('UPDATE contributors SET curator = 1 WHERE id IN (?, ?)').run(wren.contributor.id, scott.contributor.id);
    server = serve({store, key: KEY, keys: async () => new Map(), origins: new Set([ORIGIN])}, 0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    send(sent('2026-11-12T20:00:00Z', [comment('101', WORDS), comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'})]));
});
afterEach(() => {
    server.close();
    store.close();
});

const cookie = (who: Me | null): Record<string, string> =>
    who ? {cookie: `salishsea_session=${mint(KEY, who.user_id, 0)}`} : {};
const post = (body: unknown, who: Me | null = wren, headers: Record<string, string> = {origin: ORIGIN}) =>
    fetch(`${base}/api/review/changes`, {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: {'content-type': 'application/json', ...headers, ...cookie(who)}});
const day = async (who: Me = wren) => (await (await fetch(`${base}/api/review/posts?day=2026-11-12`, {headers: cookie(who)})).json()) as
    {posts: SeenPost[], reports: Decision[]};
const changed = async (body: unknown, who: Me = wren) => {
    const response = await post(body, who);
    expect(response.status).toBe(200);
    return (await response.json() as {report: Decision}).report;
};
const refused = async (body: unknown, who: Me = wren) => {
    const response = await post(body, who);
    return {status: response.status, ...await response.json() as {reason?: string, report?: Decision | null}};
};

const KEY_101 = {post_id: '900', source: 'comment' as const, comment_id: '101'};
const READER = {time: {at: 1762971900, until: null, from: 'text', exact: true}, places: [{name: 'Camano Head', lon: -122.37, lat: 48.06, roles: ['animals']}], animals: ['SSA:0000900']};
const READING = {time: READER.time, place: {name: 'Camano Head', lon: -122.37, lat: 48.06, radiusKm: 3, kind: 'point', role: 'where the animals were'},
    animals: ['SSA:0000900'], heading: 'north', behaviour: [], credit: 'Wren Example'};
const WORDINGS = [{kind: 'comment' as const, id: '101', text: WORDS}, {kind: 'comment' as const, id: '102', text: 'from Mukilteo'},
    {kind: 'title' as const, id: '0', text: TITLE}];
const change = (change: ChangeRequest['change'], base_version = 0, more: Partial<ChangeRequest> = {}): ChangeRequest =>
    ({report: KEY_101, base_version, change, reader_said: READER, ...more});
const approve = (base_version = 0, more: Partial<ChangeRequest> = {}) => change({status: 'approved'}, base_version,
    {approval: {wordings: WORDINGS, reading: READING, release: 'abc'}, ...more});

describe('who may', () => {
    test('401 signed out, 403 not a curator, 403 from elsewhere', async () => {
        for (const [who, status] of [[null, 401], [other, 403]] as const) expect((await post(change({status: 'withheld'}), who)).status).toBe(status);
        expect((await post(change({status: 'withheld'}), wren, {origin: 'https://example.org'})).status).toBe(403);
        expect(store.prepare('SELECT count(*) AS n FROM review_reports').get()).toEqual({__proto__: null, n: 0});
    });

    test('400 for what is not a change, 413 for too much, 404 for a report no post has', async () => {
        for (const body of ['nonsense', {}, change({status: 'gone' as never}), change({}), change({undo: true, status: 'waiting'}),
            {...change({status: 'withheld'}), base_version: -1}, {...approve(), approval: undefined}])
            expect((await post(body)).status).toBe(400);
        expect((await post(change({note: 'x'.repeat(70_000)}))).status).toBe(413);
        expect((await post(change({status: 'withheld'}, 0, {report: {post_id: '900', source: 'comment', comment_id: '999'}}))).status).toBe(404);
        expect((await post(change({status: 'withheld'}, 3, {report: 'no-such-id'}))).status).toBe(404);
    });
});

describe('a decision', () => {
    test('makes the report a row at version 1, which the day\'s posts return', async () => {
        const made = await changed(change({status: 'withheld', note: ' Only calls. '}));
        expect(made).toMatchObject({post_id: '900', source: 'comment', comment_id: '101', version: 1, status: 'withheld',
            note: 'Only calls.', approval: null, stale: false, can_undo: true, changed_by: {id: wren.contributor.id, name: 'Peter'}});
        expect(made.id).toMatch(/^[0-9a-f-]{36}$/);
        expect((await day()).reports).toEqual([made]);
        expect((await day(scott)).reports).toEqual([{...made, can_undo: false}]);
    });

    test('for a line of the post, keyed by its words and place among identical lines', async () => {
        const made = await changed(change({status: 'not_sighting'}, 0, {report: {post_id: '900', source: 'line', line_text: LINE, line_nth: 0}}));
        expect(made).toMatchObject({source: 'line', line_text: LINE, line_nth: 0, comment_id: null, status: 'not_sighting'});
    });

    test('kept with its post, not with a day', async () => {
        await changed(change({status: 'withheld'}));
        mergePost(store, sent('2026-11-13T20:00:00Z', [comment('101', WORDS), comment('103', 'new')]));
        const response = await fetch(`${base}/api/review/posts?day=2026-11-13`, {headers: cookie(wren)});
        expect(((await response.json()) as {reports: Decision[]}).reports).toHaveLength(1);
    });

    test('is refused with the report as it stands when the version is old, or a new one already exists', async () => {
        const first = await changed(change({status: 'withheld'}));
        for (const base_version of [0, 2]) {
            const answer = await refused(change({status: 'not_sighting'}, base_version), scott);
            expect(answer).toMatchObject({status: 409, reason: 'version', report: {id: first.id, version: 1, status: 'withheld', can_undo: false}});
        }
        const second = await changed(change({status: 'waiting'}, 1, {report: first.id}), scott);
        expect(second).toMatchObject({version: 2, status: 'waiting', changed_by: {name: 'Scott'}});
    });

    test('a note changes nothing else, an approval included', async () => {
        const approved = await changed(approve());
        const noted = await changed(change({note: 'seen it too'}, 1));
        expect(noted).toMatchObject({version: 2, status: 'approved', note: 'seen it too', approval: approved.approval});
    });

    test('keeps every change with what the reader said, and none of the post\'s words', async () => {
        await changed(approve());
        await changed(change({note: 'n'}, 1));
        const rows = store.prepare('SELECT version, changed_by, change, reader_said FROM review_changes ORDER BY version').all();
        expect(rows.map(r => [r['version'], JSON.parse(r['change'] as string)])).toEqual([[1, {status: 'approved'}], [2, {note: 'n'}]]);
        expect(rows.map(r => r['changed_by'])).toEqual([wren.contributor.id, wren.contributor.id]);
        const log = JSON.stringify(rows);
        for (const words of [WORDS, 'Mukilteo', TITLE, 'Wren Example']) expect(log).not.toContain(words);
    });
});

describe('an approval', () => {
    test('keeps the wordings, the reading and the release', async () => {
        const made = await changed(approve());
        expect(made.approval).toEqual({format: 1, wordings: WORDINGS, reading: READING, release: 'abc'});
        expect(made.stale).toBe(false);
    });

    test('422 without a time or a place', async () => {
        for (const missing of [{time: null}, {place: null}]) {
            const approval = {wordings: WORDINGS, reading: {...READING, ...missing}, release: 'abc'};
            expect((await post(approve(0, {approval}))).status).toBe(422);
        }
    });

    test('422 without the report\'s own wording', async () => {
        expect((await post(approve(0, {approval: {wordings: WORDINGS.slice(1), reading: READING, release: 'abc'}}))).status).toBe(422);
    });

    test.each([
        ['an edit of the comment', [comment('101', `${WORDS} (edit)`), comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'})]],
        ['an edit of the reply', [comment('101', WORDS), comment('102', 'from Edmonds', {kind: 'reply', replyTo: '101'})]],
    ])('409 after %s', async (_, comments) => {
        send(sent('2026-11-12T21:00:00Z', comments));
        expect(await refused(approve())).toMatchObject({status: 409, reason: 'wording', report: null});
    });

    test('accepted again when an edit is reverted, compared by the text', async () => {
        const reply = comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'});
        send(sent('2026-11-12T21:00:00Z', [comment('101', 'edited'), reply]));
        send(sent('2026-11-12T22:00:00Z', [comment('101', WORDS), reply]));
        expect((await changed(approve())).status).toBe('approved');
    });

    test('409 for a title reworded since', async () => {
        send(sent('2026-11-12T21:00:00Z', [comment('101', WORDS)], ['Thursday, November 12th - ORCAS (Saratoga Passage)', LINE]));
        expect(await refused(approve())).toMatchObject({status: 409, reason: 'wording'});
    });

    test('is marked stale once a wording it names is edited, and fresh again when reverted', async () => {
        const reply = comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'});
        await changed(approve());
        send(sent('2026-11-12T21:00:00Z', [comment('101', 'edited'), reply]));
        expect((await day()).reports[0]).toMatchObject({status: 'approved', stale: true, version: 1});
        send(sent('2026-11-12T22:00:00Z', [comment('101', WORDS), reply]));
        expect((await day()).reports[0]!.stale).toBe(false);
    });
});

describe('undo', () => {
    test('puts back the state before, one change at a time', async () => {
        const approved = await changed(approve());
        await changed(change({note: 'n'}, 1));
        expect(await changed(change({undo: true}, 2))).toMatchObject({version: 3, status: 'approved', note: null, approval: approved.approval, can_undo: true});
        expect(await changed(change({undo: true}, 3))).toMatchObject({version: 4, status: 'waiting', approval: null, can_undo: false});
        expect(await refused(change({undo: true}, 4))).toMatchObject({status: 409, reason: 'undo'});
    });

    test('another curator\'s change is not one\'s own to undo, nor what is under it', async () => {
        await changed(change({status: 'withheld'}), scott);
        expect(await refused(change({undo: true}, 1))).toMatchObject({status: 409, reason: 'undo'});
        await changed(change({status: 'not_sighting'}, 1));
        await changed(change({undo: true}, 2));
        // now the state is Scott's again, made current by Peter's undo
        expect(await refused(change({undo: true}, 3))).toMatchObject({status: 409, reason: 'undo'});
        expect(await refused(change({undo: true}, 3), scott)).toMatchObject({status: 409, reason: 'undo'});
    });

    test('is refused once someone else has changed the report', async () => {
        await changed(change({status: 'withheld'}));
        await changed(change({note: 'n'}, 1), scott);
        expect(await refused(change({undo: true}, 2))).toMatchObject({status: 409, reason: 'undo'});
    });
});

describe('a deleted comment (154)', () => {
    const reply = comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'});

    test('marks its own report gone, with no words left and its history kept', async () => {
        await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [reply]));
        const [report] = (await day()).reports;
        expect(report).toMatchObject({status: 'gone', approval: null, version: 2, changed_by: null, can_undo: false, stale: false});
        const stored = JSON.stringify(store.prepare('SELECT * FROM review_reports').all());
        for (const words of [WORDS, 'Mukilteo', 'Wren Example']) expect(stored).not.toContain(words);
        expect(store.prepare('SELECT count(*) AS n FROM review_changes').get()).toEqual({__proto__: null, n: 2});
    });

    test('is erased from another report\'s approval, which then counts as stale', async () => {
        await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [comment('101', WORDS)]));
        const [report] = (await day()).reports;
        expect(report).toMatchObject({status: 'approved', stale: true});
        expect(report!.approval!.wordings.map(w => w.text)).toEqual([WORDS, null, TITLE]);
    });

    test('the repair of a post, which deletes its rows and merges again, keeps the decisions', async () => {
        await changed(approve());
        store.exec("DELETE FROM facebook_posts WHERE post_id = '900'");
        send(sent('2026-11-12T20:00:00Z', [comment('101', WORDS), reply]));
        expect((await day()).reports[0]).toMatchObject({status: 'approved', stale: false, version: 1});
    });
});
