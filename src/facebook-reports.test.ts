/** reportsOf on a made-up post: the names, the text and the places' positions are all invented. */

import { describe, expect, test } from 'vitest';
import { maskNames, namedIn } from './facebook-names.ts';
import type { Row } from './facebook-rows.ts';
import type { SeenComment, SeenLine, SeenPost } from './facebook-merged-post.ts';
import { currentWording, reportsOf, standingTextsOf } from './facebook-reports.ts';
import { placeFinder, type FinderPlace } from './place-finder.ts';

const SENT = '2026-11-12T20:00:00.000000Z';
const seen = {firstSeenAt: SENT, lastSeenAt: SENT};
const place = (name: string, kind: string, lon = -122.4, lat = 48.1): FinderPlace => ({name, kind, lon, lat, zoom: 11, otherNames: []});
const find = placeFinder([
    place('Camano Head', 'point'), place('Camano Head', 'water', -123, 48.6), place('Kayak Point', 'point'),
    place('Freeland', 'town'), place('Clinton', 'town'), place('Mukilteo', 'town'), place('April Point', 'point'),
]);

const line = (text: string, position: number): SeenLine => ({...seen, text, nth: 0, position});
let position = 0;
const comment = (id: string, author: string, text: string, extra: Partial<SeenComment> = {}): SeenComment => ({
    ...seen, id, replyTo: null, replyToName: '', author, position: position++, postedAt: '2026-11-12T19:30:00.000000Z', exact: false,
    ago: '30 minutes ago', media: [], texts: [{...seen, text, cutShort: false}], ...extra,
});
const reply = (id: string, to: string, author: string, text: string, extra: Partial<SeenComment> = {}) =>
    comment(id, author, text, {replyTo: to, ...extra});

const STANDING = 'Please stay well away from the whales: see the rules for boats and where to watch from shore.';
const post: SeenPost = {
    ...seen, postId: '900', groupId: '1', media: [], linesSeenAt: SENT, commentsSeenAt: SENT,
    lines: [
        line('Thursday, November 12th - ORCAS (Port Susan)', 0),
        line('10:30 - Orcas off Kayak Point heading south.', 1),
        line('Wren Clinton', 2),
        line('EDIT W/ IDs - T137s', 3),
        line(STANDING, 4),
    ],
    comments: [
        comment('1', 'Dana Freeland', 'They are off Camano Head heading north', {exact: true}),
        reply('2', '1', 'Orca Network', 'Dana Freeland thanks! time, 9:22'),
        comment('3', 'Robin Example', 'Blows going by 11:05, heading north'),
        reply('4', '3', 'Orca Network', 'Robin Example where are you viewing from?'),
        reply('5', '3', 'Robin Example', 'Orca Network seeing them from Mukilteo', {replyToName: 'Orca Network'}),
        comment('6', 'Kit Sample', 'Wren saw them off Freeland, thanks Freeland! 12:00-12:20', {
            texts: [
                {...seen, firstSeenAt: '2026-11-12T19:00:00.000000Z', lastSeenAt: '2026-11-12T19:00:00.000000Z', text: 'Wren saw them off Freeland, thanks Freeland! 12:00-12:20', cutShort: false},
                {...seen, text: 'Wren saw them off Fre', cutShort: true},
            ],
        }),
        comment('7', 'Lee Listener', 'Still visible off Clinton', {exact: true}),
        comment('8', 'Gone Person', 'Orcas off April Point', {lastSeenAt: '2026-11-12T18:00:00.000000Z'}),
    ],
};

const epoch = (local: string) => Date.parse(`2026-11-12T${local}:00-08:00`) / 1000;

