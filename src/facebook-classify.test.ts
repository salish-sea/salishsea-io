/** Ported from the Facebook demo's tests, where these rules were first written (salish-i1a.3.30). */

import { describe, expect, test } from 'vitest';
import { classifyPost, staffTime, staffTimes, stripMention } from './facebook-classify.ts';
import { parseTitle } from './facebook-title.ts';
import type { Row } from './facebook-rows.ts';

type Extra = Partial<Omit<Row, 'key' | 'kind' | 'text'>>;

describe('classifyPost', () => {
    test('each row of a post gets a kind, and only reports are read', () => {
      let n = 0;
      const row = (kind: Row['kind'], text: string, extra: Extra = {}): Row => ({ key: `k${++n}`, kind, text, seq: n, firstSeen: Date.UTC(2026, 10, 12) / 1000,
        gone: false, commentId: null, replyTo: null, author: null, clock: null, reading: {}, places: [], ...extra });
      const rows = [
        row('line', 'Thursday, November 12th - ORCAS (Port Susan)'),
        row('line', 'Appreciations to ON staff member Rachel Haight for relaying this report!'),
        row('line', 'EDIT W/ IDs - T137s per Orca Behavior Institute', { reading: { claims: [{ code: 'T137s', presence: 'present', certainty: 'certain', kind: 'code' }] } }),
        row('line', '10:30 - Orcas, Tillicum Beach [Camano] heading south.', { clock: '10:30', reading: { direction: 'south' } }),
        row('line', 'Patrick [PSWW chat]'),
        row('comment', 'Are they north or south of the ferry lanes?', { commentId: '1', author: 'Pat Example', reading: { direction: 'north' } }),
        row('comment', '1145 Exiting Port Susan close to Camano. Currently SB.', { commentId: '2', author: 'Sam Sample', clock: '11:45', reading: { direction: 'south' } }),
        row('reply', 'Sam Sample thanks! time, 9:22', { commentId: '3', replyTo: '2', author: 'Orca Network' }),
        row('reply', 'Just saw his blow directly out from stamm', { commentId: '4', replyTo: '2', author: 'Sam Sample' }),
        row('comment', 'calls loud and clear on Sunset Bay', { commentId: '5', author: 'Lee Listener' }),
        row('comment', 'Pat Example thank you', { commentId: '6', author: 'Orca Network' }),
        row('comment', '12:20 no sign of them', { commentId: '7', author: 'Pat Example', clock: '12:20' }),
      ];
      const { title, kinds } = classifyPost(rows);
      expect(title?.date).toBe('2026-11-12');
      expect(rows.map((r) => kinds.get(r.key))).toEqual(['title', 'thanks', 'staff edit', 'report', 'credit', 'question', 'report', 'staff time', 'report', 'hydrophone', 'thanks', 'nothing seen']);
      expect(staffTime(rows[7]!)).toBe('9:22');
      expect(stripMention('Mica Samuelle- Across from Burfoot.', ['Mica Samuelle'])).toBe('Across from Burfoot.');
      // A post that isn't a day post: nothing in it is a report.
      const announcement = classifyPost([row('line', 'Over the past few weeks many of you have…'), row('line', 'Falcon will soon be heading south', { reading: { direction: 'south' } })]);
      expect(announcement.title).toBe(null);
      expect([...announcement.kinds.values()]).toEqual(['other post', 'other post']);
    });

    test('fixes from review: full names kept, questions with times, credit lines, titles, bad dates', () => {
      expect(parseTitle('Thursday, November 32nd - ORCAS', Date.UTC(2026, 10, 15) / 1000)).toBe(null);

      let n = 0;
      const row = (kind: Row['kind'], text: string, extra: Extra = {}): Row => ({ key: `k${++n}`, kind, text, seq: n, firstSeen: Date.UTC(2026, 10, 12) / 1000,
        gone: false, commentId: null, replyTo: null, author: null, clock: null, reading: {}, places: [], ...extra });
      const rows = [
        row('line', 'Thursday, November 12th - ORCAS (Port Susan)', { seq: 0, gone: true }),
        row('line', 'Thursday, November 12th - HUMPBACKS (Port Susan)', { seq: 0 }),
        row('line', '10:30 - Orcas, Tillicum Beach heading south.', { clock: '10:30', reading: { direction: 'south' } }),
        row('line', 'Just saw a blow'),
        row('comment', 'Were they off Camano at 11:30?', { commentId: '1', author: 'Pat', clock: '11:30', places: [{ name: 'Camano Island' }] }),
        row('comment', '1150 northbound, any IDs?', { commentId: '2', author: 'Sam', clock: '11:50', reading: { direction: 'north' } }),
      ];
      const { title, kinds } = classifyPost(rows);
      expect(title?.kind).toBe('humpbacks');
      expect(rows.map((r) => kinds.get(r.key))).toEqual(['edited away', 'title', 'report', 'report', 'question', 'report']);
      const more = [rows[1]!,
        row('line', '11:30 - calls loud and clear on Sunset Bay'),
        row('line', '11:40 - visible on LK livestream'),
        row('comment', '11:30am northbound, any IDs?', { commentId: '9', author: 'Lee', clock: '11:30', reading: { direction: 'north' } }),
        row('comment', '11am still here, any IDs?', { commentId: '10', author: 'Lee', clock: '11:00' })];
      const k2 = classifyPost(more).kinds;
      expect(more.slice(1).map((r) => k2.get(r.key))).toEqual(['hydrophone', 'webcam', 'report', 'report']);
    });
});

test("the staff's time goes to the person's latest reply by when it was seen, not by position", () => {
    const row = (key: string, kind: Row['kind'], author: string, text: string, firstSeen: number, seq: number): Row => ({ key, kind, author, text, firstSeen, seq,
        gone: false, commentId: key, replyTo: kind === 'reply' ? 'c' : null, clock: null, reading: {}, places: [] });
    const rows = [
        row('c', 'comment', 'Dana Freeland', 'Orcas', 1, 0),
        row('first', 'reply', 'Kit Sample', 'Here too', 2, 5),
        row('second', 'reply', 'Kit Sample', 'And here', 3, 2),
        row('staff', 'reply', 'Orca Network', 'Kit Sample thanks! time, 9:22', 4, 3),
        // seen after the staff's reply, though it stands above it
        row('later', 'reply', 'Kit Sample', 'Gone now', 5, 1),
    ];
    expect([...staffTimes(rows)]).toEqual([['second', '9:22']]);
});

