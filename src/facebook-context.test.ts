/** Ported from the Facebook demo's tests, where these rules were first written (salish-i1a.3.30). */

import { describe, expect, test } from 'vitest';
import { contextFor, kindOf } from './facebook-context.ts';
import type { Row } from './facebook-rows.ts';
import type { Claim } from './sighting-text.ts';

type Extra = Partial<Omit<Row, 'key' | 'kind' | 'text'>>;

describe('contextFor', () => {
    test('the animals a report means but does not name', () => {
      const row = (key: string, kind: Row['kind'], text: string, extra: Extra = {}): Row => ({ key, kind, text, gone: false, commentId: null, replyTo: null,
        author: null, clock: null, seq: 0, firstSeen: 0, reading: {}, places: [], ...extra });
      const claim = (code: string, kind: Claim['kind'] = 'code'): Claim => ({ code, presence: 'present', certainty: 'certain', kind });
      const rows = [
        row('l1', 'line', 'EDIT W/ IDs - T137s', { reading: { claims: [claim('T137s')] } }),
        row('c1', 'comment', 'They have turned west at Camano Head.', { commentId: '1', reading: { direction: 'west' } }),
        row('c2', 'comment', 'Thank you', { commentId: '2' }),
        row('c3', 'comment', 'T137A heading north 11:50', { commentId: '3', clock: '11:50', reading: { claims: [claim('T137A')], direction: 'north' } }),
        row('r1', 'reply', 'still northbound', { commentId: '4', replyTo: '3', reading: { direction: 'north' } }),
      ];
      const ctx = contextFor(rows);
      expect(ctx.get('c1')).toEqual({ labels: ['T137s'], from: 'post' });
      expect(ctx.get('c2')).toBeUndefined(); // says nothing a sighting says
      expect(ctx.get('c3')).toBeUndefined(); // names its own
      expect(ctx.get('r1')).toEqual({ labels: ['T137A'], from: 'comment' });

      // A post that names animals of two kinds gives none.
      const mixed = [row('l2', 'line', 'J pod and T137s', { reading: { claims: [claim('T137s'), claim('J pod', 'pod')] } }), rows[1]!];
      expect(contextFor(mixed).get('c1')).toBeUndefined();
      // A row that says an animal was absent keeps to what it says, and borrows nothing.
      const absent = row('c4', 'comment', '12:40 T137A not with them, heading north', { commentId: '5', clock: '12:40',
        reading: { claims: [{ code: 'T137A', presence: 'absent', certainty: 'certain', kind: 'code' }], direction: 'north' } });
      expect(contextFor([rows[0]!, absent]).get('c4')).toBeUndefined();
      expect(kindOf('BCY141')).toBe(kindOf('BCX1068'));
      expect(kindOf('J27')).toBe(kindOf('L119'));
      expect(kindOf('T137s')).not.toBe(kindOf('J27'));
    });
});