describe('reportsOf', () => {
    const {title, reports} = reportsOf(post, find, standingTextsOf([post, {...post, postId: '901'}]));
    const byKey = new Map(reports.map((r) => [r.key, r]));
    const names = (key: string) => byKey.get(key)!.places.map((p) => p.name);

    test('the title, and the reports in position order', () => {
        expect(title).toMatchObject({date: '2026-11-12', kind: 'orcas', region: 'Port Susan'});
        // not the title, the credit, the edit, the standing text, the staff's replies, the folded reply or the deleted comment
        expect(reports.map((r) => r.key)).toEqual(['900:0:10:30 - Orcas off Kayak Point heading south.', '1', '3', '6', '7']);
        expect(reports.map((r) => r.row)).toEqual(['line', 'comment', 'comment', 'comment', 'comment']);
    });

    test('the time, and where it came from', () => {
        expect(reports[0]!.time).toEqual({at: epoch('10:30'), until: null, from: 'text', clock: '10:30', exact: true});
        // the staff's reply says when the comment was posted
        expect(byKey.get('1')!.time).toEqual({at: epoch('09:22'), until: null, from: 'posted', clock: '09:22', exact: true});
        expect(byKey.get('6')!.time).toMatchObject({at: epoch('12:00'), until: epoch('12:20'), from: 'text'});
        expect(byKey.get('7')!.time).toEqual({at: Date.parse('2026-11-12T19:30:00Z') / 1000, until: null, from: 'posted', clock: null, exact: true});
    });

    test('a comment posted after midnight keeps the day it was posted', () => {
        const late = reportsOf({...post, comments: [
            comment('20', 'Dana Freeland', 'Still off Camano Head', {exact: true, postedAt: '2026-11-13T08:05:00.000000Z'}),
            reply('21', '20', 'Orca Network', 'thanks! time, 00:05'),
        ]}, find);
        expect(late.reports.find((r) => r.key === '20')!.time!.at).toBe(Date.parse('2026-11-13T00:05:00-08:00') / 1000);
    });

    test('places keep their roles, spans and namesakes; animals are borrowed from the post', () => {
        const one = byKey.get('1')!;
        expect(one.places).toHaveLength(1);
        expect(one.places[0]).toMatchObject({name: 'Camano Head', kind: 'point', roles: ['animals'], spans: [[13, 24]]});
        expect(one.places[0]!.places!.map((p) => p.kind)).toEqual(['point', 'water']);
        expect(one.reading.direction).toBe('north');
        expect(one.borrowed).toEqual({labels: ['T137s'], from: 'post'});
    });

    test("an observer's untimed reply to a question is part of their report", () => {
        const three = byKey.get('3')!;
        expect(three.places).toEqual([]);
        expect(three.folded).toEqual([{key: '5', text: 'Orca Network seeing them from Mukilteo', read: 'seeing them from Mukilteo', offset: 13}]);
        expect(three.thread!.places).toMatchObject([{name: 'Mukilteo', roles: ['observer'], reply: {key: '5', read: 'seeing them from Mukilteo'}}]);
        expect(three.thread!.from).toEqual(['5']);
    });

    test("people's names are not places, and the same word after a placing word still is", () => {
        const six = byKey.get('6')!;
        expect(names('6')).toEqual(['Freeland']);
        expect(six.places[0]!.spans).toEqual([[18, 26]]);
        expect(six.text).toBe('Wren saw them off Freeland, thanks Freeland! 12:00-12:20');
        expect(six.cutShort).toBe(false);
        expect(names('7')).toEqual(['Clinton']);
    });

    test('a post with no dated title has no reports', () => {
        expect(reportsOf({...post, lines: [line('A note about the group', 0)]}, find)).toEqual({title: null, reports: []});
    });

    test('a line or comment seen by a send within the clock allowance is not gone', () => {
        const late = '2026-11-12T20:05:00.000000Z';
        const again = reportsOf({...post, commentsSeenAt: late}, find);
        expect(again.reports.map((r) => r.key)).toContain('7');
    });

    test('the current wording is the latest whole one', () => {
        const whole = {...seen, text: 'whole', cutShort: false};
        const cut = {...seen, lastSeenAt: '2027-01-01T00:00:00.000000Z', text: 'cut', cutShort: true};
        expect(currentWording({texts: [cut, whole]})!.text).toBe('whole');
        expect(currentWording({texts: [cut]})!.text).toBe('cut');
    });
});

describe('namedIn', () => {
    test('a thanks to two people names both', () => {
        const row = {key: 'a', text: 'Huge Thanks To Wren Clinton And Sam Sample'} as Row;
        expect(namedIn([row], new Map([['a', 'thanks']]))).toEqual(['Wren Clinton', 'Sam Sample']);
    });
});

describe('maskNames', () => {
    test('a letter of two code units keeps its width', () => {
        const text = '\u{20BB7}\u7530 \u592A\u90CE: off Clinton';
        expect(maskNames(text, ['\u{20BB7}\u7530 \u592A\u90CE'])).toHaveLength(text.length);
    });

    test('keeps every offset, hiding full names anywhere and single names only where they are a person', () => {
        const names = ['Dana Freeland', 'April Point'];
        expect(maskNames('April Point, off Freeland', names)).toBe('xxxxx xxxxx, off Freeland');
        expect(maskNames('thanks Dana and Freeland!', names)).toBe('thanks xxxx and xxxxxxxx!');
        expect(maskNames('Freeland saw them', names)).toBe('xxxxxxxx saw them');
        expect(maskNames('the boat off Freeland reported them', names)).toBe('the boat off Freeland reported them');
    });
});
