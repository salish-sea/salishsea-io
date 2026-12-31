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

/**
 * A time of day ("14:05") on a date, on Washington's clock, as epoch seconds: the first of the
 * two where the clocks went back, and null where they went forward past it.
 */
export function timeOn(date: string, time: string): number | null {
  const plain = Temporal.PlainDateTime.from(`${date}T${time}`);
  const zoned = plain.toZonedDateTime(OBSERVATION_TIME_ZONE, {disambiguation: 'earlier'});
  return zoned.toPlainDateTime().equals(plain) ? zoned.epochMilliseconds / 1000 : null;
}

/** "13:05" from what a curator types, on the 24-hour clock or with am or pm ("1:05 pm"), or null. */
export function parseTime(text: string): string | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*(?:([ap])\.?\s*(?:m\.?)?)?\s*$/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const half = m[3]?.toLowerCase();
  if (Number(m[2]) > 59 || (half ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (half) hour = hour % 12 + (half === 'p' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${m[2]}`;
}

/** "14:05", as a time field takes it. */
export const fieldTime = (at: number): string => clock(at);

/** The start of a longer text, never ending in half an emoji: by default a line or two, as a reply under a report is shown. */
export const excerpt = (text: string, most = 140) =>
  text.length > most ? `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : text;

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
 * The line down a group's left edge, for rows listed newest first: between a row and the next one
 * down that is on the track, when the upper one was measured from it. A row off the track has the
 * line pass through. Where a row is listed out of time order (another curator corrected its time),
 * no line is drawn between rows that aren't measured from each other.
 */
export function trackLines(rows: readonly ReviewRow[], hops: ReadonlyMap<string, Hop>): Map<string, TrackCell> {
  const lines = new Map<string, TrackCell>();
  const track = rows.filter(onTrack);
  let down: Hop['step'] | undefined, at = 0;
  for (const row of rows) {
    if (!onTrack(row)) {
      lines.set(row.id, {up: down, down});
      continue;
    }
    const hop = hops.get(row.id), below = track[++at];
    const next = hop && below && hop.from === below.id ? hop.step : undefined;
    lines.set(row.id, {up: down, down: next});
    down = next;
  }
  return lines;
}
