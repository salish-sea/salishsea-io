/** The export of corrections (bd salish-quqf.3), on an invented store: real words are members' own. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { textHash } from '../src/review-correction.ts';
import type { Change, ChangeRequest } from '../src/review-decision.ts';
import { openForExport } from './export-corrections.ts';
import { mergePost, seenOnce } from './facebook-merge.ts';
import type { FacebookComment } from './facebook-post.ts';
import { makeChange } from './review-store.ts';
import { openStore } from './store/store.ts';
import { me, signIn } from './users.ts';

const ADDRESS = {group: '1', post: '900'};
const TITLE = 'Thursday, November 12th - ORCAS (Port Susan)';
const LINE = '10:05 - Orcas off Kayak Point heading south.';
const WORDS = '10:25 passing Camano Head, heading north';
const comment = (id: string, text: string, over: Partial<FacebookComment> = {}): FacebookComment => ({
    id, text, at: Date.parse('2026-11-12T19:00:00Z') / 1000, exact: true, ago: '', author: 'Wren Example',
    kind: 'comment', replyTo: null, replyToName: null, media: [], ...over,
});
const wording = (kind: 'comment' | 'line' | 'title', id: string, text: string, seen = '20:00') =>
    ({kind, id, first_seen_at: `2026-11-12T${seen}:00.000000Z`, hash: textHash(text)});
const CAMANO = {name: 'Camano Head', lon: -122.37, lat: 48.06, roles: ['animals'], radius_m: 3700, kind: 'point', chosen: true};
const HAT = {name: 'Hat Island', lon: -122.32, lat: 48.02, roles: ['animals'], radius_m: 2800, kind: 'island', chosen: false};
const said = (...wordings: ChangeRequest['reader_said']['wordings']): ChangeRequest['reader_said'] =>
    ({time: null, animals: [], places: [CAMANO, HAT], wordings});

let folder: string, file: string;
beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'export-corrections-'));
    file = path.join(folder, 'store.db');
});
afterEach(() => rmSync(folder, {recursive: true, force: true}));

const REPLY = 'from Mukilteo';
const reply = () => comment('102', REPLY, {kind: 'reply', replyTo: '101'});
const send = (store: DatabaseSync, at: string, comments: FacebookComment[], lines = [TITLE, LINE]) => void mergePost(store,
    seenOnce({lines, comments, media: [], collapsed: 0, cutShort: 0, sort: 'All comments', address: ADDRESS}, ADDRESS, new Date(at)));
const key = (comment_id: string) => ({post_id: '900', source: 'comment' as const, comment_id});
const LINE_KEY = {post_id: '900', source: 'line' as const, line_text: LINE, line_nth: 0};
const moved = {kind: 'dragged' as const, lon: -122.5, lat: 48.2, radius_m: 3000, reason: 'context' as const};

/** A store with two comments and a line, and a way to change their reports, one a minute. */
function invented() {
    const store = openStore(file);
    const curator = me(store, signIn(store, {sub: 'c', name: 'Curator', email: null, email_verified: false, picture: null}))!.contributor.id;
    send(store, '2026-11-12T20:00:00Z', [comment('101', WORDS), reply()]);
    let minute = 0;
    const versions = new Map<string, {id: string, version: number}>();
    const change = (report: ChangeRequest['report'] & object, made: Change, reader = said(wording('comment', '101', WORDS),
        wording('comment', '102', REPLY), wording('title', '0', TITLE)), approval?: ChangeRequest['approval']) => {
        const at = new Date(Date.parse('2026-11-12T21:00:00Z') + 60_000 * minute++);
        const had = versions.get(JSON.stringify(report));
        const made_ = makeChange(store, curator, {report: had?.id ?? report, base_version: had?.version ?? 0, change: made,
            reader_said: reader, ...(approval && {approval})}, at);
        versions.set(JSON.stringify(report), {id: made_.id, version: made_.version});
    };
    const approval = {wordings: [{kind: 'comment' as const, id: '101', text: WORDS}], release: 'abc', reading: {
        time: {at: Date.parse('2026-11-12T18:25:00Z') / 1000, until: null, from: 'text' as const, exact: true},
        place: {name: 'Camano Head', lon: CAMANO.lon, lat: CAMANO.lat, radiusKm: 3.7, kind: 'point', role: null},
        animals: [], heading: null, behaviour: [], credit: null}};
    return {store, curator, change, approval};
}

