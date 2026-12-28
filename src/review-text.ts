/** The pure parts of the review page's table (review-table.ts): times, the track line and the highlighted text. */

import { Temporal } from 'temporal-polyfill/implementation';

import { inObservationZone, OBSERVATION_TIME_ZONE, observedClock, observedClockRange, observedZoneName } from './constants.ts';
import type { Hop, Mark, ReviewRow } from './review-day.ts';

const iso = (at: number) => new Date(at * 1000).toISOString();
const clock = (at: number) => inObservationZone(iso(at)).toPlainTime().toString({smallestUnit: 'minute'});

/**
 * The name of Washington's clock that all these times are on, or null when the clock changes
 * among them, so each must name its own (decision 127).
 */
export function sharedZone(times: readonly number[]): 'PST' | 'PDT' | null {
  const zones = new Set(times.map(at => observedZoneName(iso(at))));
  return zones.size === 1 ? [...zones][0]! : null;
}

/**
 * "10:05", or "10:00–10:20", on Washington's clock, which the column's heading names; with
 * `named`, the clock is named here instead.
 */
export function clockText(at: number, until: number | null, named = false): string {
  if (named) return until === null ? observedClock(iso(at)) : observedClockRange(iso(at), iso(until));
  return until === null ? clock(at) : `${clock(at)}–${clock(until)}`;
}

/** A time of day ("14:05") on a date, on Washington's clock, as epoch seconds. */
export const timeOn = (date: string, time: string): number =>
  Temporal.PlainDateTime.from(`${date}T${time}`).toZonedDateTime(OBSERVATION_TIME_ZONE).epochMilliseconds / 1000;

/** "14:05", as a time field takes it. */
export const fieldTime = (at: number): string => clock(at);

/** A reply under a report, cut to a line or two. */
export const excerpt = (text: string) => text.length > 140 ? `${text.slice(0, 139)}…` : text;

/** A report's text in pieces, each place it names a piece of its own; an overlapping mark is skipped. */
export function marked(text: string, marks: readonly Mark[]): {text: string, mark?: Mark}[] {
  const parts: {text: string, mark?: Mark}[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start < at) continue;
    if (mark.start > at) parts.push({text: text.slice(at, mark.start)});
    parts.push({text: text.slice(mark.start, mark.end), mark});
    at = mark.end;
  }
  if (at < text.length) parts.push({text: text.slice(at)});
  return parts;
}

/** Whether a report is on its group's track: it has a time and a place to measure from. */
export const onTrack = (row: ReviewRow) => row.at !== null && !!row.place;

/** The speed step of the line above and below a row's node: undefined for no line, null for a hop of unknown speed. */
export type TrackCell = {up: Hop['step'] | undefined, down: Hop['step'] | undefined};

/**
 * The line down a group's left edge, for rows listed newest first: below a row, to the report it
 * was measured from; above it, from the newer report measured from it. A row off the track has
 * the line pass through.
 */
export function trackLines(rows: readonly ReviewRow[], hops: ReadonlyMap<string, Hop>): Map<string, TrackCell> {
  const lines = new Map<string, TrackCell>();
  let down: Hop['step'] | undefined;
  for (const row of rows) {
    if (!onTrack(row)) {
      lines.set(row.id, {up: down, down});
      continue;
    }
    const hop = hops.get(row.id);
    lines.set(row.id, {up: down, down: hop?.step});
    down = hop?.step;
  }
  return lines;
}
