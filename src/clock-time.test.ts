/** Ported from the Facebook demo's tests, where these rules were first written (salish-i1a.3.30). */

import { describe, expect, test } from 'vitest';
import { clockTime, readClock } from './clock-time.ts';

describe('clockTime', () => {
    test('four digits before a unit of distance are not a time', () => {
        expect(clockTime('1600 yards off Camano Head')).toBe(null);
        expect(clockTime('1150 and heading north')).toBe('11:50');
    });

    test('clock times', () => {
      expect(clockTime('11:35 OBI/CWR has eyes on them')).toBe('11:35');
      expect(clockTime('1145Exiting Port Susan')).toBe('11:45');
      expect(clockTime('T137s currently westbound here 11:50')).toBe('11:50');
      expect(clockTime('Humpbacks at 2:05 pm off Alki')).toBe('14:05');
      expect(clockTime('T137s heading west')).toBe(null); // the digits of a designation are not a time
      expect(clockTime('3-4. Including a male.')).toBe(null);
      expect(clockTime('east of yellow buoy 11am')).toBe('11:00');
      expect(clockTime('Viewing from constellation 1055')).toBe('10:55');
      expect(clockTime('614am heading north')).toBe('06:14');
      expect(clockTime('T137 pod')).toBe(null);
    });

    // From Peter's marks on the demo's sends of 2026-11-29 (salish-i1a.3.21).
    test('clock times: three digits, seconds, ranges and corrections', () => {
      expect(clockTime('945 Viewing from Lime Kiln')).toBe('09:45');
      // a word after three digits starting with P is not "pm" (a review read it so)
      expect(readClock('945 Passing Point No Point')).toEqual({clock: '09:45', eitherHalf: true});
      expect(clockTime('920 more closer to the west side')).toBe('09:20');
      expect(clockTime('300 yards off the point')).toBe(null); // a distance, not three o'clock
      expect(clockTime('100 orcas or so')).toBe(null);
      expect(clockTime('Still there 14:16:30')).toBe('14:16');
      expect(clockTime('0636-0653 passing Edmonds')).toBe('06:36–06:53');
      expect(clockTime('seen 0636-0653 off Edmonds')).toBe('06:36–06:53');
      expect(clockTime('10:15 to 10:40 am off Alki')).toBe('10:15–10:40');
      expect(clockTime('11:30-1:15pm milling')).toBe('11:30–13:15');
      expect(clockTime('3:15 AM [PM] heading south')).toBe('15:15');
      expect(clockTime('3:15 pm (am) heading south')).toBe('03:15');
      expect(clockTime('11:35 - 3 of them')).toBe('11:35'); // a count after a dash is not a range end
      // from review: a distance after a dash is no range end; mixed and worded ranges are ranges
      expect(clockTime('3:15 pm - 500 yards off the point')).toBe('15:15');
      expect(clockTime('3:15 pm - 1600 yards off the point')).toBe('15:15');
      expect(clockTime('0636-06:53 passing Edmonds')).toBe('06:36–06:53');
      expect(clockTime('11am-12:15pm off Alki')).toBe('11:00–12:15');
      expect(clockTime('seen 0636 to 0653 off Edmonds')).toBe('06:36–06:53');
      expect(clockTime('seen 0636 until 0653')).toBe('06:36–06:53');
    });
});