const run = () => execFileSync(process.execPath, [path.join(import.meta.dirname, 'export-corrections.ts')],
    {env: {...process.env, STORE_PATH: file}, encoding: 'utf8'}).trim().split('\n').map(l => JSON.parse(l) as Record<string, any>);

test('a line for each correction and approval, with every wording the reading rested on', () => {
    const {store, curator, change, approval} = invented();
    change(key('101'), {status: 'approved'}, undefined, approval);
    change(key('101'), {note: 'a private note'});
    change(key('101'), {place: moved}, undefined, approval);
    change(key('102'), {status: 'withheld'});
    store.close();
    const before = readFileSync(file);
    const lines = run();
    expect(lines.map(l => [l['kind'], l['version'], l['stands']]))
        .toEqual([['approval', 1, {status: true}], ['correction', 3, {place: true}]]);
    expect(lines[0]).toMatchObject({corrected_now: ['place'], wording_current: true});
    // What a reader needs of each wording, and no name.
    expect(lines[0]!['wordings'][1]).toMatchObject({reply_to: '101', posted_at: expect.stringMatching(/^2026-11-12T19/), exact: true,
        position: 1});
    expect(lines[0]!['wordings'][2]).toMatchObject({kind: 'title', position: 0});
    expect(JSON.stringify(lines)).not.toContain('Wren Example');
    expect(lines[0]).toMatchObject({post_id: '900', source: 'comment', comment_id: '101', by: curator, at: '2026-11-12T21:00:00.000000Z',
        change: {status: 'approved'}, corrected: [], gone: false, reader_said: {places: [CAMANO, HAT]}});
    expect(lines[0]!['reader_said']).not.toHaveProperty('wordings');
    expect(lines[0]!['wordings'].map((w: {kind: string, id: string, text: string}) => [w.kind, w.id, w.text]))
        .toEqual([['comment', '101', WORDS], ['comment', '102', REPLY], ['title', '0', TITLE]]);
    expect(lines[1]).toMatchObject({change: {place: moved}, place: {choice: 'moved', offered: null, changed: 'position'}});
    expect(JSON.stringify(lines)).not.toMatch(/private note|Curator/);
    expect(readFileSync(file)).toEqual(before);
});

test('the words are the ones the curator saw, whatever the comment has said since or between', () => {
    const {store, change} = invented();
    // Edited, edited back, and edited again, while the curator's page showed the first wording.
    send(store, '2026-11-12T20:20:00Z', [comment('101', `${WORDS} (edit)`), reply()]);
    send(store, '2026-11-12T20:40:00Z', [comment('101', WORDS), reply()]);
    change(key('101'), {place: moved}, said(wording('comment', '101', WORDS)));
    send(store, '2026-11-12T22:00:00Z', [comment('101', 'something else'), reply()]);
    change(key('101'), {animals: {text: 'T137s', identifiers: ['T137s'], entity: null}},
        said(wording('comment', '101', `${WORDS} (edit)`, '20:20')));
    store.close();
    expect(run().map(l => [l['wordings'][0].text, l['wordings'][0].first_seen_at, l['wording_current']])).toEqual([
        [WORDS, '2026-11-12T20:00:00.000000Z', false], [`${WORDS} (edit)`, '2026-11-12T20:20:00.000000Z', false]]);
});

