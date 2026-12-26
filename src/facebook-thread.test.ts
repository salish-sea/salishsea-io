/** Ported from the Facebook demo's tests, where these rules were first written (salish-i1a.3.30). */

import { describe, expect, test } from 'vitest';
import { classifyPost } from './facebook-classify.ts';
import { contextFor } from './facebook-context.ts';
import { threadFor } from './facebook-thread.ts';
import type { Row } from './facebook-rows.ts';

type Place = {name: string, lat?: number, lon?: number, unknown?: true};
type Extra = Partial<Omit<Row<Place>, 'key' | 'kind' | 'text'>>;

describe('threadFor', () => {
    test('a report gains what its author adds in replies, and what a question they answer "yes" proposed', () => {
      let n = 0;
      const row = (kind: Row['kind'], author: string | null, text: string, extra: Extra = {}): Row<Place> => ({ key: `t${++n}`, kind, author, text, seq: n,
        firstSeen: 1000 + n, gone: false, commentId: String(n), replyTo: null, clock: null, reading: {}, places: [], ...extra });
      const stamm = { name: 'Stamm', unknown: true as const };
      const ferry = { name: 'Mukilteo–Clinton ferry', lat: 47.96, lon: -122.33 };
      const rows = [
        row('line', null, 'Thursday, November 12th - ORCAS (Possession Sound)'),
        row('comment', 'Pat Example', '0900 two humpbacks south of Point No Point', { clock: '09:00', places: [{ name: 'Point No Point', lat: 47.91, lon: -122.53 }] }),
        row('reply', 'Pat Example', 'Viewing from stamm', { replyTo: '2', places: [stamm] }),
        row('reply', 'Lee Listener', 'Pat Example east of the yellow buoy 11am', { replyTo: '2', clock: '11:00', reading: { direction: 'east' } }),
        row('comment', 'Sam Sample', 'They just headed through the ferry lanes, at least 11 of them. 8:57', { clock: '08:57' }),
        row('reply', 'Orca Network', 'Sam Sample did you see them traveling south through the Clinton-Mukilteo ferry lanes??', { replyTo: '5', reading: { direction: 'south' }, places: [ferry] }),
        row('reply', 'Sam Sample', 'Orca Network yes.', { replyTo: '5' }),
        row('comment', 'Kim Watcher', '16:00 still visible from the lighthouse', { clock: '16:00' }),
        row('reply', 'Chris Q', 'Kim Watcher are they going north or south?', { replyTo: '8', reading: { direction: 'north' } }),
        row('reply', 'Kim Watcher', 'Chris Q yes', { replyTo: '8' }),
        row('comment', 'Jo Boat', '9:05 just getting on scene with southbound orcas', { clock: '09:05', reading: { direction: 'south' } }),
        row('reply', 'Jo Boat', 'Js so far', { replyTo: '11', reading: { claims: [{ code: 'J pod', presence: 'present', certainty: 'certain', kind: 'pod' }] } }),
        row('reply', 'Lee Listener', 'Kim Watcher the park is just south of the point https://salishsea.io/?d=2026-11-08&x=1', { replyTo: '8' }),
        row('reply', 'Mo Other', 'Jo Boat thanks!', { replyTo: '11' }),
        row('reply', 'Jo Boat', '09:10 still visible heading south', { replyTo: '11', clock: '09:10', reading: { direction: 'south' } }),
        row('comment', 'Ana Shore', 'Orcas off the point heading south'),
        row('reply', 'Ana Shore', '12:20 no sign of them', { replyTo: '16', clock: '12:20' }),
        row('comment', 'Bo Beach', 'Orcas off the lighthouse', { places: [{ name: 'Lime Kiln Point', lat: 48.52, lon: -123.15 }] }),
        row('reply', 'Orca Network', 'Bo Beach were they heading south at 09:00?', { replyTo: '18', clock: '09:00', reading: { direction: 'south' } }),
        row('reply', 'Bo Beach', 'Orca Network yes, at 09:30', { replyTo: '18', clock: '09:30' }),
        row('reply', 'Lee Listener', '10:15 seeing orcas from the park, heading north', { replyTo: '11', clock: '10:15', reading: { direction: 'north' } }),
        row('comment', 'Cy Ferry', 'Orcas off the dock, no Js', { reading: { claims: [{ code: 'J pod', presence: 'absent', certainty: 'certain', kind: 'pod' }] }, places: [{ name: 'Edmonds', lat: 47.8, lon: -122.4 }] }),
        row('reply', 'Cy Ferry', 'Ks so far', { replyTo: '22', reading: { claims: [{ code: 'K pod', presence: 'present', certainty: 'certain', kind: 'pod' }] } }),
        row('comment', 'Di Point', 'Orcas off the bluff', { places: [{ name: 'Point Robinson', lat: 47.39, lon: -122.37 }] }),
        row('reply', 'Orca Network', 'Di Point heading south?', { replyTo: '24', reading: { direction: 'south' } }),
        row('reply', 'Di Point', 'Orca Network yes, lost sight of them now', { replyTo: '24' }),
        row('reply', 'Cy Ferry', '11:05 still heading north', { replyTo: '22', clock: '11:05', reading: { direction: 'north' } }),
      ];
      const { kinds } = classifyPost(rows);
      expect(kinds.get('t13')).toBe('talk'); // a link's "?" is not a question
      const reports = new Set(rows.filter((r) => kinds.get(r.key) === 'report').map((r) => r.key));
      const t = threadFor(rows, kinds, reports);
      // Their own reply adds a place; someone else's buoy and 11am are not theirs.
      expect(t.get('t2')).toEqual({ clock: null, clockFrom: null, direction: null, places: [stamm], animals: [], from: ['t3'] });
      // "yes" confirms the heading and place the staff's question proposed.
      expect(t.get('t5')).toEqual({ clock: null, clockFrom: null, direction: 'south', places: [ferry], animals: [], from: ['t7'] });
      // A "yes" to "north or south?" confirms nothing.
      expect(t.get('t8')).toBeUndefined();
      // "Js so far" names the animals of a report that named none, ahead of the post's.
      expect(t.get('t11')?.animals).toEqual(['J pod']);
      const ctx = contextFor([...rows, row('line', null, 'EDIT W/ IDs - T137s', { reading: { claims: [{ code: 'T137s', presence: 'present', certainty: 'certain', kind: 'code' }] } })], new Set(), reports, t);
      expect(ctx.get('t11')).toEqual({ labels: ['J pod'], from: 'reply' });
      // A later reply means the animals its comment gained, not the post's.
      expect(ctx.get('t15')).toEqual({ labels: ['J pod'], from: 'reply' });
      // Someone else's reply may be about other animals: it takes the post's, not the thread's.
      expect(ctx.get('t21')).toEqual({ labels: ['T137s'], from: 'post' });
      // "No sign of them" gives no time; a "yes" with its own time keeps it over the question's.
      expect(t.get('t16')).toBeUndefined();
      expect(t.get('t18')?.clock).toBe('09:30');
      expect(t.get('t18')?.direction).toBe('south');
      // A comment that rules animals out gains none; a "yes" filed as "nothing seen" still confirms.
      expect(t.get('t22')?.animals).toEqual([]);
      expect(ctx.get('t27')).toBeUndefined(); // and its replies don't take the post's T137s
      expect(t.get('t24')?.direction).toBe('south');
    });
});
