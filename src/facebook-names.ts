/**
 * Keeps observers' names out of place matching (bd salish-i1a.3.30): many are places too
 * ("Clinton", "Smith", "April Point"). The names are those of the people in a post's thread,
 * and those its credit lines and thanks give. The place finder also hides a lone name in
 * parentheses that stands beside a first name or surname (place-finder.ts).
 */

import type { RowKind } from './facebook-classify.ts';
import type { Row } from './facebook-rows.ts';
import type { Found } from './place-finder.ts';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CAPITALISED = String.raw`\p{Lu}[\p{L}\p{M}'’.-]*`;
// A run of capitalised words, which may hold full names.
const CAPITALISED_RUN = new RegExp(String.raw`(?<![\p{L}])${CAPITALISED}(?:[ \t]+${CAPITALISED})+`, 'gu');
// A word that makes a capitalised run a place, a group or a day, not a person.
const NOT_A_PERSON = /\b(?:beach|point|pt|bay|park|head|harbou?r|island|spit|reef|lighthouse|pass|passage|narrows|cove|inlet|landing|marina|pier|dock|creek|river|lagoon|ferry|terminal|sound|channel|strait|lake|network|institute|center|centre|whale|whales|orca|orcas|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;
// Words that start or join such a run without being a name.
const NOT_A_NAME = new Set(['on', 'staff', 'member', 'volunteer', 'the', 'to', 'all', 'our', 'and', 'for', 'from', 'thanks', 'thank', 'you', 'appreciations', 'huge', 'big', 'many', 'shout', 'out', 'a', 'of', 'everyone']);

// Words that make a name an organisation's ("Langley Whale Center"), whose words are not a person's.
const ORGANISATION = /\b(?:network|institute|center|centre|whales?|orcas?|society|association|trust|watch|tours|charters|museum|group)\b/i;

type Finder = (text: string) => readonly Pick<Found, 'spans' | 'unknown'>[];

/** Whether the finder reads all of these words as listed places ("Port Townsend", "Edmonds Kingston"). */
function isPlaceName(name: string, finder: Finder): boolean {
  // After "at", so that a small community's name counts.
  const spans = finder(`at ${name}`).filter((f) => !f.unknown).flatMap((f) => f.spans);
  return [...name.matchAll(/[^\s]+/g)].every((w) => spans.some(([a, b]) => a <= w.index + 3 && w.index + 3 + w[0].length <= b));
}

/** Whether a capitalised name can be a person's, to be hidden from the finder. */
export function isPersonName(name: string, finder: Finder): boolean {
  return !ORGANISATION.test(name) && !isPlaceName(name, finder);
}

// Words that put what follows them somewhere: "everyone in Port Townsend and San Juan".
const LOCATED = new RegExp(String.raw`(?<![\p{L}])(?:[Ii]n|[Ff]rom|[Aa]t)[ \t]+(?:the[ \t]+)?(?:(?:${CAPITALISED}[ \t]+)*${CAPITALISED}[ \t]*(?:,|&|and)[ \t]*)*$`, 'u');

/** The people a post's credit lines and thanks name, as full names, or a credit line's one word. */
export function namedIn(rows: readonly Row[], kinds: ReadonlyMap<string, RowKind>, finder: Finder): string[] {
  const names = new Set<string>();
  for (const r of rows) {
    const kind = kinds.get(r.key);
    if (kind !== 'thanks' && kind !== 'credit') continue;
    const text = r.text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
    for (const m of text.matchAll(CAPITALISED_RUN)) {
      const run = m[0];
      // A word that is no name ends one: "Thanks Wren Clinton And Sam Sample" is two people.
      let words: string[] = [];
      for (const word of [...run.split(/[ \t]+/), null]) {
        if (word !== null && !NOT_A_NAME.has(word.toLowerCase())) { words.push(word); continue; }
        const name = words.join(' ').replace(/\.+$/, '');
        const at = m.index + run.indexOf(words[0] ?? '');
        if (words.length >= 2 && words.length <= 4 && !NOT_A_PERSON.test(name) && !LOCATED.test(text.slice(0, at)) && isPersonName(name, finder)) names.add(name);
        words = [];
      }
    }
    // A credit line can be a first name alone ("Patrick [PSWW chat]").
    const alone = text.trim().replace(/^[-–—~\s]+/, '');
    if (kind === 'credit' && new RegExp(`^${CAPITALISED}$`, 'u').test(alone) && !NOT_A_PERSON.test(alone) && isPersonName(alone, finder)) names.add(alone);
  }
  return [...names];
}

// Words of a two- or three-word line that say it places something and names nobody.
const PLACING_OR_TRAVEL = new Set(['off', 'at', 'near', 'from', 'past', 'by', 'in', 'on', 'north', 'south', 'east', 'west', 'northbound', 'southbound',
  'eastbound', 'westbound', 'heading', 'still', 'now', 'the', 'upper', 'lower', 'mid', 'central', 'northern', 'southern', 'eastern', 'western']);
const NAME_WORD = /^\p{Lu}[\p{Ll}\p{M}'’]+(?:-?\p{Lu}[\p{Ll}\p{M}'’]+)*$/u;
// "W.", "J.R."
const INITIALS = /^(?:\p{Lu}\.)+$/u;

