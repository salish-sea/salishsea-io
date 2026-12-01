// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { deviceClockNote, momentOnDeviceClock, momentsOnDeviceClock, timeOnDeviceClock } from './device-clock.ts';
import type { SightingContext } from './sighting-form-data.ts';
// The form's data module reads the browser's local storage when it loads.
const { newSighting, observationToFormData, sightingPayload } = await import('./sighting-form-data.ts');
import type { Occurrence } from './types.ts';

// British Columbia's clock since 2026 is UTC-7 all year. The test machine's time zone data may predate that
// change, so a fixed offset stands for a device in BC, and America/Los_Angeles for one in Washington.
const BC = '-07:00';
const WA = 'America/Los_Angeles';

describe('the moment a time on the device clock means', () => {
  test('a Washington device reads the time on Washington\'s clock', () => {
    expect(momentOnDeviceClock('2026-12-05', '14:30', WA)?.toString()).toBe('2026-12-05T22:30:00Z');
    expect(momentOnDeviceClock('2026-07-05', '14:30', WA)?.toString()).toBe('2026-07-05T21:30:00Z');
  });

  test('a BC device in December is an hour ahead of PST: 00:30 on it is 23:30 PST', () => {
    // Washington's 5 December runs from 08:00Z to the next 08:00Z.
    expect(momentOnDeviceClock('2026-12-05', '00:30', BC)?.toString()).toBe('2026-12-06T07:30:00Z');
    expect(momentOnDeviceClock('2026-12-05', '01:30', BC)?.toString()).toBe('2026-12-05T08:30:00Z');
    expect(momentOnDeviceClock('2026-12-05', '23:30', BC)?.toString()).toBe('2026-12-06T06:30:00Z');
  });

  test('every minute of a Washington day on a BC device is found once', () => {
    for (const time of ['00:00', '00:59', '01:00', '12:00', '23:59']) {
      expect(momentsOnDeviceClock('2026-12-05', time, BC), time).toHaveLength(1);
    }
  });

  test('where the day has no such moment the time is refused (null), not guessed', () => {
    // 8 March 2026 is Washington's 23-hour day (08:00Z to 07:00Z). A device on UTC-5 reads 02:30 at 07:30Z.
    expect(momentsOnDeviceClock('2026-03-08', '02:30', '-05:00')).toEqual([]);
    expect(momentOnDeviceClock('2026-03-08', '02:30', '-05:00')).toBeNull();
  });

  test('where the day has two such moments the earlier is taken', () => {
    // 1 November 2026 is Washington's 25-hour day, 07:00Z to 08:00Z the next day, so a device on UTC-7 reads 00:30 twice in it.
    expect(momentsOnDeviceClock('2026-11-01', '00:30', '-07:00').map(String)).toEqual(['2026-11-01T07:30:00Z', '2026-11-02T07:30:00Z']);
    expect(momentOnDeviceClock('2026-11-01', '00:30', '-07:00')?.toString()).toBe('2026-11-01T07:30:00Z');
  });
});

describe('the note beside the Time field', () => {
  test('names Washington\'s clock when the device agrees with it', () => {
    expect(deviceClockNote('2026-12-05', '14:30', WA)).toBe('PST');
    expect(deviceClockNote('2026-07-05', '14:30', WA)).toBe('PDT');
    expect(deviceClockNote('2026-07-05', '14:30', BC)).toBe('PDT');
  });

  test('says how far ahead a BC device is in winter', () => {
    expect(deviceClockNote('2026-12-05', '14:30', BC)).toBe("this device's clock, 1 hour ahead of PST");
  });

  test('says behind, and half hours', () => {
    expect(deviceClockNote('2026-12-05', '14:30', '-08:00')).toBe('PST');
    expect(deviceClockNote('2026-12-05', '14:30', '-09:00')).toBe("this device's clock, 1 hour behind PST");
    expect(deviceClockNote('2026-12-05', '14:30', '-03:30')).toBe("this device's clock, 4 hours 30 minutes ahead of PST");
    expect(deviceClockNote('2026-12-05', '14:30', '+05:30')).toBe("this device's clock, 13 hours 30 minutes ahead of PST");
    expect(deviceClockNote('2026-12-05', '14:30', '-08:30')).toBe("this device's clock, 30 minutes behind PST");
  });

  test('answers before a time is typed, and for a time that cannot be read', () => {
    expect(deviceClockNote('2026-12-05', '', BC)).toBe("this device's clock, 1 hour ahead of PST");
    expect(deviceClockNote('2026-12-05', 'soon', BC)).toBe("this device's clock, 1 hour ahead of PST");
  });
});

describe('a saved sighting through the form', () => {
  const context = (date: string): SightingContext => ({id: 'x', date, observer: null, subject: [-123, 48], photos: []});
  const occurrence = (observed_at: string) => ({
    id: 'x', observed_at, body: '', count: 1, photos: [], location: {lon: -123, lat: 48}, provider_slug: 'direct', taxon: {},
  }) as unknown as Occurrence;

  test.each([
    ['a device on BC\'s clock in December', BC, '2026-12-06T07:45:00Z', '2026-12-05'],
    ['a device in Washington', WA, '2026-12-06T07:45:00Z', '2026-12-05'],
    ['a device in Washington in summer', WA, '2026-07-06T06:45:00Z', '2026-07-05'],
    ['a device on BC\'s clock in the first hour of the day', BC, '2026-12-05T08:10:00Z', '2026-12-05'],
  ])('saving %s unchanged leaves the instant unchanged', (_name, zone, instant, date) => {
    const form = observationToFormData(occurrence(instant), zone);
    expect(form.observed_time).toBe(timeOnDeviceClock(instant, zone));
    expect(sightingPayload(form, context(date), zone).observed_at).toBe(instant);
  });

  test('a time typed on a BC device is saved as that moment', () => {
    const form = {...newSighting(), observed_time: '23:30'};
    expect(sightingPayload(form, context('2026-12-05'), BC).observed_at).toBe('2026-12-06T06:30:00Z');
  });

  test('a time that is not on the day is refused', () => {
    expect(() => sightingPayload({...newSighting(), observed_time: '02:30'}, context('2026-03-08'), '-05:00')).toThrow();
  });
});
