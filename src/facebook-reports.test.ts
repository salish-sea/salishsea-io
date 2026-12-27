/** reportsOf on a made-up post: the names, the text and the places' positions are all invented. */

import { describe, expect, test } from 'vitest';
import { loneName, maskNames, namedIn } from './facebook-names.ts';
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
    place('Port Townsend', 'town'), place('San Juan Island', 'island'), place('Whidbey Island', 'island'), place('Edmonds', 'town'),
    place('Kingston', 'town'), place('Langley', 'town'),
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
        comment('1', 'Dana Freeland', 'They are off Camano Head heading north'),
        reply('2', '1', 'Orca Network', 'Dana Freeland thanks! time, 9:22'),
        comment('3', 'Robin Example', 'Blows going by 11:05, heading north'),
        reply('4', '3', 'Orca Network', 'Robin Example where are you viewing from?'),
        reply('5', '3', 'Robin Example', 'Orca Network seeing them from Mukilteo', {replyToName: 'Orca Network'}),
        comment('6', 'Kit Sample', 'Wren saw them off Freeland, thanks Freeland! 10:00-10:20', {
            texts: [
                {...seen, firstSeenAt: '2026-11-12T19:00:00.000000Z', lastSeenAt: '2026-11-12T19:00:00.000000Z', text: 'Wren saw them off Freeland, thanks Freeland! 10:00-10:20', cutShort: false},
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
        // the staff's reply says when the comment was posted, where Facebook gives no exact time
        expect(byKey.get('1')!.time).toEqual({at: epoch('09:22'), until: null, from: 'posted', clock: '09:22', exact: true});
        expect(byKey.get('6')!.time).toMatchObject({at: epoch('10:00'), until: epoch('10:20'), from: 'text'});
        expect(byKey.get('7')!.time).toEqual({at: Date.parse('2026-11-12T19:30:00Z') / 1000, until: null, from: 'posted', clock: null, exact: true});
    });

    test('a comment posted after midnight keeps the day it was posted', () => {
        const late = reportsOf({...post, comments: [
            comment('20', 'Dana Freeland', 'Still off Camano Head', {postedAt: '2026-11-13T08:10:00.000000Z'}),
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

    test("an observer's answer to a question is part of their report", () => {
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
        expect(six.text).toBe('Wren saw them off Freeland, thanks Freeland! 10:00-10:20');
        expect(six.cutShort).toBe(false);
        expect(names('7')).toEqual(['Clinton']);
    });

    test('a post with no title this reads is read all the same, on the day it was first seen', () => {
        const untitled = reportsOf({...post, lines: [line('A note about the group', 0)]}, find);
        expect(untitled.title).toBeNull();
        expect(untitled.date).toBe('2026-11-12');
        expect(untitled.reports.map((r) => r.key)).toContain('1');
        expect(untitled.others).toContainEqual(expect.objectContaining({kind: 'note', text: 'A note about the group'}));
    });

    test('titles with the weekday or the month cut short give the day', () => {
        for (const title of ['Thurs, Nov 12 - ORCAS', 'Thursday Nov 12 - ORCAS', 'Thu. Nov. 12th ~ Orcas'])
            expect(reportsOf({...post, lines: [line(title, 0)]}, find).title).toMatchObject({date: '2026-11-12', kind: 'orcas'});
    });

    test('what is left out is listed with why', () => {
        const kinds = new Map(reportsOf(post, find).others.map((o) => [o.key, o.kind]));
        expect(kinds.get('4')).toBe('question');
        expect(kinds.get('2')).toBe('staff time');
        expect(kinds.get('5')).toBe('folded');
        expect(kinds.get('8')).toBe('deleted');
        expect(kinds.get('900:0:Wren Clinton')).toBe('credit');
    });

    test('a comment or line is gone only if last seen over twenty minutes before a send that would have carried it', () => {
        const early = '2026-11-12T19:45:00.000000Z', much = '2026-11-12T19:35:00.000000Z';
        const at = (lastSeenAt: string) => reportsOf({...post,
            lines: [post.lines[0]!, {...line('10:30 - Orcas off Kayak Point', 1), lastSeenAt}],
            comments: [comment('30', 'Lee Listener', 'Still visible off Clinton', {lastSeenAt})]}, find).reports.map((r) => r.key);
        expect(at(early)).toEqual(['900:0:10:30 - Orcas off Kayak Point', '30']);
        expect(at(much)).toEqual([]);
    });

    test('the current wording is the whole one seen last', () => {
        const whole = {...seen, text: 'whole', cutShort: false};
        const older = {...seen, lastSeenAt: '2026-11-12T19:00:00.000000Z', text: 'zz older', cutShort: false};
        const cut = {...seen, lastSeenAt: '2027-01-01T00:00:00.000000Z', text: 'cut', cutShort: true};
        expect(currentWording({texts: [older, cut, whole]})!.text).toBe('whole');
        expect(currentWording({texts: [cut]})!.text).toBe('cut');
    });
});

describe('reportsOf, threads', () => {
    const read = (...comments: SeenComment[]) => reportsOf({...post, comments}, find);
    const of = (result: ReturnType<typeof read>, key: string) => result.reports.find((r) => r.key === key)!;

    test('only the first reply after a question is folded; a later sighting stays a report', () => {
        const got = read(
            comment('40', 'Robin Example', 'Blows off Camano Head'),
            reply('41', '40', 'Orca Network', 'Robin Example what time was this?'),
            reply('42', '40', 'Robin Example', '11:05'),
            reply('43', '40', 'Robin Example', 'They are back, off Clinton heading south now'),
        );
        expect(got.reports.map((r) => r.key).filter((k) => k.startsWith('4'))).toEqual(['40', '43']);
        expect(of(got, '40').folded.map((f) => f.key)).toEqual(['42']);
        expect(of(got, '40').time).toEqual({at: epoch('11:05'), until: null, from: 'reply', clock: '11:05', exact: true});
        expect(of(got, '43').places.map((p) => p.name)).toEqual(['Clinton']);
        expect(of(got, '43').reading.direction).toBe('south');
        // the later sighting gives the first report neither its place nor its heading
        expect(of(got, '40').thread).toMatchObject({direction: null, places: []});
        expect(of(got, '40').thread!.from).toEqual(['42']);
    });

    test("an observer's reply that adds to their report is part of it", () => {
        const got = read(
            comment('100', 'Robin Example', 'Blows off Camano Head'),
            reply('101', '100', 'Robin Example', 'Viewing from Mukilteo'),
            reply('102', '100', 'Robin Example', 'Js so far'),
            reply('103', '100', 'Robin Example', 'heading north'),
            reply('104', '100', 'Robin Example', 'Across from Kayak Point'),
        );
        expect(got.reports.map((r) => r.key).filter((k) => k.startsWith('10'))).toEqual(['100']);
        expect(of(got, '100').folded.map((f) => f.key)).toEqual(['101', '102', '103', '104']);
        expect(of(got, '100').thread).toMatchObject({direction: 'north', animals: ['J pod']});
        expect(of(got, '100').thread!.places.map((p) => p.name)).toEqual(['Mukilteo', 'Kayak Point']);
        expect(got.others.filter((o) => o.key === '102')).toEqual([expect.objectContaining({kind: 'folded', into: '100'})]);
    });

    test("an observer's later sighting stands alone, by its clock or its words", () => {
        for (const text of ['1250 off Clinton heading south', 'They are back, off Clinton heading south', 'Off Clinton again heading south']) {
            const got = read(comment('110', 'Robin Example', 'Blows off Camano Head'), reply('111', '110', 'Robin Example', text));
            expect(got.reports.map((r) => r.key).filter((k) => k.startsWith('11'))).toEqual(['110', '111']);
            expect(of(got, '110')).toMatchObject({thread: null, folded: []});
            expect(of(got, '111').places.map((p) => p.name)).toEqual(['Clinton']);
        }
    });

    test('a reply that is a report of its own keeps its time to itself', () => {
        const got = read(
            comment('50', 'Robin Example', 'Orcas off Kayak Point', {exact: true, postedAt: '2026-11-12T19:40:00.000000Z'}),
            reply('51', '50', 'Robin Example', '1250 now off Camano Head heading south', {postedAt: '2026-11-12T20:55:00.000000Z'}),
        );
        expect(of(got, '50').time).toMatchObject({at: epoch('11:40'), from: 'posted', clock: null});
        expect(of(got, '51').time).toMatchObject({at: epoch('12:50'), from: 'text'});
    });

    test("the staff's time goes to the row the staff's reply answers", () => {
        const got = read(
            comment('60', 'Dana Freeland', 'Orcas off Kayak Point'),
            reply('61', '60', 'Kit Sample', 'Now off Camano Head'),
            reply('62', '60', 'Orca Network', 'Kit Sample thanks! time, 11:15am', {replyToName: 'Kit Sample'}),
        );
        expect(of(got, '61').time).toMatchObject({at: epoch('11:15'), from: 'posted'});
        expect(of(got, '60').time).toMatchObject({clock: null, exact: false});
    });

    test('a question moved after the comment it asks about keeps its answer after it', () => {
        const got = read(
            comment('75', 'Robin Example', 'Blows off Camano Head', {position: 3}),
            reply('76', '75', 'Orca Network', 'Robin Example what time was this?', {position: 1, replyToName: 'Robin Example'}),
            reply('77', '75', 'Robin Example', '11:05', {position: 2}),
        );
        expect(of(got, '75').folded.map((f) => f.key)).toEqual(['77']);
        expect(of(got, '75').time).toMatchObject({at: epoch('11:05'), from: 'reply'});
    });

    test("the staff's time reaches the person's latest reply by when it was seen, not by position", () => {
        const at = (time: string) => ({firstSeenAt: `2026-11-12T${time}:00.000000Z`});
        const got = read(
            comment('120', 'Dana Freeland', 'Orcas off Kayak Point', {position: 0, ...at('19:00')}),
            reply('121', '120', 'Kit Sample', 'Now off Mukilteo', {position: 2, ...at('19:05')}),
            reply('122', '120', 'Kit Sample', 'Now off Camano Head', {position: 1, ...at('19:10')}),
            reply('123', '120', 'Orca Network', 'Kit Sample thanks! time, 11:15am', {position: 3, replyToName: 'Kit Sample', ...at('19:20')}),
        );
        expect(of(got, '122').time).toMatchObject({at: epoch('11:15'), from: 'posted'});
        expect(of(got, '121').time).toMatchObject({clock: null});
    });

    test('an answer is read after its question though the question was seen later', () => {
        const at = (time: string) => ({firstSeenAt: `2026-11-12T${time}:00.000000Z`});
        const got = read(
            comment('125', 'Robin Example', 'Blows off Camano Head', {position: 0, ...at('19:00')}),
            reply('126', '125', 'Orca Network', 'Robin Example what time was this?', {position: 1, replyToName: 'Robin Example', ...at('19:30')}),
            reply('127', '125', 'Robin Example', '11:05', {position: 2, replyToName: 'Orca Network', ...at('19:10')}),
        );
        expect(of(got, '125').folded.map((f) => f.key)).toEqual(['127']);
    });

    test('a reply carried only by an older send still follows what it answers', () => {
        const got = read(
            comment('70', 'Robin Example', 'Blows off Camano Head', {position: 0}),
            reply('71', '70', 'Orca Network', 'Robin Example where from?', {position: 5, replyToName: 'Robin Example'}),
            reply('72', '70', 'Robin Example', 'From Mukilteo', {position: 1, replyToName: 'Orca Network'}),
        );
        expect(of(got, '70').folded.map((f) => f.key)).toEqual(['72']);
    });
});

describe('reportsOf, times', () => {
    const at = (day: number, local: string) => Date.parse(`2026-11-${day}T${local}:00-08:00`) / 1000;
    const posted = (day: number, local: string) => new Date(at(day, local) * 1000).toISOString().replace('Z', '000Z');
    const time = (text: string, extra: Partial<SeenComment>, ...more: SeenComment[]) =>
        reportsOf({...post, comments: [comment('80', 'Lee Listener', text, extra), ...more]}, find).reports.find((r) => r.key === '80')!.time;

    test('a clock with no am or pm is the latest that is not after the comment was posted', () => {
        expect(time('2:05 passing Mukilteo southbound', {exact: true, postedAt: posted(12, '14:10')})).toMatchObject({at: at(12, '14:05'), clock: '14:05', from: 'text'});
        expect(time('2:05 passing Mukilteo southbound', {ago: '2 hours ago', postedAt: posted(12, '14:10')})).toMatchObject({at: at(12, '14:05')});
        // by a sender's clock a little slow
        expect(time('2:15 off Mukilteo', {exact: true, postedAt: posted(12, '14:10')})).toMatchObject({at: at(12, '14:15')});
    });

    test("a line's clock is on the title's day, and not after the line was first seen", () => {
        const line2 = (text: string, firstSeenAt: string) => reportsOf({...post, comments: [],
            lines: [post.lines[0]!, {...line(text, 1), firstSeenAt}]}, find).reports[0]!.time;
        expect(line2('2:05 - Orcas off Kayak Point', posted(12, '14:20'))).toMatchObject({at: at(12, '14:05'), clock: '14:05'});
        expect(line2('6:30 - Orcas off Kayak Point', posted(12, '09:00'))).toMatchObject({at: at(12, '06:30')});
        // first seen late, or the next day
        expect(line2('10:30 - Orcas off Kayak Point', posted(12, '23:00'))).toMatchObject({at: at(12, '10:30')});
        expect(line2('10:30 - Orcas off Kayak Point', posted(13, '15:00'))).toMatchObject({at: at(12, '10:30')});
    });

    test('a clock time may be on a later day than the title names', () => {
        expect(time('0715 they are back off Kayak Point', {exact: true, postedAt: posted(13, '07:16')})).toMatchObject({at: at(13, '07:15')});
    });

    test("where Facebook says only that it was days ago, the post's day is tried first", () => {
        expect(time('11:50 off Kayak Point', {ago: 'a day ago', postedAt: posted(13, '13:00')})).toMatchObject({at: at(12, '11:50')});
    });

    test("an exact posted time is the posted time, whatever the staff's reply says", () => {
        const staff = reply('81', '80', 'Orca Network', 'thanks! time, 1:15');
        expect(time('Orcas off Kayak Point', {exact: true, postedAt: posted(12, '13:15')}, staff)).toEqual({at: at(12, '13:15'), until: null, from: 'posted', clock: null, exact: true});
        expect(time('Orcas off Kayak Point', {postedAt: posted(12, '13:15')}, staff)).toMatchObject({at: at(12, '13:15'), clock: '13:15', from: 'posted'});
    });

    test('on the day the clocks change, the other half of the day is read on the clock', () => {
        const got = reportsOf({...post, firstSeenAt: '2026-03-08T21:00:00.000000Z', lines: [line('Sunday, March 8th - ORCAS', 0)],
            comments: [comment('82', 'Lee Listener', '1:15 off Mukilteo', {exact: true, postedAt: '2026-03-08T20:20:00.000000Z'})]}, find);
        expect(got.reports[0]!.time).toMatchObject({at: Date.parse('2026-03-08T13:15:00-07:00') / 1000, clock: '13:15'});
    });

    test('an estimated posted time says so', () => {
        expect(time('Orcas off Kayak Point', {postedAt: posted(12, '13:15')})).toEqual({at: at(12, '13:15'), until: null, from: 'posted', clock: null, exact: false});
    });
});

describe('reportsOf, names and places', () => {
    test('a thanks that names places hides none of them', () => {
        const got = reportsOf({...post,
            lines: [post.lines[0]!, line('Huge thanks to everyone in Port Townsend and San Juan for the reports!', 1),
                line('1420 off Port Townsend heading north', 2)],
            comments: [comment('90', 'Lee Listener', 'Passing Port Townsend now')]}, find);
        expect(got.reports.map((r) => [r.places.map((p) => p.name)])).toEqual([[['Port Townsend']], [['Port Townsend']]]);
    });

    test("an organisation or a place as an author's name hides nothing", () => {
        const got = reportsOf({...post, comments: [
            comment('91', 'Langley Whale Center', 'Orcas off Langley, thanks Langley!'),
            comment('92', 'Port Townsend', 'Passing Port Townsend now'),
        ]}, find);
        expect(got.reports.filter((r) => r.row === 'comment').map((r) => r.places.map((p) => p.name))).toEqual([['Langley'], ['Port Townsend']]);
    });

    test('a line of places alone is not a person', () => {
        expect(loneName('Central Whidbey', find)).toBeNull();
        expect(loneName('Edmonds Kingston', find)).toBeNull();
        expect(loneName('Wren Clinton', find)).toBe('Wren Clinton');
        expect(loneName('W. Clinton [PSWW chat]', find)).toBe('W. Clinton');
        expect(loneName('J.R. Clinton', find)).toBe('J.R. Clinton');
        expect(loneName('Off W. Clinton', find)).toBeNull();
    });

    test('a report that names another kind of animal borrows none', () => {
        const got = reportsOf({...post, comments: [
            comment('93', 'Lee Listener', 'Humpback off Mukilteo'),
            comment('94', 'Kit Sample', 'Orcas off Mukilteo'),
        ]}, find);
        const borrowed = new Map(got.reports.map((r) => [r.key, r.borrowed]));
        expect(borrowed.get('93')).toBeNull();
        expect(borrowed.get('94')).toEqual({labels: ['T137s'], from: 'post'});
    });

    test('a credit line with an initial is a credit, not the town', () => {
        const got = reportsOf({...post, comments: [], lines: [post.lines[0]!, post.lines[1]!, line('W. Clinton [PSWW chat]', 2)]}, find);
        expect(got.reports.map((r) => r.row)).toEqual(['line']);
        expect(got.others).toContainEqual(expect.objectContaining({kind: 'credit', text: 'W. Clinton [PSWW chat]'}));
    });

    test('an old wording of the title is no report, and an old wording of a line is marked', () => {
        const earlier = '2026-11-12T19:55:00.000000Z';
        const got = reportsOf({...post, comments: [], lines: [
            line('Thursday, November 12th - ORCAS', 0),
            {...line('Thursday, November 12th - ORCAS (Port Susan)', 0), lastSeenAt: earlier},
            line('10:30 - Orcas off Kayak Point heading south.', 1),
            {...line('10:30 - Orcas off Kayak Point.', 1), lastSeenAt: earlier},
        ]}, find);
        expect(got.reports.map((r) => [r.text, r.possiblyReworded])).toEqual([
            ['10:30 - Orcas off Kayak Point heading south.', false], ['10:30 - Orcas off Kayak Point.', true]]);
    });
});

describe('namedIn', () => {
    test('a thanks to two people names both', () => {
        const row = {key: 'a', text: 'Huge Thanks To Wren Clinton And Sam Sample'} as Row;
        expect(namedIn([row], new Map([['a', 'thanks']]), find)).toEqual(['Wren Clinton', 'Sam Sample']);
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

describe('reportsOf, the wordings a report rests on', () => {
    const of = (got: ReturnType<typeof reportsOf>, key: string) => got.reports.find((r) => r.key === key)!;
    const rests = (got: ReturnType<typeof reportsOf>, key: string) => of(got, key).restsOn.map((w) => `${w.kind}:${w.id}`);
    const read = (...comments: SeenComment[]) => reportsOf({...post, comments}, find);
    const TITLE = 'title:0';

    test('its own wording and the title, with their text', () => {
        const got = read(comment('50', 'Robin Example', '11:05 off Camano Head heading north, J pod'));
        expect(of(got, '50').restsOn).toEqual([
            {kind: 'comment', id: '50', text: '11:05 off Camano Head heading north, J pod'},
            {kind: 'title', id: '0', text: 'Thursday, November 12th - ORCAS (Port Susan)'},
        ]);
    });

    test('a folded reply, and the question a "yes" confirms', () => {
        const got = read(
            comment('40', 'Robin Example', 'Blows off Camano Head'),
            reply('41', '40', 'Orca Network', 'Robin Example what time was this?'),
            reply('42', '40', 'Robin Example', '11:05'),
            comment('60', 'Dana Freeland', 'Blows off Clinton'),
            reply('61', '60', 'Orca Network', 'Dana Freeland are they heading south?'),
            reply('62', '60', 'Dana Freeland', 'Orca Network yes'),
        );
        expect(rests(got, '40')).toContain('comment:42');
        expect(of(got, '60').thread!.direction).toBe('south');
        expect(rests(got, '60')).toEqual(expect.arrayContaining(['comment:60', 'comment:61', 'comment:62', TITLE]));
    });

    test("the staff's reply only where its time is the one taken", () => {
        const got = read(
            comment('70', 'Robin Example', 'Blows off Camano Head heading north'),
            reply('71', '70', 'Orca Network', 'Robin Example thanks! time, 9:22'),
            comment('72', 'Lee Listener', 'Blows off Clinton heading north', {exact: true}),
            reply('73', '72', 'Orca Network', 'Lee Listener time, 9:30'),
        );
        expect(rests(got, '70')).toContain('comment:71');
        expect(rests(got, '72')).not.toContain('comment:73');
    });

    test("the post's line that its animals are borrowed from, and a parent comment", () => {
        expect(rests(reportsOf(post, find), '900:0:10:30 - Orcas off Kayak Point heading south.')).toContain('line:0');
        const lineIds = of(reportsOf(post, find), '900:0:10:30 - Orcas off Kayak Point heading south.').restsOn;
        expect(lineIds.map((w) => w.text)).toContain('EDIT W/ IDs - T137s');
        const got = read(
            comment('80', 'Robin Example', 'J pod off Camano Head'),
            reply('81', '80', 'Kit Sample', 'Now off Clinton heading south'),
        );
        expect(rests(got, '81')).toContain('comment:80');
    });

    test('the question that had a timed reply folded in', () => {
        const got = read(
            comment('90', 'Robin Example', 'Blows off Camano Head'),
            reply('91', '90', 'Orca Network', 'Robin Example what time was this?'),
            reply('92', '90', 'Robin Example', '11:05'),
        );
        expect(of(got, '90').folded.map((f) => f.key)).toEqual(['92']);
        expect(rests(got, '90')).toContain('comment:91');
    });

    test("a reply that borrows what its parent's thread named rests on the parent too", () => {
        const got = read(
            comment('95', 'Robin Example', 'Blows off Camano Head'),
            reply('96', '95', 'Robin Example', 'J pod so far'),
            reply('97', '95', 'Robin Example', 'Now off Clinton heading south'),
        );
        expect(of(got, '97').borrowed).toEqual({labels: ['J pod'], from: 'reply'});
        expect(rests(got, '97')).toEqual(expect.arrayContaining(['comment:97', 'comment:95', 'comment:96']));
    });
});
