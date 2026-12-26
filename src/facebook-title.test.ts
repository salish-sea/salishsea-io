/** Ported from the Facebook demo's tests, where these rules were first written (salish-i1a.3.30). */

import { describe, expect, test } from 'vitest';
import { parseTitle } from './facebook-title.ts';

describe('parseTitle', () => {
    test('a day post\'s title gives its date, animals, group and region', () => {
      const nov = Date.UTC(2026, 10, 15) / 1000;
      expect(parseTitle('❤️🍎❤️Thursday, November 12th - ORCAS (Port Susan)', nov)).toEqual({ date: '2026-11-12', kind: 'orcas', group: null, region: 'Port Susan' });
      expect(parseTitle('Tuesday, November 10th - GROUP TWO ORCAS (Possession Sound)', nov)).toEqual({ date: '2026-11-10', kind: 'orcas', group: 'TWO', region: 'Possession Sound' });
      expect(parseTitle('Monday, November 9th - SOUTHERN RESIDENT ORCAS (North Puget Sound)', nov)?.kind).toBe('Southern Resident orcas');
      expect(parseTitle('Sunday, November 8 - Baleen whale post for today ~', nov)?.kind).toBe('baleen whales');
      expect(parseTitle('Over the past few weeks many of you have been able to spend some time', nov)).toBe(null);
      expect(parseTitle('Wednesday, December 30th - ORCAS', Date.UTC(2027, 0, 2) / 1000)?.date).toBe('2026-12-30');
    });
});