/**
 * The name a line consists of, when the finder would read part of it as a place: a credit
 * line "Wren Clinton" is a person, not the town, and reading the town there would make the
 * line a report. Null when the line is anything else, says where on a place ("Central
 * Whidbey"), or is all listed places ("Edmonds Kingston").
 */
export function loneName(line: string, finder: Finder): string | null {
  const name = line.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').trim();
  const words = name.split(/[ \t]+/);
  if (words.length < 2 || words.length > 3 || NOT_A_PERSON.test(name)
    || !words.some((w) => NAME_WORD.test(w))
    || !words.every((w) => INITIALS.test(w) || (NAME_WORD.test(w) && !PLACING_OR_TRAVEL.has(w.toLowerCase())))) return null;
  return finder(name).length && isPersonName(name, finder) ? name : null;
}

// Words after which a first name or surname is a person's: "thanks Eldon", "per Smith".
const CUE = String.raw`(?:thanks|thank[ \t]+you|thx|ty|appreciations?[ \t]+to|per|credit:?|courtesy[ \t]+of)[ \t,!:]+(?:to[ \t]+)?`;
// Verbs that make the word before them who saw: "Clinton saw them".
const SAW = String.raw`(?:saw|sees|says|said|reports|reported|spotted)`;
// Words before a name that make it a place even so: "the boat off Clinton reported them".
const PLACED = /(?:^|[^\p{L}])(?:off|at|near|from|past|by|of|to|toward|towards|in|on|passing|around)[ \t]+(?:the[ \t]+)?$/iu;

/**
 * A function that writes those names over in "x" in a text, so that every offset into it
 * still holds. A full name is hidden wherever it is; its first name or surname alone (or a
 * name of one word) only where the words beside it say it is a person, since "off Clinton"
 * is the town whoever else is called Clinton. The patterns are built once, for all the texts.
 */
export function nameMasker(names: readonly string[]): (text: string) => string {
  const full = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  const whole = full.filter((n) => n.includes(' ')).map(escape);
  const parts = [...new Set(full.flatMap((n) => n.split(/\s+/)))].filter((p) => p.length > 1 && !NOT_A_NAME.has(p.toLowerCase()) && !NOT_A_PERSON.test(p));
  const part = `(?:${parts.sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\p{L}])`;
  const wholes = whole.length ? new RegExp(String.raw`(?<![\p{L}])(?:${whole.join('|')})(?![\p{L}])`, 'giu') : null;
  // "thanks Pat, Sam and Eldon": every name in the list the cue starts.
  const listed = new RegExp(String.raw`(?<![\p{L}])${CUE}((?:${part}(?:[ \t]*(?:,|&|and(?![\p{L}]))?[ \t]*)?)+)`, 'giu');
  const each = new RegExp(String.raw`(?<![\p{L}])${part}`, 'giu');
  const seers = new RegExp(String.raw`(?<![\p{L}])${part}(?=[ \t]+${SAW}(?![\p{L}]))`, 'giu');
  return (text) => {
    const hidden: [number, number][] = [];
    if (wholes) for (const m of text.matchAll(wholes)) hidden.push([m.index, m.index + m[0].length]);
    if (parts.length) {
      for (const m of text.matchAll(listed)) {
        const start = m.index + m[0].length - m[1]!.length;
        for (const p of m[1]!.matchAll(each)) hidden.push([start + p.index, start + p.index + p[0].length]);
      }
      for (const m of text.matchAll(seers))
        if (!PLACED.test(text.slice(Math.max(0, m.index - 20), m.index))) hidden.push([m.index, m.index + m[0].length]);
    }
    let out = text;
    for (const [a, b] of hidden) out = out.slice(0, a) + out.slice(a, b).replace(/\p{L}/gu, (letter) => 'x'.repeat(letter.length)) + out.slice(b);
    return out;
  };
}

/** One text with those names hidden (nameMasker). */
export const maskNames = (text: string, names: readonly string[]) => nameMasker(names)(text);
