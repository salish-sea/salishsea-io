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
    });

    test.each([
      ['Wednesday, December 30th - ORCAS', '2027-01-02T10:00-08:00', '2026-12-30'],
      ['a post sent months after its day', '2027-01-03T10:00-08:00', '2026-11-30', 'Monday, November 30th - ORCAS'],
      ['New Year’s Eve in Washington, already January in UTC', '2026-12-31T18:00-08:00', '2026-12-31', 'Thursday, December 31st - ORCAS'],
      ['the same evening, an older post', '2026-12-31T18:00-08:00', '2026-03-05', 'Thursday, March 5th - ORCAS'],
      ['typed the evening before', '2026-12-31T18:00-08:00', '2027-01-01', 'Friday, January 1st - ORCAS'],
      ['a week ahead', '2026-11-23T10:00-08:00', '2026-11-30', 'Monday, November 30th - ORCAS'],
      ['more than a week ahead', '2026-11-22T10:00-08:00', '2025-11-30', 'Sunday, November 30th - ORCAS'],
      ['a leap day sent the next January', '2029-01-03T10:00-08:00', '2028-02-29', 'Tuesday, February 29th - ORCAS'],
      ['no such day that year', '2027-03-02T10:00-08:00', undefined, 'Monday, February 29th - ORCAS'],
    ])('the year is the latest that fits when it was sent: %s', (name, sent, date, title = name) => {
      expect(parseTitle(title, Date.parse(sent) / 1000)?.date).toBe(date);
    });
});
