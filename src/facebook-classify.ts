// What each row of a post is, before anything is read from it as a sighting. Most rows are
// not reports: a day post's own text holds its title, thanks, staff edits and, under each
// report, a line crediting its reporter; comments hold questions, the staff's time stamps
// for a comment that gave none, hydrophone and webcam detections, "nothing seen" and talk.
// Reading a question's "north or south?" as a heading, or a credit line as a place, made
// most of the demo's mistakes (Fable's review of 2026-11-15). The rules are plain, so a
// person can see why a row got its kind.

import { parseTitle, type PostTitle } from './facebook-title.ts';
import { byTime, type Row } from './facebook-rows.ts';

export type RowKind =
    | 'title' | 'standing' | 'other post' | 'thanks' | 'staff edit' | 'webcam' | 'hydrophone' | 'report'
    | 'credit' | 'note' | 'edited away' | 'staff time' | 'question' | 'nothing seen' | 'continuation' | 'talk';

export const REPORT_KINDS: ReadonlySet<RowKind> = new Set<RowKind>(['report']);

const TIME_THEN_DASH = /^\W*(?:\d{1,2}[:.]\d{2}|\d{3,4})\s*(?:[ap]\.?m\.?)?\s*[-–—]/i;
const STAFF = /^orca network$/i;
// A text that starts with a time: "1150", "11:30", "11:30am", "11am".
const STARTS_WITH_TIME = /^\W*(?:\d{1,2}[:.]?\d{2}|\d{1,2}\s*[ap]\.?m\.?)(?![\d])/i;
// Words that say something was seen, so a row using them is a report even when the reader
// finds no place or time in it ("Just saw his blow directly out from stamm").
const SEEN = /\b(see|seen|saw|seeing|visible|fins?|blows?|breach\w*|spotted|surfac\w*|spyhop\w*|tail ?slap\w*|fluke\w*|dorsals?|viewing|watching)\b/i;
const HYDROPHONE = /\b(calls?|calling|hydro(phone)?s?|audible|vocals?|vocalizing|clicks|echolocation|heard)\b/i;
const WEBCAM = /\b(live ?stream|webcam|web cam|cam)\b/i;

/** Long text in two posts or more is the group's standing notes (the laws, where to see more), not a report. */
export const STANDING_MIN_CHARS = 60;

/** The texts that stand in two posts or more, among these rows. */
export function standingTexts(rows: Iterable<{postId: string, text: string}>): Set<string> {
    const posts = new Map<string, Set<string>>();
    for (const r of rows) {
        if (r.text.length < STANDING_MIN_CHARS) continue;
        const ids = posts.get(r.text);
        if (ids) ids.add(r.postId);
        else posts.set(r.text, new Set([r.postId]));
    }
    return new Set([...posts].filter(([, ids]) => ids.size >= 2).map(([text]) => text));
}

/** The name a reply starts with (the person it answers, as Facebook writes it) and the text after it. */
export function mentionOf(text: string, names: readonly string[]): {name: string | null, rest: string} {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const n of sorted) if (text.startsWith(n) && /^[\s,:–—-]/.test(text.slice(n.length))) return { name: n, rest: text.slice(n.length).replace(/^[\s,:–—-]+/, '') };
  return { name: null, rest: text };
}

/** A reply's text without the name it starts with. */
export const stripMention = (text: string, names: readonly string[]) => mentionOf(text, names).rest;

/** A staff reply giving a comment the time it lacked: "thanks! time, 9:22", "time 1:15pm". */
export function staffTime(row: Pick<Row, 'kind' | 'author' | 'text'>): string | null {
  if (row.kind !== 'reply' || !STAFF.test(row.author ?? '')) return null;
  const m = /\btime[,:]?\s*(\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?)/i.exec(row.text);
  return m ? m[1]! : null;
}

/**
 * The time the staff's replies give each row, as written, by row key. A reply is for whoever
 * it answers: the name it starts with, or else the one Facebook says it answers (`answers`).
 * With neither, or with the name of the comment's author, it is for the comment at the head
 * of the thread; otherwise for that person's latest reply before it.
 */
