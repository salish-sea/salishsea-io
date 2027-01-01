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
import { sweepMissingWords } from './review-store.ts';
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
const send = (post: SeenPost) => void mergePost(store, post);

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
const READER = {time: {at: Date.parse('2026-11-12T18:25:00Z') / 1000, until: null, from: 'text' as const, exact: true}, places: [{name: 'Camano Head', lon: -122.37, lat: 48.06, roles: ['animals'], radius_m: 3700, kind: 'point', chosen: true}], animals: ['SSA:0000900'],
    wordings: [{kind: 'comment' as const, id: '101', first_seen_at: '2026-11-12T20:00:00.000000Z', hash: '0123abcd'}]};
const READING = {time: READER.time, place: {name: 'Camano Head', lon: -122.37, lat: 48.06, radiusKm: 3, kind: 'point', role: 'where the animals were'},
    animals: ['SSA:0000900'], heading: 'north', behaviour: [], credit: 'Wren Example'};
const WORDINGS = [{kind: 'comment' as const, id: '101', text: WORDS}, {kind: 'comment' as const, id: '102', text: 'from Mukilteo'},
    {kind: 'title' as const, id: '0', text: TITLE}];
const change = (change: ChangeRequest['change'], base_version = 0, more: Partial<ChangeRequest> = {}): ChangeRequest =>
    ({report: KEY_101, base_version, change, reader_said: READER, ...(change.time && {day: '2026-11-12'}), ...more});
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
        expect((await post(change({note: 'x'.repeat(1_100_000)}))).status).toBe(413);
        const time = {...READER.time, from: 'guesswork' as 'text'};
        expect((await post(change({status: 'withheld'}, 0, {reader_said: {...READER, time}}))).status).toBe(400);
        const wordings = Array.from({length: 30}, () => ({kind: 'comment' as const, id: '101', text: 'x'.repeat(9000)}));
        expect((await post(approve(0, {approval: {wordings, reading: READING, release: 'abc'}}))).status).toBe(400);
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
        expect(made.approval).toEqual({format: 1, wordings: WORDINGS, reading: READING, release: 'abc',
            by: wren.contributor.id, at: made.changed_at});
        expect(made.approved).toEqual({by: {id: wren.contributor.id, name: 'Peter'}, at: made.changed_at});
        expect(made.stale).toBe(false);
    });

    test('keeps a ferry route\'s line with the place', async () => {
        const place = {...READING.place, line: [[-122.3, 47.9], [-122.4, 47.8]] as [number, number][]};
        const made = await changed(approve(0, {approval: {wordings: WORDINGS, reading: {...READING, place}, release: 'abc'}}));
        expect(made.approval!.reading.place).toEqual(place);
    });

    test('is still its approver\'s after another\'s note and that note\'s undo', async () => {
        const approved = await changed(approve());
        await changed(change({note: 'n'}, 1), scott);
        const undone = await changed(change({undo: true}, 2), scott);
        expect(undone).toMatchObject({status: 'approved', changed_by: {name: 'Scott'}, approved: approved.approved});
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

test('the states undo can put back are the last twenty', async () => {
    for (let version = 0; version < 23; version++) await changed(change({note: `${version}`}, version));
    const {earlier} = store.prepare('SELECT earlier FROM review_reports').get() as {earlier: string};
    expect(JSON.parse(earlier)).toHaveLength(20);
});

describe('a correction of the place (154)', () => {
    const CHOSEN = {name: 'Mukilteo', lon: -122.3045, lat: 47.9445, radiusKm: 6.1, kind: 'city', role: 'where the observer stood'};
    const chosen = {kind: 'place' as const, place: CHOSEN};
    const dragged = (reason: 'knowledge' | null) => ({kind: 'dragged' as const, lon: -122.5, lat: 48.2, radius_m: 1500, reason});
    const reading = (place: object) => ({wordings: WORDINGS, reading: {...READING, place: place as typeof READING.place}, release: 'abc'});
    const byHand = {name: '', lon: -122.5, lat: 48.2, radiusKm: 1.5, kind: null, role: null, byHand: true as const};

    test('is kept whole, as a version with what the reader said', async () => {
        const made = await changed(change({place: chosen}));
        expect(made).toMatchObject({version: 1, status: 'waiting', approval: null, corrections: {place: chosen}});
        expect((await day()).reports[0]!.corrections).toEqual({place: chosen});
        const [logged] = store.prepare('SELECT change, reader_said FROM review_changes').all();
        // where it was put, and none of its words
        expect(JSON.parse(logged!['change'] as string))
            .toEqual({place: {kind: 'place', name: CHOSEN.name, offered: null, lon: CHOSEN.lon, lat: CHOSEN.lat}});
        expect(JSON.parse(logged!['reader_said'] as string)).toEqual(READER);
    });

    test('400 for what is no correction', async () => {
        for (const place of [{kind: 'elsewhere'}, {kind: 'place'}, {...dragged(null), lat: 200}, {...dragged(null), radius_m: 0},
            {...dragged(null), reason: 'a hunch'}])
            expect((await post(change({place: place as never}))).status).toBe(400);
        expect((await post(change({place: chosen, status: 'withheld'}))).status).toBe(400);
    });

    test('a dragged point needs a reason to be approved', async () => {
        await changed(change({place: dragged(null)}));
        expect((await post(approve(1, {approval: reading(byHand)}))).status).toBe(422);
        await changed(change({place: dragged('knowledge')}, 1));
        expect((await changed(approve(2, {approval: reading(byHand)}))).approval!.reading.place).toEqual(byHand);
    });

    test('an approval of a corrected report has the stored correction\'s place, whatever it was sent', async () => {
        await changed(change({place: chosen}));
        expect((await changed(approve(1))).approval!.reading.place).toEqual(CHOSEN);
    });

    test('400 for a place off the earth or an area of no size, in a correction or an approval', async () => {
        for (const wrong of [{lat: 91}, {lon: -181}, {radiusKm: 0}, {radiusKm: 1000}, {line: [[0, 0], [0, 95]]}, {name: 'x'.repeat(201)}]) {
            const place = {...CHOSEN, ...wrong} as typeof CHOSEN;
            expect((await post(change({place: {kind: 'place', place}}))).status).toBe(400);
            expect((await post(approve(0, {approval: reading(place)}))).status).toBe(400);
        }
    });

    test('on an approved report keeps it approved, recorded again with the new place', async () => {
        await changed(approve());
        const made = await changed(change({place: chosen}, 1, {approval: reading(CHOSEN)}), scott);
        expect(made).toMatchObject({status: 'approved', stale: false, approved: {by: {name: 'Scott'}}});
        expect(made.approval!.reading.place).toEqual(CHOSEN);
        expect((await post(change({place: null}, 2))).status).toBe(422);
    });

    test('refuses a move without a reason on an approved report, which stays as it was', async () => {
        const approved = await changed(approve());
        expect((await post(change({place: dragged(null)}, 1, {approval: reading(byHand)}))).status).toBe(422);
        expect((await day()).reports).toEqual([approved]);
    });

    test('keeps the area of each place the reader offered, its kind and which the reader chose', async () => {
        const other = {name: 'Hat Island', lon: -122.32, lat: 48.02, roles: [], radius_m: null, kind: null, chosen: false};
        const said = {...READER, places: [...READER.places, other]};
        await changed(change({place: chosen}, 0, {reader_said: said}));
        const {reader_said} = store.prepare('SELECT reader_said FROM review_changes').get()!;
        expect(JSON.parse(reader_said as string)).toEqual(said);
    });

    test('400 for a place read with no area, kind or choice, one out of range, or two chosen', async () => {
        const [place] = READER.places;
        const {radius_m: _a, ...noArea} = place!;
        const {kind: _k, ...noKind} = place!;
        const {chosen: _c, ...noChoice} = place!;
        for (const places of [[noArea], [noKind], [noChoice], [{...place, radius_m: 0}], [{...place, radius_m: 100_001}],
            [{...place, kind: 'x'.repeat(201)}], [{...place, chosen: 'yes'}], [{...place, lat: 91}], [place, place]])
            expect((await post(change({status: 'withheld'}, 0, {reader_said: {...READER, places: places as never}}))).status).toBe(400);
    });

    test('keeps a ferry route\'s line with the place read', async () => {
        const route = {...READER.places[0]!, line: [[-122.3, 47.9], [-122.4, 47.8]] as [number, number][], radius_m: 1000, chosen: false};
        const said = {...READER, places: [...READER.places, route]};
        await changed(change({status: 'withheld'}, 0, {reader_said: said}));
        const {reader_said} = store.prepare('SELECT reader_said FROM review_changes').get()!;
        expect(JSON.parse(reader_said as string)).toEqual(said);
        expect((await post(change({status: 'waiting'}, 1, {reader_said: {...said, places: [{...route, line: [[0, 95]]}]}}))).status).toBe(400);
    });

    test('400 for reader_said without its wordings, or one that names no wording', async () => {
        const {wordings: [wording], ...rest} = READER;
        for (const wordings of [undefined, [{...wording, kind: 'post'}], [{...wording, hash: 'words'}], [{...wording, first_seen_at: 1}],
            [{...wording, kind: 'line', id: 'x'}]])
            expect((await post(change({status: 'withheld'}, 0, {reader_said: {...rest, wordings} as never}))).status).toBe(400);
    });

    test('a chosen place with another area keeps the place whole, and an approval has that area', async () => {
        const wide = {...chosen, radius_m: 3000};
        await changed(approve());
        const made = await changed(change({place: wide}, 1, {approval: reading(CHOSEN)}), scott);
        expect(made).toMatchObject({status: 'approved', approved: {by: {name: 'Scott'}}, corrections: {place: wide}});
        expect(made.approval!.reading.place).toEqual({...CHOSEN, radiusKm: 3});
        const {change: logged} = store.prepare('SELECT change FROM review_changes WHERE version = 2').get()!;
        expect(JSON.parse(logged as string)).toEqual({place: {kind: 'place', name: CHOSEN.name, offered: null,
            lon: CHOSEN.lon, lat: CHOSEN.lat, radius_m: 3000}});
    });

    test('400 for an area of no size or too wide beside a chosen place', async () => {
        for (const radius_m of [0, -1, 100_001, '3000', null])
            expect((await post(change({place: {...chosen, radius_m} as never}))).status).toBe(400);
    });

    test('to no place puts an approved report back to waiting, which undo reverses', async () => {
        const approved = await changed(approve());
        const none = {...reading(READING.place), reading: {...READING, place: null}};
        expect(await changed(change({place: {kind: 'none'}}, 1, {approval: none}))).toMatchObject(
            {status: 'waiting', approval: null, corrections: {place: {kind: 'none'}}});
        expect(await changed(change({undo: true}, 2))).toMatchObject({status: 'approved', corrections: {}, approval: approved.approval});
    });

    test('does not approve again words that changed since the approval', async () => {
        await changed(approve());
        send(sent('2026-11-12T21:00:00Z', [comment('101', 'edited'), comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'})]));
        expect(await changed(change({place: chosen}, 1, {approval: reading(CHOSEN)}))).toMatchObject(
            {status: 'waiting', approval: null, corrections: {place: chosen}});
    });

    test('is refused on an old version', async () => {
        await changed(change({place: chosen}));
        expect(await refused(change({place: null}), scott)).toMatchObject({status: 409, reason: 'version', report: {corrections: {place: chosen}}});
    });

    test('is undone, one change at a time', async () => {
        await changed(change({place: chosen}));
        await changed(change({place: dragged('knowledge')}, 1));
        expect(await changed(change({undo: true}, 2))).toMatchObject({corrections: {place: chosen}});
        expect(await changed(change({undo: true}, 3))).toMatchObject({corrections: {}});
    });
});

describe('a correction of the time, the animals or the group (154)', () => {
    const epoch = (iso: string) => Date.parse(iso) / 1000;
    const time = {at: epoch('2026-11-12T17:01:00Z'), about: false};
    const animals = {text: 'T137s', identifiers: ['T137s'], entity: 'SSA:0000002'};
    const approval = {wordings: WORDINGS, reading: READING, release: 'abc'};
    const group = {with: ['facebook:102', 'maplify:whale_alert:7'], not_with: ['facebook:103']};

    const each = [
        ['time', time, {time: {at: time.at, until: null, from: 'curator', exact: true}}],
        ['animals', animals, {animals: ['T137s', 'SSA:0000002']}],
    ] as const;

    test.each([...each.map(([field, value]) => [field, value] as const), ['group', group] as const,
        ['group', {with: [], not_with: ['facebook:102']}] as const])('%s is stored, logged and shown to another curator', async (field, value) => {
        const made = await changed(change({[field]: value}));
        expect(made).toMatchObject({version: 1, status: 'waiting', approval: null, corrections: {[field]: value}});
        expect((await day(scott)).reports[0]!.corrections).toEqual(made.corrections);
        const [logged] = store.prepare('SELECT change, reader_said FROM review_changes').all();
        expect(JSON.parse(logged!['change'] as string)).toEqual({[field]: value});
        // what the reader said, and none of a member's words
        expect(JSON.parse(logged!['reader_said'] as string)).toEqual(READER);
        expect(JSON.stringify(logged)).not.toContain('passing');
    });

    test.each(each)('%s keeps an approved report approved, recorded again with it, and undo reverses it', async (field, value, reading) => {
        const approved = await changed(approve());
        const made = await changed(change({[field]: value}, 1, {approval}), scott);
        expect(made).toMatchObject({status: 'approved', stale: false, approved: {by: {name: 'Scott'}}, corrections: {[field]: value}});
        expect(made.approval!.reading).toEqual({...READING, ...reading});
        const undone = await changed(change({undo: true}, 2), scott);
        expect(undone).toMatchObject({status: 'approved', corrections: {}, approval: approved.approval});
    });

    test.each(each)('%s can be put back, which approves what was read again', async (field, value) => {
        await changed(approve());
        await changed(change({[field]: value}, 1, {approval}));
        const made = await changed(change({[field]: null}, 2, {approval}));
        expect(made).toMatchObject({status: 'approved', corrections: {}});
        expect(made.approval!.reading).toEqual(READING);
    });

    test('an approval of a corrected report has the stored corrections, whatever it was sent', async () => {
        await changed(change({time}));
        await changed(change({animals}, 1));
        expect((await changed(approve(2))).approval!.reading).toMatchObject(
            {time: {at: time.at, from: 'curator'}, animals: ['T137s', 'SSA:0000002']});
    });

    test('a corrected time lets a report with no time read be approved, and a rough one isn’t exact', async () => {
        const none = {...approval, reading: {...READING, time: null}};
        expect((await post(approve(0, {approval: none}))).status).toBe(422);
        await changed(change({time: {...time, about: true}}));
        expect((await changed(approve(1, {approval: none}))).approval!.reading.time).toEqual(
            {at: time.at, until: null, from: 'curator', exact: false});
        // and without it, there is no time to keep approving
        expect(await changed(change({time: null}, 2, {approval: none}))).toMatchObject({status: 'waiting', approval: null});
    });

    test('a move of an approved report puts it back to waiting, and undo approves it again', async () => {
        const approved = await changed(approve());
        for (const value of [group, {with: [], not_with: []}]) {
            const version = (await day()).reports[0]!.version;
            expect(await changed(change({group: value}, version, {approval}), scott)).toMatchObject(
                {status: 'waiting', approval: null, approved: null, corrections: {group: value}});
            expect(await changed(change({undo: true}, version + 1), scott)).toMatchObject(
                {status: 'approved', corrections: {}, approval: approved.approval});
        }
    });

    test('a moved report can be approved, and putting its group back puts it back to waiting', async () => {
        await changed(change({group}));
        const made = await changed(approve(1));
        expect(made).toMatchObject({status: 'approved', stale: false, corrections: {group}});
        expect(made.approval!.reading).toEqual(READING);
        expect(await changed(change({group: null}, 2, {approval}))).toMatchObject({status: 'waiting', approval: null, corrections: {}});
    });

    test('a move keeps the time it was made, whatever is changed after it', async () => {
        const made = await changed(change({group}), scott);
        expect(made.corrections.group!.at).toBe(made.changed_at);
        const noted = await changed(change({time}, 1));
        expect(noted.corrections.group).toEqual(made.corrections.group);
    });

    test('a time undone before an approval leaves the approval with the reader’s time', async () => {
        await changed(change({time}));
        await changed(change({undo: true}, 1));
        expect((await changed(approve(2))).approval!.reading.time).toEqual(READING.time);
    });

    test('400 for a sent reading that claims a curator’s time', async () => {
        const curators = {...READING.time, from: 'curator' as const};
        expect((await post(approve(0, {approval: {...approval, reading: {...READING, time: curators}}}))).status).toBe(400);
        expect((await post(change({status: 'withheld'}, 0, {reader_said: {...READER, time: curators}}))).status).toBe(400);
    });

    test('400 for a time on another day than the report is shown on, or with no day', async () => {
        // 23:55 on the 11th, Washington's clock, for a report of the 12th
        const before = {at: epoch('2026-11-12T07:55:00Z'), about: false};
        expect((await post(change({time: before}))).status).toBe(400);
        expect((await post(change({time: before}, 0, {day: '2026-11-11'}))).status).toBe(400);
        expect((await post(change({time}, 0, {day: undefined}))).status).toBe(400);
        // far from the post, even where the day agrees
        const old = {at: time.at - 40 * 86_400, about: false};
        expect((await post(change({time: old}, 0, {day: '2026-10-03', reader_said: {...READER, time: null}}))).status).toBe(400);
    });

    test('codes that name no species keep the reading’s, whatever the page sends', async () => {
        await changed(change({animals: {text: 'T99', identifiers: ['T99'], entity: null}}));
        const made = await changed(approve(1));
        expect(made.approval!.reading.animals).toEqual(['T99', ...READING.animals.filter(a => a.startsWith('SSA:'))]);
    });

    test('400, not a failure, for a time no date can hold', async () => {
        const far = {at: 1e20, about: false};
        expect((await post(change({time: far}))).status).toBe(400);
        const reading = {...READING, time: {...READING.time!, at: 1e20}};
        expect((await post(approve(0, {approval: {wordings: WORDINGS, reading, release: 'abc'}}))).status).toBe(400);
        expect((await post(change({time}, 0, {reader_said: {...READER, time: {...READING.time!, at: -1e20}}}))).status).toBe(400);
    });

    test('a move says who made it, after another curator’s note', async () => {
        await changed(change({group}), scott);
        const noted = await changed(change({note: 'n'}, 1));
        expect(noted).toMatchObject({moved_by: {name: 'Scott'}, changed_by: {name: 'Peter'}, corrections: {group}});
        expect(Object.keys(noted.corrections.group!).toSorted()).toEqual(['at', 'not_with', 'with']);
    });

    test('400 for what is no correction', async () => {
        for (const wrong of [{time: {at: time.at}}, {time: {at: 1.5, about: false}}, {time: {at: 'noon', about: false}},
            {time: {at: time.at - 40 * 86_400, about: false}}, {time: {at: Math.floor(Date.now() / 1000) + 3600, about: false}},
            {animals: {...animals, text: 'x'.repeat(201)}}, {animals: {...animals, text: '  '}}, {animals: {...animals, entity: 'whales'}},
            {animals: {text: 'who knows', identifiers: [], entity: null}}, {animals: {...animals, identifiers: ['x'.repeat(41)]}},
            {group: {}}, {group: {post_id: '901'}}, {group: {with: ['facebook:102']}}, {group: {with: 'facebook:102', not_with: []}},
            // the same report both ways, the report itself, a line by its words, and too much to be a group
            {group: {with: ['facebook:102'], not_with: ['facebook:102']}}, {group: {with: ['facebook:101'], not_with: []}},
            {group: {with: ['facebook:900:1:10:05 - Orcas off Kayak Point'], not_with: []}},
            {group: {with: ['x'.repeat(201)], not_with: []}}, {group: {with: Array.from({length: 501}, (_, i) => `facebook:9${i}`), not_with: []}}])
            expect([wrong, (await post(change(wrong as never))).status]).toEqual([wrong, 400]);
        expect((await post(change({time, status: 'withheld'}))).status).toBe(400);
        expect((await post(change({time, undo: true}))).status).toBe(400);
        expect(store.prepare('SELECT count(*) AS n FROM review_reports').get()).toEqual({__proto__: null, n: 0});
    });

    test('is refused on an old version, and without the approval on an approved report', async () => {
        await changed(approve());
        expect((await post(change({time}, 1))).status).toBe(422);
        await changed(change({animals}, 1, {approval}));
        expect(await refused(change({time}, 1, {approval}), scott)).toMatchObject({status: 409, reason: 'version'});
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

describe('a comment missing from its post (154)', () => {
    const reply = comment('102', 'from Mukilteo', {kind: 'reply', replyTo: '101'});
    const DAY = 86_400_000;
    const sweep = (days: number) => sweepMissingWords(store, new Date(Date.parse('2026-11-12T23:00:00Z') + days * DAY));
    const held = () => JSON.stringify(store.prepare('SELECT approval, earlier FROM review_reports').all());
    const only = async () => (await day()).reports[0]!;

    test('shows as gone, keeps its words, and comes back with its approval when seen again', async () => {
        const approved = await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [reply]));
        expect(await only()).toMatchObject({status: 'approved', gone: true, stale: true, version: 1});
        sweep(0);
        sweep(6);
        expect(held()).toContain(WORDS);
        send(sent('2026-11-19T01:00:00Z', [comment('101', WORDS), reply]));
        sweep(8);
        expect(await only()).toMatchObject({status: 'approved', gone: false, stale: false, approval: approved.approval});
    });

    test('loses its words, in the approval and in what undo would put back, after seven days', async () => {
        await changed(approve());
        await changed(change({status: 'withheld'}, 1));
        await changed(change({status: 'waiting'}, 2));
        await changed(change({undo: true}, 3));
        await changed(change({undo: true}, 4));
        await changed(change({note: 'n'}, 5));
        expect(await only()).toMatchObject({status: 'approved'});
        send(sent('2026-11-12T23:00:00Z', [reply]));
        sweep(0);
        expect(held()).toContain(WORDS);
        sweep(7);
        const after = await only();
        expect(after).toMatchObject({status: 'approved', gone: true, version: 6, changed_by: {name: 'Peter'}});
        expect(after.approval!.wordings.map(w => w.text)).toEqual([null, 'from Mukilteo', TITLE]);
        expect(after.approval!.reading.credit).toBeNull();
        for (const words of [WORDS, 'Wren Example']) expect(held()).not.toContain(words);
    });

    test('seen again between two sweeps, its seven days start over', async () => {
        await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [reply]));
        sweep(0);
        send(sent('2026-11-19T22:00:00Z', [comment('101', WORDS), reply]));
        send(sent('2026-11-19T22:40:00Z', [reply]));
        sweep(7);
        expect(held()).toContain(WORDS);
        sweep(14);
        expect(held()).not.toContain(WORDS);
    });

    test('a reply missing for a week is erased from the report it was folded into', async () => {
        await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [comment('101', WORDS)]));
        sweep(0);
        sweep(7);
        const after = await only();
        expect(after).toMatchObject({gone: false, stale: true});
        expect(after.approval!.wordings.map(w => w.text)).toEqual([WORDS, null, TITLE]);
        expect(after.approval!.reading.credit).toBe('Wren Example');
    });

    test('the repair of a post, which deletes its rows and merges again, erases nothing', async () => {
        const approved = await changed(approve());
        send(sent('2026-11-12T23:00:00Z', [reply]));
        sweep(0);
        store.exec("DELETE FROM facebook_posts WHERE post_id = '900'");
        sweep(8);
        send(sent('2026-11-12T20:00:00Z', [comment('101', WORDS), reply]));
        sweep(9);
        expect(await only()).toMatchObject({stale: false, gone: false, approval: approved.approval});
    });

    test.each([
        ['a comment', [reply], [TITLE, LINE]],
        ['a reworded title', [comment('101', WORDS), reply], ['Thursday, November 12th - ORCAS (Saratoga Passage)', LINE]],
    ])('no approval rests on %s the latest send didn\'t have, however soon after', async (_, comments, lines) => {
        send(sent('2026-11-12T20:05:00Z', comments, lines));
        expect(await refused(approve())).toMatchObject({status: 409, reason: 'wording'});
    });

    test('but within the allowance for a sender\'s clock it does not yet show as gone', async () => {
        await changed(approve());
        send(sent('2026-11-12T20:05:00Z', [reply]));
        expect(await only()).toMatchObject({stale: true, gone: false});
    });
});

describe('a report already published (160)', () => {
    const KEY_PUBLISHED = {source: 'published' as const, published_id: 'maplify:whale_alert:264558'};
    const SAID = {...READER, time: {...READER.time, from: 'source' as const}, wordings: [], text_hash: '0123abcd'};
    const moved = {kind: 'dragged' as const, lon: -122.5, lat: 48.2, radius_m: 1500, reason: 'text' as const};
    const decide = (made: ChangeRequest['change'], base_version = 0, more: Partial<ChangeRequest> = {}): ChangeRequest =>
        ({report: KEY_PUBLISHED, base_version, change: made, day: '2026-11-12', reader_said: SAID, ...more});
    const ask = (body: unknown, who: Me | null = wren) => fetch(`${base}/api/review/published`, {method: 'POST', body: JSON.stringify(body),
        headers: {'content-type': 'application/json', origin: ORIGIN, ...cookie(who)}});
    const decided = async (on: string, ids: string[], who: Me = wren) =>
        (await (await ask({day: on, ids}, who)).json() as {reports: Decision[]}).reports;

    test('is corrected, moved and noted under its id on the site, and each change says what its source said', async () => {
        const time = {at: Date.parse('2026-11-12T19:00:00Z') / 1000, about: false};
        const first = await changed(decide({place: moved}));
        expect(first).toMatchObject({...KEY_PUBLISHED, post_id: null, comment_id: null, published_day: '2026-11-12', status: 'waiting',
            gone: false, stale: false, corrections: {place: moved}, said: SAID, can_undo: true});
        await changed(decide({time}, 1, {report: first.id}));
        await changed(decide({animals: {text: 'T137s', identifiers: ['T137s'], entity: 'SSA:0000002'}}, 2));
        await changed(decide({group: {with: ['maplify:cascadia:1'], not_with: ['facebook:101']}}, 3));
        const last = await changed(decide({note: 'n'}, 4, {reader_said: {...SAID, text_hash: 'ffffffff'}}), scott);
        expect(last).toMatchObject({version: 5, note: 'n', said: SAID, moved_by: {name: 'Peter'},
            corrections: {place: moved, time, animals: {text: 'T137s'}, group: {with: ['maplify:cascadia:1']}}});
        expect(await decided('2026-11-12', [KEY_PUBLISHED.published_id], scott)).toEqual([last]);
        const undone = await changed(decide({undo: true}, 5), scott);
        expect(undone).toMatchObject({note: null, corrections: {...last.corrections}});
        expect(Object.keys(undone.corrections).sort()).toEqual(['animals', 'group', 'place', 'time']);
        // and no post's decisions are any different for it
        expect((await day()).reports).toEqual([]);
    });

    test('a later change doesn’t hide what the source has said differently since a correction that stands', async () => {
        const said = (hash: string, lat: number) => ({reader_said: {...SAID, text_hash: hash, time: {...SAID.time, at: SAID.time.at + lat},
            places: [{name: 'x', lon: -122, lat: 48 + lat, roles: [], radius_m: null, kind: null, chosen: true}]}});
        const [a, b, c] = [said('0000000a', 0), said('0000000b', .1), said('0000000c', .2)];
        const time = {at: Date.parse('2026-11-12T19:00:00Z') / 1000, about: false};
        await changed(decide({time}, 0, a));
        // the time is as it was when corrected, and so is the text; the place, not corrected, as at the note
        const noted = {...b.reader_said, time: a.reader_said.time, text_hash: '0000000a'};
        expect((await changed(decide({note: 'n'}, 1, b))).said).toEqual(noted);
        // each correction has its own
        expect((await changed(decide({place: moved}, 2, b))).said).toEqual(noted);
        expect((await changed(decide({note: 'm'}, 3, c))).said).toEqual(noted);
        // putting the time back leaves the place's, and undoing that restores the time's
        expect((await changed(decide({time: null}, 4, c))).said).toEqual({...c.reader_said, places: b.reader_said.places, text_hash: '0000000b'});
        expect((await changed(decide({undo: true}, 5, c))).said).toEqual(noted);
        // with no correction left, it is what the source said at the latest change
        await changed(decide({time: null}, 6, c));
        expect((await changed(decide({place: null}, 7, c))).said).toEqual(c.reader_said);
    });

    test('its status can’t be decided, nor can it be approved with a correction', async () => {
        const approval = {wordings: WORDINGS, reading: READING, release: 'abc'};
        for (const status of ['approved', 'withheld', 'not_sighting', 'waiting'] as const)
            expect((await refused(decide({status}, 0, status === 'approved' ? {approval} : {}))).status).toBe(422);
        expect(await changed(decide({place: moved}, 0, {approval}))).toMatchObject({status: 'waiting', approval: null});
    });

    test('a hydrophone bout keeps its place and time; its animals can be corrected', async () => {
        const report = {source: 'published' as const, published_id: 'orcasound:bout_1:SSA:0000900'};
        const time = {at: READER.time.at, about: false};
        for (const made of [{place: moved}, {time}]) expect((await refused(decide(made, 0, {report}))).status).toBe(422);
        const noted = await changed(decide({note: 'n'}, 0, {report}));
        expect((await refused(decide({place: moved}, 1, {report: noted.id}))).status).toBe(422);
        expect((await changed(decide({animals: {text: 'J pod', identifiers: ['J pod'], entity: null}}, 1, {report}))).corrections).toHaveProperty('animals');
    });

    test('its time stays on its day and out of the future, however old the report', async () => {
        const at = (iso: string) => ({time: {at: Date.parse(iso) / 1000, about: false}});
        expect((await refused(decide(at('2026-11-13T19:00:00Z')))).status).toBe(400);
        const old = {...SAID, time: {...SAID.time, at: Date.parse('2019-06-02T19:00:00Z') / 1000}};
        expect((await changed(decide(at('2019-06-02T20:00:00Z'), 0, {day: '2019-06-02', reader_said: old}))).corrections.time).toBeDefined();
        const ahead = {...SAID, time: {...SAID.time, at: Date.parse('2099-06-02T19:00:00Z') / 1000}};
        expect((await refused(decide(at('2099-06-02T20:00:00Z'), 1, {day: '2099-06-02', reader_said: ahead}))).status).toBe(400);
    });

    test.each([
        ['no day', {day: undefined}], ['a day that is none', {day: 'today'}], ['no hash of its text', {reader_said: {...SAID, text_hash: undefined}}],
        ['its text for the hash', {reader_said: {...SAID, text_hash: WORDS}}], ['no id', {report: {...KEY_PUBLISHED, published_id: ''}}],
        ['a Facebook row’s id', {report: {...KEY_PUBLISHED, published_id: 'facebook:101'}}],
        ['an id too long to be one', {report: {...KEY_PUBLISHED, published_id: 'x'.repeat(5000)}}],
        ['itself to be with', {change: {group: {with: [KEY_PUBLISHED.published_id], not_with: []}}}],
    ])('400 for %s', async (_, more) => {
        expect((await refused({...decide({note: 'n'}), ...more})).status).toBe(400);
        expect(store.prepare('SELECT count(*) AS n FROM review_reports').get()).toMatchObject({n: 0});
    });

    test('a second curator’s first change on the same report meets the first’s', async () => {
        await changed(decide({note: 'n'}));
        expect(await refused(decide({place: moved}), scott)).toMatchObject({status: 409, reason: 'version', report: {note: 'n'}});
    });

    test('are read by id whatever their day, and by the day they were last shown on, once each', async () => {
        await changed(decide({note: 'n'}));
        const id = KEY_PUBLISHED.published_id;
        const notes = async (...asked: [string, string[]]) => (await decided(...asked)).map(d => d.note);
        expect(await notes('2026-11-20', [id])).toEqual(['n']);
        expect(await notes('2026-11-12', [])).toEqual(['n']);
        expect(await notes('2026-11-12', [id, id, 'maplify:cascadia:9'])).toEqual(['n']);
        expect(await notes('2026-11-20', ['maplify:cascadia:9'])).toEqual([]);
        // a change on another day's page takes it there
        await changed(decide({note: 'm'}, 1, {day: '2026-11-13'}));
        expect([await notes('2026-11-12', []), await notes('2026-11-13', [])]).toEqual([[], ['m']]);
    });

    test('are for curators only, and aren’t kept by the browser', async () => {
        for (const [who, status] of [[null, 401], [other, 403]] as const) {
            const response = await ask({day: '2026-11-12', ids: []}, who);
            expect([response.status, Object.keys(await response.json() as object)]).toEqual([status, ['error']]);
        }
        expect((await ask({day: '2026-11-12', ids: []})).headers.get('cache-control')).toBe('private, no-store');
        for (const body of [{}, {day: '2026-11-12'}, {day: 'x', ids: []}, {day: '2026-11-12', ids: [1]}, {day: '2026-11-12', ids: Array(5001).fill('a')}])
            expect((await ask(body)).status).toBe(400);
    });

    test('the sweep of missing comments’ words passes them by', async () => {
        await changed(decide({note: 'n'}));
        const before = await changed(decide({place: moved}, 1));
        sweepMissingWords(store, new Date('2027-01-01T00:00:00Z'));
        expect(await decided('2026-11-12', [])).toEqual([before]);
    });
});
