// A day post's first line, the title Orca Network's staff give it: "Thursday, November 12th
// - ORCAS (Port Susan)", "Tuesday, November 10th - GROUP TWO ORCAS (Possession Sound)",
// "Sunday, November 8 - Baleen whale post for today ~". It gives every report in the post
// its date, and the kind of animal when a report names none. A post whose first line is
// not a dated title (an announcement) is not a day post.

import { Temporal } from 'temporal-polyfill/implementation';

import { observedDate } from './constants.ts';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// The weekday and month may be cut short: "Thurs, Nov 12", "Thursday Nov 12".
const WEEKDAY = String.raw`(?:mon|tue(?:s)?|wed(?:nes)?|thu(?:r(?:s)?)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?`;
const MONTH = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|') + '|sept';
const TITLE = new RegExp(String.raw`\b${WEEKDAY}\s+(${MONTH})\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b\s*[-–—~:]*\s*(.*)$`, 'i');

/** What a day post's title says. */
export type PostTitle = {date: string, kind: string | null, group: string | null, region: string | null};

/** How far after the day it was sent a title's date may be: one typed a little ahead is not last year's. */
const AHEAD = {days: 7};

/**
 * The date and subject of a day post from its first line, or null if it is not a day post.
 * Titles leave out the year. It is the latest that puts the date no more than a week after the
 * day the post was sent (`sentAt`, epoch seconds), since a post may be sent months after its day.
 */
export function parseTitle(line: string | undefined, sentAt: number): PostTitle | null {
  const m = TITLE.exec(line ?? '');
  if (!m) return null;
  const month = MONTHS.findIndex((name) => name.startsWith(m[1]!.toLowerCase().slice(0, 3))) + 1;
  const day = Number(m[2]);
  const latest = observedDate(Temporal.Instant.fromEpochMilliseconds(sentAt * 1000).toString()).add(AHEAD);
  const year = latest.year - (month > latest.month || (month === latest.month && day > latest.day) ? 1 : 0);
  // "November 32nd" is a typo, not a date: such a post has no title we can read.
  if (day < 1 || day > Temporal.PlainYearMonth.from({ year, month }).daysInMonth) return null;
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const rest = m[3]!;
  const kind = /baleen/i.test(rest) ? 'baleen whales'
    : /southern resident|srkw/i.test(rest) ? 'Southern Resident orcas'
    : /bigg'?s|transient/i.test(rest) ? "Bigg's orcas"
    : /humpback/i.test(rest) ? 'humpbacks'
    : /gr[ae]y whale/i.test(rest) ? 'gray whales'
    : /\borcas?\b/i.test(rest) ? 'orcas'
    : null;
  const group = /\bgroup\s+(\w+)/i.exec(rest)?.[1] ?? null;
  const region = /\(([^)]+)\)/.exec(rest)?.[1] ?? null;
  return { date, kind, group, region };
}
