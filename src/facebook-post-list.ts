/**
 * The Facebook posts the store has, by the day each is about, and which of them to send again
 * (decision 117, bd salish-i1a.3.35). A post is complete once a send with every comment open took
 * it after its day ended, since people comment on it all day. Pure; review-posts.ts draws it.
 */

import { Temporal } from 'temporal-polyfill/implementation';

import { OBSERVATION_TIME_ZONE, observedDate } from './constants.ts';
import { parseTitle } from './facebook-title.ts';
import { postLabel } from './review-day.ts';

/** A post as GET /api/review/post-list gives it (api/facebook-merge.ts). Times are ISO 8601, UTC. */
export type PostSummary = {
  post_id: string,
  group_id: string,
  /** The post's first line as it stands, and when it was first seen; null for a post with no text. */
  first_line: {text: string, first_seen_at: string} | null,
  /** The comments kept, those since deleted from Facebook included. */
  comments: number,
  first_sent_at: string,
  last_sent_at: string,
  /** The latest send with every comment open, if there has been one. */
  complete_at: string | null,
  /** Who made the latest send; null for a post brought over from the trial site, which didn't keep it. */
  sent_by: {id: number, name: string} | null,
};

/** Whether a post is to be sent again, and why. */
export type SendState =
  /** All of it was taken after its day ended. */
  | 'complete'
  /** Its day isn't over. */
  | 'day not over'
  /** Its latest send was before its day ended. */
  | 'sent too early'
  /** It was sent after its day ended, but not known to be with every comment open. */
  | 'comments missing';

export const SEND_STATE_WORDS: Record<SendState, string> = {
  'complete': 'Sent after the day ended',
  'day not over': 'Send again when the day is over',
  'sent too early': 'Send again: last sent before the day ended',
  'comments missing': 'Send again: comments may be missing',
};

export type ListedPost = {id: string, url: string, label: string, comments: number, lastSentAt: string,
  sentBy: PostSummary['sent_by'], state: SendState};

/** A day with posts, or a run of days with none, newest first. */
export type ListedDays =
  | {kind: 'day', date: string, posts: ListedPost[], /** The numbered groups with no post among them. */ missing: number[]}
  | {kind: 'none', from: string, to: string};

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** "TWO" or "2" as 2; null for anything else. */
function groupNumber(word: string): number | null {
  const named = NUMBERS.indexOf(word.toLowerCase()) + 1;
  return named || (/^\d{1,2}$/.test(word) ? Number(word) : null) || null;
}

/**
 * The groups a day's titles skip: they number the groups when several are out, so a GROUP THREE
 * with no GROUP TWO is a post nobody has sent. The first group's post often has no number.
 */
function missingGroups(titles: readonly ReturnType<typeof parseTitle>[]): number[] {
  const groups = titles.filter(t => t !== null && t.kind !== 'baleen whales');
  const numbers = new Set(groups.map(t => t!.group === null ? 1 : groupNumber(t!.group)).filter(n => n !== null));
  return Array.from({length: Math.max(0, ...numbers)}, (_, i) => i + 1).filter(n => !numbers.has(n));
}

function stateOf(post: PostSummary, date: Temporal.PlainDate, now: Temporal.Instant): SendState {
  const ended = date.add({days: 1}).toZonedDateTime(OBSERVATION_TIME_ZONE).toInstant();
  const after = (time: string) => Temporal.Instant.compare(Temporal.Instant.from(time), ended) >= 0;
  if (post.complete_at && after(post.complete_at)) return 'complete';
  if (Temporal.Instant.compare(now, ended) < 0) return 'day not over';
  return after(post.last_sent_at) ? 'comments missing' : 'sent too early';
}

/** Every day from the earliest post's to today, newest first, with its posts in the order they were started. */
export function listPosts(posts: readonly PostSummary[], now: Temporal.Instant = Temporal.Now.instant()): ListedDays[] {
  const today = now.toZonedDateTimeISO(OBSERVATION_TIME_ZONE).toPlainDate();
  const byDay = new Map<string, {post: PostSummary, title: ReturnType<typeof parseTitle>}[]>();
  for (const post of posts) {
    const line = post.first_line;
    const title = line && parseTitle(line.text, Date.parse(line.first_seen_at) / 1000);
    // A title gives no year and may have a typo, so one dated after the day it was first seen is not believed.
    const date = title && title.date <= observedDate(line!.first_seen_at).toString() ? title.date : observedDate(post.first_sent_at).toString();
    byDay.set(date, [...byDay.get(date) ?? [], {post, title}]);
  }
  const dates = [...byDay.keys()].sort().reverse();
  const days: ListedDays[] = [];
  /** The day listed last, tomorrow to begin with, so that today counts as a day that may have no post. */
  let above = today.add({days: 1});
  for (const date of dates) {
    const day = Temporal.PlainDate.from(date);
    if (Temporal.PlainDate.compare(day.add({days: 1}), above) < 0)
      days.push({kind: 'none', from: day.add({days: 1}).toString(), to: above.subtract({days: 1}).toString()});
    // Facebook numbers posts as they are made.
    const listed = byDay.get(date)!.toSorted((a, b) =>
      a.post.post_id.length - b.post.post_id.length || (a.post.post_id < b.post.post_id ? -1 : 1));
    days.push({
      kind: 'day', date, missing: missingGroups(listed.map(l => l.title)),
      posts: listed.map(({post, title}) => ({
        id: post.post_id,
        url: `https://www.facebook.com/groups/${encodeURIComponent(post.group_id)}/posts/${encodeURIComponent(post.post_id)}/`,
        label: title && (title.group || title.kind || title.region) ? postLabel(title) : post.first_line?.text ?? postLabel(null),
        comments: post.comments, lastSentAt: post.last_sent_at, sentBy: post.sent_by, state: stateOf(post, day, now),
      })),
    });
    above = day;
  }
  return days;
}

/** Whether a post's state asks for it to be sent again now. */
export const toSendAgain = (post: ListedPost) => post.state === 'sent too early' || post.state === 'comments missing';
