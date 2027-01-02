/**
 * The store's sightings for the day a page shows, as the API last answered (decision 158).
 * The page asks on a timer and whenever it loads the day; this keeps the newest answer for
 * the day last asked for, whatever order the answers come back in, and stops giving it out
 * once it is old.
 */

import type { Occurrence } from './types.ts';
import { fetchDaySightings } from './write-api.ts';

/** How long one request may take before it is given up, so that the page can ask again. */
const TIMEOUT_MS = 10_000;

/**
 * How long an answer may be laid over the day's file: long enough to see a page through a
 * deploy. An older one is no longer given out, so that a page whose reads keep failing
 * goes back to the file alone, and doesn't hide what later builds publish.
 */
export const MAX_AGE_MS = 30_000;

/** An answer that was taken (see {@link StoreDay.ask}). */
export type Answer = {
  /** Whether the sightings differ from what `on` was giving out, so the day is to be drawn again. */
  changed: boolean;
  /** The store's clock when it answered, in milliseconds. */
  now: number;
  /** What is new since the previous answer for the same day, or null when there was none. */
  since: {
    /** How long ago that answer was taken, by the page's clock, in milliseconds. */
    ms: number;
    /** The sightings it didn't list (`new`), or listed at another revision (`changed`). */
    seen: {sighting: Occurrence, kind: 'new' | 'changed'}[];
  } | null;
};

export class StoreDay {
  #held: {date: string, sightings: Occurrence[], text: string, answeredAt: number} | null = null;
  /** The day most recently asked for. */
  #wanted = '';
  readonly #now: () => number;
  /** Requests made, numbered from 1, and the newest whose answer may no longer be taken. */
  #asked = 0;
  #taken = 0;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /**
   * Ask for `date`'s sightings and keep the answer, and say what is in it. Null when no answer
   * was taken. A failure says nothing and keeps the last answer, since every deploy takes the
   * API away for some seconds. An answer that a later request has overtaken, or for a day that
   * is no longer the one last asked for, is dropped.
   *
   * Only the sightings are compared: the store's clock differs in every answer. One answer is
   * held, so an answer for another day replaces it, and coming back to the first day there is
   * no previous answer for it. A previous answer counts however old it is.
   */
  async ask(date: string): Promise<Answer | null> {
    const request = ++this.#asked;
    this.#wanted = date;
    let sightings: Occurrence[], now: number;
    try {
      ({sightings, now} = await fetchDaySightings(date, AbortSignal.timeout(TIMEOUT_MS)));
    } catch {
      return null;
    }
    if (request <= this.#taken || date !== this.#wanted) return null;
    this.#taken = request;
    const text = JSON.stringify(sightings);
    const changed = this.on(date) === null || this.#held!.text !== text;
    const previous = this.#held?.date === date ? this.#held : null;
    const answeredAt = this.#now();
    this.#held = {date, sightings, text, answeredAt};
    if (!previous) return {changed, now, since: null};
    const revisions = new Map(previous.sightings.map(o => [o.id, o.revision]));
    const seen = sightings.flatMap((sighting): NonNullable<Answer['since']>['seen'] =>
      !revisions.has(sighting.id) ? [{sighting, kind: 'new'}]
        : revisions.get(sighting.id) !== sighting.revision ? [{sighting, kind: 'changed'}]
          : []);
    return {changed, now, since: {ms: answeredAt - previous.answeredAt, seen}};
  }

  /** The sightings last answered for `date`, or null when there is no answer for it younger than {@link MAX_AGE_MS}. */
  on(date: string): Occurrence[] | null {
    const held = this.#held;
    return held?.date === date && this.#now() - held.answeredAt <= MAX_AGE_MS ? held.sightings : null;
  }

  /**
   * After the visitor's own save or delete: an answer to a request already made describes
   * the store as it was, so none is taken. A deleted sighting also leaves the answer held.
   */
  overtake(deleted?: string): void {
    this.#taken = this.#asked;
    if (deleted === undefined || !this.#held) return;
    const sightings = this.#held.sightings.filter(o => o.id !== deleted);
    this.#held = {...this.#held, sightings, text: JSON.stringify(sightings)};
  }
}