test('only the latest change that set a field stands: put back, set again, undone or noted', () => {
    const {store, change} = invented();
    const there = {...moved, reason: 'text' as const};
    const animals = {text: 'T137s', identifiers: ['T137s'], entity: null};
    change(key('101'), {place: there});          // 1
    change(key('101'), {place: null});           // 2
    change(key('101'), {place: there});          // 3
    change(key('101'), {animals});               // 4
    change(key('101'), {status: 'withheld'});    // 5
    change(key('101'), {note: 'n'});             // 6
    change(key('102'), {place: there});          // 1
    change(key('102'), {place: moved});          // 2
    change(key('102'), {undo: true});            // 3: the first stands again
    change(LINE_KEY, {place: {kind: 'none'}});   // 1
    change(LINE_KEY, {undo: true});              // 2
    store.close();
    expect(run().map(l => [l['comment_id'] ?? 'line', l['version'], l['stands']])).toEqual([
        ['101', 1, {place: false}], ['101', 3, {place: true}], ['101', 4, {animals: true}],
        ['102', 1, {place: true}], ['102', 2, {place: false}], ['line', 1, {place: false}]]);
});

test('a change to words since edited leaves what was decided of the earlier words standing', () => {
    const {store, change, approval} = invented();
    const edited = `${WORDS} (edit)`;
    const after = said(wording('comment', '101', edited, '22:00'));
    change(key('101'), {status: 'approved'}, undefined, approval);   // 1
    change(key('101'), {place: moved}, undefined, approval);         // 2
    send(store, '2026-11-12T22:00:00Z', [comment('101', edited), reply()]);
    const again = {...approval, wordings: [{kind: 'comment' as const, id: '101', text: edited}]};
    change(key('101'), {status: 'approved'}, after, again);          // 3
    change(key('101'), {place: {kind: 'none'}}, after, again);       // 4
    store.close();
    expect(run().map(l => [l['version'], l['stands'], l['wording_current'], l['corrected_now']])).toEqual([
        [1, {status: true}, false, ['place']], [2, {place: true}, false, undefined],
        // The place withdrew the approval of the same words.
        [3, {status: false}, true, ['place']], [4, {place: true}, true, undefined]]);
});

test('a correction of other words does not count against an approval', () => {
    const {store, change, approval} = invented();
    change(key('101'), {status: 'approved'}, undefined, approval);
    send(store, '2026-11-12T22:00:00Z', [comment('101', 'reworded'), reply()]);
    change(key('101'), {place: moved}, said(wording('comment', '101', 'reworded', '22:00')), approval);
    store.close();
    expect(run()[0]).toMatchObject({stands: {status: true}, corrected: [], corrected_now: [], wording_current: false});
});

test('a moved report’s approval says its group was corrected', () => {
    const {store, change, approval} = invented();
    change(key('101'), {group: {with: [], not_with: ['facebook:102']}});
    change(key('101'), {status: 'approved'}, undefined, approval);
    store.close();
    expect(run()).toMatchObject([{change: {group: {with: [], not_with: ['facebook:102']}}, stands: {group: true}},
        {kind: 'approval', corrected: ['group'], corrected_now: ['group']}]);
});

test('names the offered place chosen, where two are at one point', () => {
    const {store, change} = invented();
    const twin = {...CAMANO, name: 'Camano Point', chosen: false};
    const reader = {...said(wording('comment', '101', WORDS)), places: [CAMANO, twin], release: 'abc123'};
    change(key('101'), {place: {kind: 'place', place: {name: twin.name, lon: twin.lon, lat: twin.lat, radiusKm: 3.7, kind: 'point', role: null}}}, reader);
    store.close();
    expect(run()[0]).toMatchObject({change: {place: {name: 'Camano Point', offered: 1}}, place: {offered: 1}, reader_said: {release: 'abc123'}});
});

test('an approval stands only while no later change of the status was made to its words', () => {
    const {store, change, approval} = invented();
    change(key('101'), {place: moved});
    change(key('101'), {status: 'approved'}, undefined, approval);   // 2
    change(key('101'), {status: 'withheld'});
    change(key('101'), {status: 'approved'}, undefined, approval);   // 4
    change(key('101'), {status: 'waiting'});
    change(key('101'), {undo: true});
    store.close();
    expect(run().filter(l => l['kind'] === 'approval').map(l => [l['version'], l['stands'], l['corrected']]))
        .toEqual([[2, {status: false}, ['place']], [4, {status: true}, ['place']]]);
});

