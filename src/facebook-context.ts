// Which animals a report means when it names none: "They have turned west at Camano Head"
// means the T137s that the post (or the comment it answers) named. Orca Network's staff
// update the day's post as they learn who the animals are ("EDIT W/ IDs - T137s"), so the
// post's text as it stands is the best guess, as long as everything it names is of one kind.
// The page shows these apart from what a report's own text names.

import type { Row } from './facebook-rows.ts';
import type { ThreadGain } from './facebook-thread.ts';

/** The animals a row means but doesn't name, and where they come from. */
export type Borrowed = {labels: string[], from: 'post' | 'comment' | 'reply'};

/** What a row's own text names as present (codes, pods and populations), as the page writes them. */
export function ownNames(row: Pick<Row, 'reading'>): {kind: string, label: string}[] {
  return (row.reading.claims ?? []).filter((c) => c.presence !== 'absent')
    .map((c) => ({ kind: kindOf(c.code), label: c.code + (c.certainty !== 'certain' ? '?' : '') }));
}

/**
 * What a code's letters say it is: the same letters are one kind. J, K and L are one kind
 * (the pods travel together), and the three prefixes of the BC humpback catalogue are one.
 * This compares letters; it makes no claim about what they stand for.
 */
export function kindOf(code: string): string {
  const letters = /^[A-Z]+/.exec(code)?.[0] ?? code;
  if (/^[JKL]$/.test(letters)) return 'JKL';
  if (/^BC[XYZ]$/.test(letters)) return 'BC';
  return letters;
}

// The species the letters of a catalogue name belong to, as register entities: the orcas'
// pods, codes and populations, and the BC humpback catalogue.
const ORCA = 'SSA:0000900', HUMPBACK = 'SSA:0000901', BALEEN = 'SSA:0000935';
const SPECIES: Record<string, string[]> = { JKL: [ORCA], T: [ORCA], B: [ORCA], S: [ORCA], BC: [HUMPBACK, BALEEN] };

/** Whether a row names, by its common word, a kind of animal that none of these names is. */
function otherAnimal(row: Pick<Row, 'reading'>, labels: readonly string[]): boolean {
  const taxa = row.reading.taxa ?? [];
  return !!taxa.length && !labels.some((l) => taxa.some((t) => SPECIES[kindOf(l)]?.includes(t.taxon)));
}

/** Whether a row's text names any animal, present or absent: such a row keeps to what it says. */
export function namesAny(row: Pick<Row, 'reading'>): boolean {
  return !!row.reading.claims?.length;
}

/** Whether a row says anything a sighting says: a time, a heading, a behaviour or a place. */
function saysSighting(row: Row): boolean {
  return !!(row.clock || row.reading.direction || row.reading.behaviour?.length || row.places.length);
}

/** The animals a post's own lines name, which its reports that name none borrow: none when they are of two kinds. */
export function postLabels(rows: readonly Row[], standing: ReadonlySet<string> = new Set()): string[] {
  const names = rows.filter((r) => r.kind === 'line' && !r.gone && !standing.has(r.text)).flatMap(ownNames);
  return new Set(names.map((n) => n.kind)).size === 1 ? [...new Set(names.map((n) => n.label))] : [];
}

/** Whether a row can mean these animals: it names none, and no other kind of animal. */
export const canBorrow = (row: Pick<Row, 'reading'>, labels: readonly string[]): boolean =>
  !!labels.length && !row.reading.claims?.length && !otherAnimal(row, labels);

/**
 * For one post's rows, the animals each row means but doesn't name, by row key. Only rows
 * that say something a sighting says get one: "Thank you" means no animals. `standing` is the
 * set of standing texts to skip; `eligible`, if given, the keys of the rows that are reports;
 * `thread`, if given, threadFor's result: a comment that names no animals takes those its
 * author names in replies ("Js so far") before the post's, and so do its author's other
 * replies, from: 'reply'.
 */
export function contextFor(rows: readonly Row[], standing: ReadonlySet<string> = new Set(), eligible: ReadonlySet<string> | null = null,
  thread: ReadonlyMap<string, Pick<ThreadGain, 'animals'>> = new Map()): Map<string, Borrowed> {
  const live = rows.filter((r) => !standing.has(r.text));
  const fromPost = postLabels(rows, standing);
  const byComment = new Map(live.flatMap((r) => r.commentId ? [[r.commentId, r] as const] : []));

  const out = new Map<string, Borrowed>();
  for (const r of live) {
    // Only a report borrows (facebook-classify.ts): a question or a credit line means no animals.
    if ((eligible && !eligible.has(r.key)) || namesAny(r) || !saysSighting(r)) continue;
    const parent = r.kind === 'reply' && r.replyTo ? byComment.get(r.replyTo) : null;
    // A reply under a comment that rules animals out ("no Js") keeps to that: it borrows none.
    if (parent && namesAny(parent) && !ownNames(parent).length) continue;
    const parentNames = parent ? [...new Set(ownNames(parent).map((n) => n.label))] : [];
    // What the comment's author named in its thread: for the comment itself, and for the
    // author's own other replies. Someone else's reply may be about other animals.
    const replyNames = (parent ? (parent.author === r.author && !namesAny(parent) ? thread.get(parent.key)?.animals : null) : thread.get(r.key)?.animals) ?? [];
    const borrowed: Borrowed | null = parentNames.length ? { labels: parentNames, from: 'comment' }
      : replyNames.length ? { labels: replyNames, from: 'reply' }
      : fromPost.length ? { labels: fromPost, from: 'post' } : null;
    // "Humpback off Mukilteo" under a post about T137s means none of them.
    if (borrowed && !otherAnimal(r, borrowed.labels)) out.set(r.key, borrowed);
  }
  return out;
}
