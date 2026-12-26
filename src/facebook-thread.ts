// What a report's replies add to it (bd salish-i1a.3.12). A reply is often the report's
// missing half: the observer adds to their own comment ("Viewing from stamm", "Js so far"),
// or answers a question with "yes", which confirms what the question proposed ("are they
// headed south?" "yes"). The staff's "time, 9:22" replies are read by facebook-classify.ts's
// staffTime. Only the observer's own replies count: someone else's "east of yellow buoy"
// may be a different sighting.

import { mentionOf, type RowKind } from './facebook-classify.ts';
import { ownNames, namesAny } from './facebook-context.ts';
import type { Row } from './facebook-rows.ts';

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
  for (const list of replies.values()) list.sort((a, b) => a.firstSeen - b.firstSeen || a.seq - b.seq);
  return replies;
};

/**
 * The replies that answer a question under their author's own report ("where are you viewing
 * from?" "Across from Burfoot"; "what time was this?" "11:35"), by the report's key: the
 * author's first reply after someone else's question, if it reads as a report. Such a reply
 * is part of that report, not a second sighting. A later reply is a report of its own.
 */
export function answersIn<P extends {name: string}>(rows: readonly Row<P>[], kinds: ReadonlyMap<string, RowKind>, reports: ReadonlySet<string>): Map<string, Row<P>[]> {
  const replies = byThread(rows);
  const out = new Map<string, Row<P>[]>();
  for (const c of rows.filter((r) => r.kind === 'comment' && !r.gone && reports.has(r.key))) {
    let asked = false;
    for (const r of replies.get(c.commentId) ?? []) {
      if (r.author !== c.author) asked ||= kinds.get(r.key) === 'question';
      else {
        if (asked && reports.has(r.key)) out.set(c.key, [...(out.get(c.key) ?? []), r]);
        asked = false;
      }
    }
  }
  return out;
}

/**
 * For one post's rows, what each report comment gains from its thread, by the comment's key.
 * A field is given only when the comment doesn't say it itself; places are the ones the
 * comment doesn't name. A reply gives something if it answers a question (answersIn) or is
 * no report of its own ("yes."), and a "yes" gives what the question proposed. `kinds` is classifyPost's; `reports` the keys of the rows that are
 * reports.
 */
export function threadFor<P extends {name: string}>(rows: readonly Row<P>[], kinds: ReadonlyMap<string, RowKind>, reports: ReadonlySet<string>): Map<string, ThreadGain<P>> {
  const live = rows.filter((r) => !r.gone);
  const names = rows.flatMap((r) => r.author ? [r.author] : []);
  const replies = byThread(rows);
  const answers = new Set([...answersIn(rows, kinds, reports).values()].flat().map((r) => r.key));
  const out = new Map<string, ThreadGain<P>>();
  for (const c of live.filter((r) => r.kind === 'comment' && reports.has(r.key))) {
    const thread = replies.get(c.commentId) ?? [];
    const got: ThreadGain<P> = { clock: null, clockFrom: null, direction: null, places: [], animals: [], from: [] };
    const seen = new Set(c.places.map((p) => p.name));
    // The comment's own animals already show, and one that rules animals out ("no Js")
    // keeps to what it says: only a comment that names none gains them.
    const namesOwn = namesAny(c);
    const take = (src: Row<P>, via: Row<P>) => {
      let gave = false;
      if (!c.clock && !got.clock && src.clock && src !== c) { got.clock = src.clock; got.clockFrom = src.key; gave = true; }
      if (!c.reading.direction && !got.direction && src.reading.direction) { got.direction = src.reading.direction; gave = true; }
      for (const p of src.places) if (!seen.has(p.name)) { seen.add(p.name); got.places.push(p); gave = true; }
      if (!namesOwn) for (const n of ownNames(src)) if (!got.animals.includes(n.label)) { got.animals.push(n.label); gave = true; }
      if (gave && !got.from.includes(via.key)) got.from.push(via.key);
    };
    thread.forEach((r, i) => {
      // A reply that is a report of its own has its own places, heading and time, and gives
      // this one nothing: only an answer to a question is part of the report (answersIn).
      if (r.author !== c.author || (reports.has(r.key) && !answers.has(r.key))) return;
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
