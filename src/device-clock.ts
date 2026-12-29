import { Temporal } from "temporal-polyfill/implementation";
import { OBSERVATION_TIME_ZONE, observedZoneName } from './constants.ts';

/**
 * The sighting form's time field is read on the clock of the person's device, which is
 * Washington's clock for most people and, in winter, an hour ahead of it for someone on
 * British Columbia's year-round clock (decision 127). The site's days are Washington's, so
 * the form has no date field: the time typed is a time on the day the site has selected.
 */

/** The time zone of this device, as the browser reports it. */
export function deviceTimeZone(): string {
  return Temporal.Now.timeZoneId();
}

/** The moments a Washington day starts and ends: midnight to the next midnight, on Washington's clock. */
function washingtonDay(date: string): {start: Temporal.ZonedDateTime, end: Temporal.ZonedDateTime} {
  const day = Temporal.PlainDate.from(date);
  return {
    start: day.toZonedDateTime({timeZone: OBSERVATION_TIME_ZONE, plainTime: '00:00'}),
    end: day.add({days: 1}).toZonedDateTime({timeZone: OBSERVATION_TIME_ZONE, plainTime: '00:00'}),
  };
}

/**
 * The moments within the Washington day `date` (as 'YYYY-MM-DD') at which a clock in `zone` read `time`,
 * earliest first.
 *
 * A clock reads a given time once a day, so a Washington day of about 24 hours holds one such moment
 * (the days either side are tried, because the device's day starts and ends at other moments than
 * Washington's). A time the clock skipped, in the hour lost when its daylight time begins, is read at no
 * moment, though Temporal would move it to the nearest hour that exists: it is left out. The day holds
 * none when Washington's day is 23 hours long and the device's clock is in the hour left out, and two
 * when the device's own clock repeats an hour at the end of daylight time or Washington's day is 25 hours
 * long. The caller decides what to do about those.
 */
export function momentsOnDeviceClock(date: string, time: string, zone: string = deviceTimeZone()): Temporal.Instant[] {
  const {start, end} = washingtonDay(date);
  const selected = Temporal.PlainDate.from(date);
  const wanted = Temporal.PlainTime.from(time);
  const moments = [-1, 0, 1].flatMap(days => {
    const day = selected.add({days});
    // A time in a repeated hour occurs twice, which 'earlier' and 'later' tell apart.
    return (['earlier', 'later'] as const)
      .map(disambiguation => day.toPlainDateTime(wanted).toZonedDateTime(zone, {disambiguation}))
      // Only a moment at which the clock did read this date and time.
      .filter(moment => moment.toPlainDate().equals(day) && moment.toPlainTime().equals(wanted))
      .map(moment => moment.toInstant());
  })
    .filter(moment => Temporal.Instant.compare(moment, start.toInstant()) >= 0 && Temporal.Instant.compare(moment, end.toInstant()) < 0)
    .sort(Temporal.Instant.compare);
  return moments.filter((moment, i) => i === 0 || !moment.equals(moments[i - 1]!));
}

/**
 * The moment a time typed in the form means: within the selected Washington day, when the device's
 * clock read that time. Where the day holds two such moments (see above), the earlier one, unless
 * `saved` (the instant a sighting being edited was saved at) is one of them, which is kept so that saving
 * a sighting without changing its time never moves it; where it holds none, `null`, and the form says
 * the time isn't on that day, which is better than guessing.
 */
export function momentOnDeviceClock(date: string, time: string, zone: string = deviceTimeZone(), saved: Temporal.Instant | null = null): Temporal.Instant | null {
  const moments = momentsOnDeviceClock(date, time, zone);
  return (saved && moments.find(moment => moment.equals(saved))) || moments[0] || null;
}

/** An instant's time on the device's clock, as a time field holds it: "14:05:00". */
export function timeOnDeviceClock(instant: string, zone: string = deviceTimeZone()): string {
  return Temporal.Instant.from(instant).toZonedDateTimeISO(zone).toPlainTime().toString();
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "1 hour", "30 minutes", "1 hour 30 minutes" */
function span(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return [hours ? plural(hours, 'hour') : '', minutes % 60 ? plural(minutes % 60, 'minute') : ''].filter(Boolean).join(' ');
}

/**
 * Which clock the time field is read on, said beside it. When the device's clock agrees with Washington's
 * at that moment, the name of Washington's clock ("PST"); otherwise, how it differs
 * ("this device's clock, 1 hour ahead of PST").
 *
 * The moment is the one the typed time means; while there is none (the field is empty or the time isn't
 * on the day), the start of the selected Washington day, and if there is no day, now.
 */
export function deviceClockNote(date: string, time: string, zone: string = deviceTimeZone()): string {
  // The moment the typed time means; failing that, the start of the selected day; failing that, now.
  let moment: Temporal.Instant | null = null;
  try {
    moment = time.trim() ? momentOnDeviceClock(date, time.trim(), zone) : null;
  } catch {
    // A time that can't be read has no moment; the field's own check reports it.
  }
  if (!moment) {
    try {
      moment = washingtonDay(date).start.toInstant();
    } catch {
      moment = Temporal.Now.instant();
    }
  }
  const washington = moment.toZonedDateTimeISO(OBSERVATION_TIME_ZONE);
  const name = observedZoneName(moment.toString());
  const difference = (moment.toZonedDateTimeISO(zone).offsetNanoseconds - washington.offsetNanoseconds) / 60e9;
  if (difference === 0) return name;
  return `this device's clock, ${span(Math.abs(difference))} ${difference > 0 ? 'ahead of' : 'behind'} ${name}`;
}
