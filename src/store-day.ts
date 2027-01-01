/**
 * The store's sightings for the day a page shows, as the API last answered (decision 158).
 * The page asks on a timer and whenever it loads the day; this keeps the newest answer,
 * whatever order the answers come back in.
 */

import type { Occurrence } from './types.ts';
import { fetchDaySightings } from './write-api.ts';

/** How long one request may take before it is given up, so that the page can ask again. */
const TIMEOUT_MS = 10_000;

export class StoreDay {
  #held: {date: string, sightings: Occurrence[], text: string} | null = null;
  /** Requests made, numbered from 1, and the newest whose answer may no longer be taken. */
  #asked = 0;
  #taken = 0;

  /**
   * Ask for `date`'s sightings and keep the answer. True when it differs from what was held.
   * A failure says nothing and keeps the last answer, since every deploy takes the API away
   * for some seconds; so does an answer that a later request has overtaken.
   */
  async ask(date: string): Promise<boolean> {
    const request = ++this.#asked;
    let sightings: Occurrence[];
    try {
      sightings = await fetchDaySightings(date, AbortSignal.timeout(TIMEOUT_MS));
    } catch {
      return false;
    }
    if (request <= this.#taken) return false;
    this.#taken = request;
    const text = JSON.stringify(sightings);
    if (this.#held?.date === date && this.#held.text === text) return false;
    this.#held = {date, sightings, text};
    return true;
  }

  /** The sightings last answered for `date`, or null when the page has no answer for it. */
  on(date: string): Occurrence[] | null {
    return this.#held?.date === date ? this.#held.sightings : null;
  }

  /**
   * After the visitor's own save or delete: an answer to a request already made describes
   * the store as it was, so none is taken. A deleted sighting also leaves the answer held.
   */
  overtake(deleted?: string): void {
    this.#taken = this.#asked;
    if (deleted === undefined || !this.#held) return;
    const sightings = this.#held.sightings.filter(o => o.id !== deleted);
    this.#held = {date: this.#held.date, sightings, text: JSON.stringify(sightings)};
  }
}
