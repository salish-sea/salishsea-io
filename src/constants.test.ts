import { describe, expect, test } from 'vitest';
import {
  isExtent,
  observedClock,
  observedClockBare,
  observedClockRange,
  observedZoneName,
  observedDate,
  pugetSoundExtent,
  salishSeaExtent,
  salishSRKWExtent,
  sanJuansExtent,
  srkwExtent,
  travelSpeedFor,
} from './constants.ts';

test('validates a reasonable extent', () => {
  for (const extent of [pugetSoundExtent, srkwExtent, salishSeaExtent, salishSRKWExtent, sanJuansExtent]) {
    expect(isExtent(extent)).toBe(true);
  }
});

describe('travelSpeedFor', () => {
  test('a species with no scientific name has no speed', () => {
    expect(travelSpeedFor(null)).toBeUndefined();
  });

  test('finds a listed species by its exact name', () => {
    expect(travelSpeedFor('Megaptera novaeangliae')).toBe(5.0);
  });

  test('a subspecies inherits its species speed', () => {
    // salish-fll.2: 342 North Pacific Humpback occurrences could never seed a
    // travel segment, because the table is keyed by name and iNaturalist
    // reports them at subspecies rank.
    expect(travelSpeedFor('Megaptera novaeangliae kuzira')).toBe(5.0);
    expect(travelSpeedFor('Balaenoptera acutorostrata scammoni')).toBe(3.0);
  });

  test('an explicit subspecies entry beats the binomial fallback', () => {
    // Biggs and residents travel at measurably different speeds; the fallback
    // must not flatten them back onto Orcinus orca.
    expect(travelSpeedFor('Orcinus orca ater')).toBe(6.6);
    expect(travelSpeedFor('Orcinus orca')).toBe(6.8);
  });

  test('deliberate omissions stay omitted, at every rank', () => {
    // Decision 027 excludes pinnipeds and otters on purpose. The fallback
    // reaches species that are already listed, so it must not widen that.
    for (const name of [
      'Phoca vitulina',
      'Phoca vitulina richardii',
      'Phocoena phocoena vomerina',
      'Lontra canadensis',
      'Enhydra lutris kenyoni',
    ]) {
      expect(travelSpeedFor(name), name).toBeUndefined();
    }
  });

  test('a bare genus finds nothing', () => {
    expect(travelSpeedFor('Megaptera')).toBeUndefined();
    expect(travelSpeedFor('')).toBeUndefined();
  });
});

describe('isExtent', () => {
  test('a zero boundary is a boundary, not a missing one', () => {
    expect(isExtent([0, 47, 1, 48])).toBe(true);
    expect(isExtent([-1, 0, 1, 1])).toBe(true);
  });
  test('rejects NaN, wrong arity, inverted and out-of-range boxes', () => {
    expect(isExtent([NaN, 47, 1, 48])).toBe(false);
    expect(isExtent([0, 47, 1])).toBe(false);
    expect(isExtent([1, 47, 0, 48])).toBe(false);
    expect(isExtent([-181, 47, 1, 48])).toBe(false);
  });
});

test('observedDate: UTC midnight in America/Los_Angeles is still the same calendar day', () => {
  // 2024-07-15T18:23:00Z is 11:23 PDT — still July 15 in Pacific time
  expect(observedDate('2024-07-15T18:23:00Z').toString()).toBe('2024-07-15');
});

test('observedDate: 06:00 UTC = 22:00 PST, still the previous calendar day', () => {
  // 2024-07-16T06:00:00Z is 22:00 PDT on July 15 — still July 15 in Pacific time
  expect(observedDate('2024-07-16T06:00:00Z').toString()).toBe('2024-07-15');
});

test('observedDate: 08:01 UTC = 00:01 PDT, just past midnight Pacific', () => {
  // 2024-07-16T08:01:00Z is 00:01 PDT on July 16 — July 16 in Pacific time
  expect(observedDate('2024-07-16T08:01:00Z').toString()).toBe('2024-07-16');
});

test('observedClock: the time to the minute on Washington\'s clock, a half minute rounding up, naming the clock', () => {
  // 2024-07-16T01:04:30Z is 18:04:30 PDT on July 15
  expect(observedClock('2024-07-16T01:04:30Z')).toBe('18:05 PDT');
  expect(observedClock('2024-07-16T01:04:29Z')).toBe('18:04 PDT');
  expect(observedClockBare('2024-07-16T01:04:29Z')).toBe('18:04');
});

test('the clock is named PST in winter and PDT in summer, by the instant', () => {
  expect(observedZoneName('2026-12-05T22:05:00Z')).toBe('PST');
  expect(observedClock('2026-12-05T22:05:00Z')).toBe('14:05 PST');
  // Daylight time ended at 09:00Z on 1 November 2026, and began at 10:00Z on 8 March 2026.
  expect(observedClock('2026-11-01T08:59:00Z')).toBe('01:59 PDT');
  expect(observedClock('2026-11-01T09:00:00Z')).toBe('01:00 PST');
  expect(observedClock('2026-03-08T09:59:00Z')).toBe('01:59 PST');
  expect(observedClock('2026-03-08T10:00:00Z')).toBe('03:00 PDT');
});

test('observedClockRange names each clock when the two ends are on different ones, and does not collapse them', () => {
  // The clocks went back at 09:00Z on 1 November 2026: 01:30 PDT is 08:30Z and 01:30 PST is 09:30Z.
  expect(observedClockRange('2026-11-01T08:30:00Z', '2026-11-01T09:30:00Z')).toBe('01:30 PDT–01:30 PST');
  expect(observedClockRange('2026-11-01T08:30:00Z', '2026-11-01T09:30:00Z', ' to ')).toBe('01:30 PDT to 01:30 PST');
  expect(observedClockRange('2026-11-01T08:10:00Z', '2026-11-01T08:50:00Z')).toBe('01:10–01:50 PDT');
});

test('observedClockRange names the clock once, after the end, and a single time when both read the same', () => {
  expect(observedClockRange('2026-12-05T12:17:00Z', '2026-12-05T15:48:00Z')).toBe('04:17–07:48 PST');
  expect(observedClockRange('2026-12-05T12:17:10Z', '2026-12-05T12:17:20Z')).toBe('04:17 PST');
  expect(observedClockRange('2026-07-05T12:17:00Z', '2026-07-05T15:48:00Z')).toBe('05:17–08:48 PDT');
});
