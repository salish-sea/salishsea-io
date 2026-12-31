/** The export of corrections (bd salish-quqf.3), on an invented store: real words are members' own. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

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
const READER: ChangeRequest['reader_said'] = {time: null, animals: [], places: [
    {name: 'Camano Head', lon: -122.37, lat: 48.06, roles: ['animals'], radius_m: 3700, kind: 'point', chosen: true}]};

let folder: string, file: string;
beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'export-corrections-'));
    file = path.join(folder, 'store.db');
});
afterEach(() => rmSync(folder, {recursive: true, force: true}));

/** A store with a corrected comment, line and reply, and changes that set no correction. */
function invented() {
    const store = openStore(file);
    const curator = me(store, signIn(store, {sub: 'c', name: 'Curator', email: null, email_verified: false, picture: null}))!.contributor.id;
    const send = (at: string, comments: FacebookComment[]) => void mergePost(store, seenOnce({lines: [TITLE, LINE], comments,
        media: [], collapsed: 0, cutShort: 0, sort: 'All comments', address: ADDRESS}, ADDRESS, new Date(at)));
    const reply = comment('102', 'Now off Hat Island', {kind: 'reply', replyTo: '101'});
    send('2026-11-12T20:00:00Z', [comment('101', WORDS), reply]);
    const change = (report: ChangeRequest['report'], made: Change, base_version: number, at: string) =>
        makeChange(store, curator, {report, base_version, change: made, reader_said: READER}, new Date(at));
    const key = (comment_id: string) => ({post_id: '900', source: 'comment' as const, comment_id});
    const moved = {kind: 'dragged' as const, lon: -122.5, lat: 48.2, radius_m: 3000, reason: 'context' as const};
    const first = change(key('101'), {place: moved}, 0, '2026-11-12T21:00:00Z');
    // The words are edited after the first correction; the second is made on the new ones.
    send('2026-11-12T22:00:00Z', [comment('101', `${WORDS} (edited)`), reply]);
    change(first.id, {animals: {text: 'T137s', identifiers: ['T137s'], entity: null}}, 1, '2026-11-12T23:00:00Z');
    change(first.id, {note: 'a note'}, 2, '2026-11-12T23:01:00Z');
    const line = change({post_id: '900', source: 'line', line_text: LINE, line_nth: 0}, {place: {kind: 'none'}}, 0, '2026-11-12T23:02:00Z');
    change(line.id, {undo: true}, 1, '2026-11-12T23:03:00Z');
    const place = {name: 'Hat Island', lon: -122.32, lat: 48.02, radiusKm: 2.8, kind: 'island', role: null};
    const answered = change(key('102'), {place: {kind: 'place', place, radius_m: 5000}}, 0, '2026-11-12T23:04:00Z');
    change(answered.id, {status: 'withheld'}, 1, '2026-11-12T23:05:00Z');
    store.close();
    return {curator, moved};
}

const run = () => execFileSync(process.execPath, [path.join(import.meta.dirname, 'export-corrections.ts')],
    {env: {...process.env, STORE_PATH: file}, encoding: 'utf8'}).trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>);

test('a line for each change that set a correction, with the words as they then read', () => {
    const {curator, moved} = invented();
    const before = readFileSync(file);
    const files = readdirSync(folder);
    const lines = run();
    expect(lines.map(l => [l['source'], l['comment_id'] ?? l['line_text'], l['version'], l['words'], l['stands']])).toEqual([
        ['comment', '101', 1, WORDS, true],
        ['comment', '101', 2, `${WORDS} (edited)`, true],
        // undone since
        ['line', LINE, 1, LINE, false],
        ['comment', '102', 1, 'Now off Hat Island', true],
    ]);
    expect(lines[0]).toMatchObject({post_id: '900', by: curator, at: '2026-11-12T21:00:00.000000Z', reader_said: READER,
        change: {place: moved}, gone: false});
    expect(lines[3]!['change']).toEqual({place: {kind: 'place', lon: -122.32, lat: 48.02, radius_m: 5000}});
    expect(JSON.stringify(lines)).not.toContain('Curator');
    expect(readFileSync(file)).toEqual(before);
    expect(readdirSync(folder)).toEqual(files);
});

test('leaves out the words of a comment since gone from its post', () => {
    invented();
    const store = openStore(file);
    mergePost(store, seenOnce({lines: [TITLE, LINE], comments: [], media: [], collapsed: 0, cutShort: 0, sort: 'All comments',
        address: ADDRESS}, ADDRESS, new Date('2026-11-13T20:00:00Z')));
    store.close();
    expect(run().filter(l => l['source'] === 'comment').map(l => [l['words'], l['gone']]))
        .toEqual([[null, true], [null, true], [null, true]]);
});

test('opens the store read-only', () => {
    invented();
    const store = openForExport(file);
    expect(() => store.exec('DELETE FROM review_changes')).toThrow(/readonly/);
    store.close();
});
