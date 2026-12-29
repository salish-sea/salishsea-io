/**
 * The page's clock: now, or the time a `?d=…&t=…` link asks for, so a past day can be seen as
 * it looked then. The map's rings and marks and the sidebar's "Now" read the same one.
 */
import { Temporal } from 'temporal-polyfill/implementation';
import { OBSERVATION_TIME_ZONE } from './constants.ts';

/** The moment `?d=…&t=…` names on Washington's clock, in epoch milliseconds, or null without both or with one that isn't a time. */
export function linkedMoment(search: string): number | null {
  const params = new URLSearchParams(search);
  const d = params.get('d');
  const t = params.get('t');
  if (!d || !t) return null;
  try {
    return Temporal.PlainDate.from(d).toZonedDateTime({timeZone: OBSERVATION_TIME_ZONE, plainTime: t}).epochMilliseconds;
  } catch (e) {
    console.error(e);
    return null;
  }
}

/** The moment this page's address asks for, or null on the ordinary page, whose clock runs. */
export const linked = linkedMoment(document.location.search);

export const now = (): number => linked ?? Date.now();
