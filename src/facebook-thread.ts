// What a report's replies add to it (bd salish-i1a.3.12). A reply is often the report's
// missing half: the observer adds to their own comment ("Viewing from stamm", "Js so far"),
// or answers a question with "yes", which confirms what the question proposed ("are they
// headed south?" "yes"). The staff's "time, 9:22" replies are read by facebook-classify.ts's
// staffTime. Only the observer's own replies count: someone else's "east of yellow buoy"
// may be a different sighting.

import { mentionOf, type RowKind } from './facebook-classify.ts';
import { ownNames, namesAny } from './facebook-context.ts';
import { byTime, type Row } from './facebook-rows.ts';

/** What a report comment gains from its thread. */
export type ThreadGain<P = {name: string}> = {
  clock: string | null,
  /** The key of the row the clock time was read from. */
  clockFrom: string | null,
  direction: string | null,
  places: P[],
  animals: string[],
  /** The keys of the replies that gave something. */
  from: string[],
};

const YES = /^\W*(yes|yep|yeah|yup|correct|confirmed)\b/i;
// A question that offers a choice ("north or south?") proposes nothing a "yes" confirms.
const CHOICE = /\bor\b/i;
// The kinds of the author's replies that can add to their report (facebook-classify.ts): a
// continuation is what says nothing on its own, such as "Orca Network yes."
const ADDS: ReadonlySet<RowKind> = new Set<RowKind>(['report', 'continuation']);

const byThread = <P extends {name: string}>(rows: readonly Row<P>[]) => {
  const replies = new Map<string | null, Row<P>[]>();
  for (const r of rows.filter((r) => r.kind === 'reply' && !r.gone)) {
    const list = replies.get(r.replyTo);
    if (list) list.push(r);
    else replies.set(r.replyTo, [r]);
  }
  for (const list of replies.values()) list.sort(byTime);
  return replies;
};

// Words that put a reply at a later moment than the report it is under: "They are back",
// "still here", "moving again". A rule to be measured on the corpus: each word has other uses
// ("off the back of the ferry", "since this morning"), and a later sighting may use none.
const LATER = /\b(now|again|back|still|update|returned|since)\b/i;

/**
 * The replies under their author's own report that are part of it, not sightings of their
 * own, by the report's key. After someone else's question, the author's first reply is the
 * answer, timed or not ("what time was this?" "11:35"). Any other reply of theirs adds to
 * the report ("Viewing from stamm", "Js so far") unless it is a later sighting: it gives a
 * clock time, or says so (LATER). Only replies that read as reports are listed.
 */
export function foldedReplies<P extends {name: string}>(rows: readonly Row<P>[], kinds: ReadonlyMap<string, RowKind>, reports: ReadonlySet<string>,
  /** Filled, if given, for a reply that is part only because it answers a question, with that question's key. */
  questions?: Map<string, string>): Map<string, Row<P>[]> {
  const replies = byThread(rows);
  const out = new Map<string, Row<P>[]>();
  for (const c of rows.filter((r) => r.kind === 'comment' && !r.gone && reports.has(r.key))) {
    let asked: string | null = null;
    for (const r of replies.get(c.commentId) ?? []) {
      if (r.author !== c.author) { if (kinds.get(r.key) === 'question') asked = r.key; }
      else {
        const later = !!(r.clock || LATER.test(r.text));
        if ((asked !== null || !later) && reports.has(r.key)) {
          out.set(c.key, [...(out.get(c.key) ?? []), r]);
          if (later && asked !== null) questions?.set(r.key, asked);
        }
        asked = null;
      }
    }
  }
  return out;
}

/**
 * For one post's rows, what each report comment gains from its thread, by the comment's key.
 * A field is given only when the comment doesn't say it itself; places are the ones the
 * comment doesn't name. A reply gives something if it is part of the report (foldedReplies)
 * or is no report of its own ("yes."), and a "yes" gives what the question proposed. `kinds` is classifyPost's; `reports` the keys of the rows that are
 * reports.
 */
export function threadFor<P extends {name: string}>(rows: readonly Row<P>[], kinds: ReadonlyMap<string, RowKind>, reports: ReadonlySet<string>,
  /** Filled, if given, with the keys of the rows each report's gains came from, by the report's key. */
  sources?: Map<string, Set<string>>): Map<string, ThreadGain<P>> {
  const live = rows.filter((r) => !r.gone);
  const names = rows.flatMap((r) => r.author ? [r.author] : []);
  const replies = byThread(rows);
  const folded = new Set([...foldedReplies(rows, kinds, reports).values()].flat().map((r) => r.key));
  const out = new Map<string, ThreadGain<P>>();
  for (const c of live.filter((r) => r.kind === 'comment' && reports.has(r.key))) {
    const thread = replies.get(c.commentId) ?? [];
    const got: ThreadGain<P> = { clock: null, clockFrom: null, direction: null, places: [], animals: [], from: [] };
    const seen = new Set(c.places.map((p) => p.name));
    // The comment's own animals already show, so it gains only others ("Ks too"). One that
    // only rules animals out ("no Js") keeps to what it says, and gains none.
    const claimed = new Set((c.reading.claims ?? []).map((x) => x.code));
    const rulesOut = namesAny(c) && !ownNames(c).length;
    const take = (src: Row<P>, via: Row<P>) => {
      let gave = false;
      if (!c.clock && !got.clock && src.clock && src !== c) { got.clock = src.clock; got.clockFrom = src.key; gave = true; }
      if (!c.reading.direction && !got.direction && src.reading.direction) { got.direction = src.reading.direction; gave = true; }
      for (const p of src.places) if (!seen.has(p.name)) { seen.add(p.name); got.places.push(p); gave = true; }
      if (!rulesOut) for (const n of ownNames(src)) if (!claimed.has(n.label.replace(/\?$/, '')) && !got.animals.includes(n.label)) { got.animals.push(n.label); gave = true; }
      if (gave && !got.from.includes(via.key)) got.from.push(via.key);
      // The row it came from too, which for a "yes" is the question it confirmed.
      if (gave && sources) sources.set(c.key, new Set([...sources.get(c.key) ?? [], src.key, via.key]));
    };
    thread.forEach((r, i) => {
      // A reply that is a report of its own has its own places, heading and time, and gives
      // this one nothing (foldedReplies).
      if (r.author !== c.author || (reports.has(r.key) && !folded.has(r.key))) return;
      const k = kinds.get(r.key)!;
      // The reply's own words first, if it reports: "12:20 no sign of them" gives no time to
      // the sighting. A question it confirms fills only what they leave out, even when the
      // rest of the reply is filed as something else ("yes, lost sight of them now").
      if (ADDS.has(k)) take(r, r);
      const { name, rest } = mentionOf(r.text, names);
      if (k !== 'question' && YES.test(rest)) {
        // The question it answers: the latest before it by the person it names, or else the latest by anyone.
        const asked = thread.slice(0, i).reverse().filter((q) => q.author !== c.author && kinds.get(q.key) === 'question');
        const q = asked.find((q) => q.author === name) ?? asked[0];
        if (q && !CHOICE.test(mentionOf(q.text, names).rest)) take(q, r);
      }
    });
    if (got.clock || got.direction || got.places.length || got.animals.length) out.set(c.key, got);
  }
  return out;
}