test('says what a correction of the place chose and what it changed', () => {
    const {store, change} = invented();
    const place = (p: typeof CAMANO) => ({name: p.name, lon: p.lon, lat: p.lat, radiusKm: p.radius_m / 1000, kind: p.kind, role: null});
    const each: Change['place'][] = [
        {kind: 'place', place: place(CAMANO), radius_m: 5000},
        {kind: 'place', place: place(HAT)},
        {kind: 'place', place: place(HAT), radius_m: 3700},
        {kind: 'none'},
        {...moved, lon: CAMANO.lon, lat: CAMANO.lat, area_set: true},
        {...moved, lon: CAMANO.lon, lat: CAMANO.lat},
    ];
    for (const p of each) change(key('101'), {place: p});
    store.close();
    expect(run().map(l => l['place'])).toEqual([
        {choice: 'offered', offered: 0, changed: 'area'},
        {choice: 'offered', offered: 1, changed: 'both'},
        {choice: 'offered', offered: 1, changed: 'position'},
        {choice: 'none', offered: null, changed: 'position'},
        {choice: 'moved', offered: null, changed: 'area'},
        {choice: 'moved', offered: null, changed: 'none'},
    ]);
});

test('reads a change kept before areas and wordings were: a moved point was 1,500 m', () => {
    const {store, change} = invented();
    change(key('101'), {place: moved});
    const old = {time: null, animals: [], places: [{name: 'Camano Head', lon: CAMANO.lon, lat: CAMANO.lat, roles: []}]};
    store.prepare('UPDATE review_changes SET change = ?, reader_said = ?').run(
        JSON.stringify({place: {kind: 'dragged', lon: -122.5, lat: 48.2, reason: 'text'}}), JSON.stringify(old));
    store.close();
    expect(run()[0]).toMatchObject({change: {place: {radius_m: 1500}}, place: {choice: 'moved', changed: null},
        wordings: null, wording_current: null, stands: {place: true}});
});

test('with no wordings kept, any later change withdraws, and an approval needs the report approved', () => {
    const {store, change, approval} = invented();
    change(key('101'), {status: 'approved'}, undefined, approval);
    change(key('101'), {place: {kind: 'none'}}, undefined, approval);
    // As changes were kept before: no wordings, and no record of the approval being withdrawn.
    store.prepare('UPDATE review_changes SET reader_said = NULL').run();
    store.prepare(`UPDATE review_changes SET change = json_remove(change, '$.status') WHERE version = 2`).run();
    store.close();
    expect(run()[0]).toMatchObject({kind: 'approval', stands: {status: false}, corrected_now: ['place']});
});

test('gives no words of a comment or a line since gone from its post', () => {
    const {store, change} = invented();
    change(key('101'), {place: moved});
    change(LINE_KEY, {place: {kind: 'none'}}, said(wording('line', '0', LINE), wording('title', '0', TITLE)));
    send(store, '2026-11-13T20:00:00Z', [reply()], [TITLE]);
    store.close();
    const lines = run();
    expect(lines.map(l => [l['source'], l['gone'], l['wordings'].map((w: {text: string | null, gone: boolean}) => [w.text, w.gone])])).toEqual([
        ['comment', true, [[null, true], [REPLY, false], [TITLE, false]]],
        ['line', true, [[null, true], [TITLE, false]]],
    ]);
    expect(JSON.stringify(lines)).not.toContain('Kayak Point');
});

test('opens the store read-only', () => {
    invented().store.close();
    const store = openForExport(file);
    expect(() => store.exec('DELETE FROM review_changes')).toThrow(/readonly/);
    store.close();
});

test('a correction of a report already published is left out: no reading of a post is scored by it', () => {
    const {store, curator, change} = invented();
    change(key('101'), {place: moved});
    makeChange(store, curator, {report: {source: 'published', published_id: 'maplify:cascadia:1'}, base_version: 0, change: {place: moved},
        day: '2026-11-12', reader_said: {...said(), text_hash: '0123abcd'}}, new Date('2026-11-12T22:00:00Z'));
    store.close();
    expect(run().map(l => l['comment_id'])).toEqual(['101']);
});