export function staffTimes(rows: readonly Row[], answers: (row: Row) => string | undefined = () => undefined,
  /** Filled, if given, with the key of the reply each time came from, by the key of the row it times. */
  replies?: Map<string, string>): Map<string, string> {
  const names = rows.flatMap((r) => r.author ? [r.author] : []);
  const head = new Map(rows.flatMap((r) => r.kind === 'comment' && r.commentId ? [[r.commentId, r] as const] : []));
  const out = new Map<string, string>();
  for (const r of rows) {
    const time = staffTime(r);
    if (!time || !r.replyTo) continue;
    const name = mentionOf(r.text, names).name ?? answers(r);
    const comment = head.get(r.replyTo);
    const target = !name || name === comment?.author ? comment
      : rows.filter((x) => x.replyTo === r.replyTo && x.author === name && byTime(x, r) < 0).sort(byTime).at(-1);
    if (target && !out.has(target.key)) {
      out.set(target.key, time);
      replies?.set(target.key, r.key);
    }
  }
  return out;
}

/**
 * For one post's rows: the post's title (null when it is not a day post) and each row's
 * kind, by key. Without a title nothing is a sighting, unless `untitled` asks for the rows
 * to be read all the same: a title staff wrote some other way would otherwise hide a day.
 */
export function classifyPost(rows: readonly Row[], standing: ReadonlySet<string> = new Set(), {untitled = false} = {}): {title: PostTitle | null, kinds: Map<string, RowKind>} {
  // The post as it stands: a line edited away (a title staff have since changed) is not its text.
  const lines = rows.filter((r) => r.kind === 'line' && !r.gone).sort((a, b) => a.seq - b.seq);
  const first = lines[0];
  const title = first ? parseTitle(first.text, first.firstSeen) : null;
  const kinds = new Map<string, RowKind>();
  const says = (r: Row) =>
    !!(r.clock || r.reading.direction || r.reading.behaviour?.length || r.reading.claims?.length || r.places.length);

  let afterReport = false;
  for (const r of lines) {
    let k: RowKind;
    if (standing.has(r.text)) k = 'standing';
    else if (!title && !untitled) k = 'other post';
    // A line that reads as a title is no report: an old wording of the title stays beside the new.
    else if ((title && r === first) || parseTitle(r.text, r.firstSeen)) k = 'title';
    else if (/^\W*(big |huge |many )?(thanks|thank you|appreciations|shout ?out)/i.test(r.text)) k = 'thanks';
    else if (/^\W*edit\b/i.test(r.text)) k = 'staff edit';
    // A detection is a detection even when it starts with its time ("11:30 - calls loud and clear").
    else if (WEBCAM.test(r.text)) k = 'webcam';
    else if (HYDROPHONE.test(r.text) && !SEEN.test(r.text)) k = 'hydrophone';
    else if (TIME_THEN_DASH.test(r.text)) k = 'report';
    else if (afterReport && r.text.split(/\s+/).length <= 6 && !/\d/.test(r.text) && !says(r) && !SEEN.test(r.text)) k = 'credit';
    else k = says(r) || SEEN.test(r.text) ? 'report' : 'note';
    afterReport = k === 'report' || (afterReport && k === 'credit');
    kinds.set(r.key, k);
  }
  for (const r of rows.filter((r) => r.kind === 'line' && r.gone)) kinds.set(r.key, 'edited away');

  const byId = new Map(rows.flatMap((r) => r.commentId ? [[r.commentId, r] as const] : []));
  const names = rows.flatMap((r) => r.author ? [r.author] : []);
  for (const r of rows.filter((r) => r.kind !== 'line')) {
    // A link's query string ("salishsea.io/?d=…") is not a question mark.
    const t = stripMention(r.text, names).replace(/\bhttps?:\/\/\S+/g, '');
    const parent = r.replyTo ? byId.get(r.replyTo) : null;
    let k: RowKind;
    if (standing.has(r.text)) k = 'standing';
    else if (!title && !untitled) k = 'other post';
    else if (staffTime(r)) k = 'staff time';
    // A question, even one that gives a time ("Were they off Camano at 11:30?"); but a report
    // that starts with its time and ends by asking something ("1150 northbound, any IDs?") is a report.
    else if (/\?/.test(t) && !STARTS_WITH_TIME.test(t)) k = 'question';
    else if (/\b(no sign|nothing seen|nothing yet|haven'?t seen|have not seen|not seeing|no visuals?|no luck|lost (sight|them))\b/i.test(t)) k = 'nothing seen';
    else if (WEBCAM.test(t)) k = 'webcam';
    else if (HYDROPHONE.test(t) && !SEEN.test(t)) k = 'hydrophone';
    else if (/^\W*(thanks|thank you|ty|thx)\b/i.test(t) && t.split(/\s+/).length <= 8 && !says(r)) k = 'thanks';
    else if (says(r) || SEEN.test(t)) k = 'report';
    else if (parent && parent.author === r.author) k = 'continuation';
    else k = 'talk';
    kinds.set(r.key, k);
  }
  return { title, kinds };
}
