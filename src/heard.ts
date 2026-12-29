/**
 * How a sighting's text says the animals were known: heard on a hydrophone or another
 * listening device, seen, or both; which hydrophones it names; and whether it gives a
 * position or a direction of its own (decision 128). Read by src/sighting-text.ts, so the
 * build and the browser read it alike (decision 105), and scored against the gold set's
 * `known_by`, `hydrophones` and `own_position` labels (decision 102,
 * src/sighting-text.test.ts).
 *
 * Words only: no model, no network. The collection tag at the front of the report is not
 * read here (`reportText` cuts it). The hydrophones' names are data,
 * data/reference/hydrophone-names.json.
 *
 * Whether a report only repeats what a hydrophone heard is a different kind of test from the
 * three readings above, and a stricter one (`relayedHydrophone`): the text must be fully
 * understood, made of the hydrophone, the animals, times and a short closed list of words
 * (data/reference/relayed-words.json), and any word left over means it is not.
 */

import hydrophoneNames from '../data/reference/hydrophone-names.json' with { type: 'json' };
import relayedWords from '../data/reference/relayed-words.json' with { type: 'json' };
import { groupTokens, namedCodes } from './mentions.ts';

/** How the text says the animals were known (the gold set's `known_by`, without `unclear`, a reader's verdict the rule does not give). */
export type KnownBy = 'heard' | 'seen-and-heard' | 'not-heard';

// Words that say a sound: nouns for what is heard, which a listening device is taken to have
// heard even when none is named ("Faint K calls on Sunset Bay"), and the verbs of hearing,
// which a person on the shore does too and so need a device beside them.
const SOUND_NOUN = /\b(calls?|vocali[sz]\w*|vocals?|clicks?|whistles?|squeals?|squeaks?|echolocation|signals?|detections?|detected)\b/i;
const HEARING_VERB = /\b(audible|heard|hear|hearing|listened|listeners?)\b/i;
// A listening device named as such. A report is a relayed one only if the text says so in one of
// these words: a sound word and a hydrophone's place name are not enough ("Detected 4 orcas at
// Point Robinson", "Got several calls about orcas in Sunset Bay").
const DEVICE_WORD = /\b(hydrophones?|hydro|node|orcahello)\b|\bby AI\b/i;
const THERMAL = /\bthermal\b/i;
// Words that say the animals were seen by someone, not only heard: the labels' own definition (a sighting by
// another person, visible, surface active) and the real texts of our own sightings ("dorsal visible on the webcam").
const SEEN = /\b(visible|visual|seen|see|saw|spotted|sighted|sighting|viewing|viewed|watching|webcam|cam|camera|surfac\w*|breach\w*|dorsal|photo\w*|flukes?|observed|blows?|trailers?|leaders?|milling|foraging|spread)\b/i;
// "Too dark to see anything, but can hear them" says they were not seen.
const NOT_SEEN = /\b(too dark to see|unable to see|can'?t see|cannot see|couldn'?t see|not seen|unseen|no sighting)\b/gi;
// A webcam or a livestream named as the place sound was heard is the listening equipment.
const WEBCAM_HYDRO = /webcam\/hydrophone|webcam livestream|hydrophone\/livestream|(?:audible|heard|last heard) on [A-Za-z' ]{3,30} (?:web ?cam|cam)/gi;
// What a hedge makes of a direction: context the reporter knows from elsewhere, not a sighting.
const HEDGED = /\b(likely|presumably|possibly|maybe|inferred|appears?|seems?|based on|due to|earlier|previous\w*)\b/i;

// What a negation takes away: from "no", "not" or "without" to the end of its clause, so that
// "no calls on Bush Point hydrophone" and "not on Orcasound Lab hydrophone" name no hydrophone
// and are no evidence of a device.
// It ends at "but" and its like, so that "no calls on Bush Point hydrophone but calls on Andrews Bay hydrophone" keeps the second clause.
const CLAUSE = String.raw`(?:(?!\b(?:but|however|although|though|yet)\b)[^,.;()])*`;
const NEGATED = new RegExp(String.raw`\b(?:no|not|never|without|nor)\b${CLAUSE}|\b\w+n['’]t\b${CLAUSE}`, 'gi');
const positive = (text: string): string => text.replace(NEGATED, ' ');

type Form = {slug: string, re: RegExp};
const FORMS: Form[] = hydrophoneNames.hydrophones.flatMap(h => [
    ...h.forms.map(f => ({slug: h.slug, re: new RegExp(String.raw`(?<![\w])${f.trim().split(/\s+/).map(escape).join(String.raw`\s+`)}(?![\w])`, 'i')})),
    ...('exact' in h ? (h.exact as string[]) : []).map(f => ({slug: h.slug, re: new RegExp(String.raw`(?<![\w])${escape(f)}(?![\w])`)})),
]);

function escape(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The hydrophones the text names, in text order, each as the slug in data/reference/hydrophones.tsv
 * when it is one of Orcasound's, otherwise as `other:` and its name. A place's name counts only in a
 * text that talks of hearing or of a hydrophone, and not in a clause a negation governs.
 */
export function hydrophonesNamed(text: string): string[] {
    const t = positive(text);
    if (!(DEVICE_WORD.test(t) || SOUND_NOUN.test(t) || HEARING_VERB.test(t))) return [];
    const found: {slug: string, at: number}[] = [];
    for (const {slug, re} of FORMS) {
        const at = re.exec(t)?.index;
        if (at !== undefined) found.push({slug, at});
    }
    found.sort((a, b) => a.at - b.at);
    return [...new Set(found.map(f => f.slug))];
}

// A word that places the animals, whatever follows it, once the hydrophone the report names is taken out.
const PLACING = /\b(?:at|off|near|nearby|by|between|mid|abeam|past|passing|toward|towards|around|along|beyond|inside|outside|in front of|in line with|here)\b(?!\s*(?:least|first|once|times?|\d{1,2}[:.]\d\d))/i;
// A distance, a coordinate, or a word that says the point was put there on purpose.
const DISTANCE = /\b(?:\d+(?:\.\d+)?|a|half|one|two|three|four|five)\s*(?:km|kms|kilometers?|kilometres?|miles?|mi|nm|nautical miles?|meters?|metres?|yards?)\b/i;
const COORDINATE = /°|\b\d{2,3}\.\d{2,}\b/;
const PLACED_ON_PURPOSE = /\b(?:estimat\w*|interpolat\w*|half-?way|midpoint)\b/i;
// Directions the compass reader does not take, and words for where in a group or in the water.
const COMPASS_OF = /\b(?:north|south|east|west|[NSEW]{1,2})\s+of\b/i;
const MOVING = /\b(?:head(?:ing|ed)|trend\w*|moving|travell?ing|going|continu\w*|swimming|approaching|entering|leaving|crossing)\b/i;
const GROUP_PART = /\b(?:trailers?|leaders?|inshore|offshore|mid[- ]?channel|about here)\b/i;
const BOUND = /\b[NSEW]{1,2}B\b|\b(?:north|south|east|west|[nsew]{1,2})[a-z]*[- ]?bound\b/i;
// A capitalised word in the middle of a sentence that is not a name the text is about: a place's.
const NOT_A_PLACE = new Set(['Biggs', 'Bigg', "Bigg's", 'Orca', 'Orcas', 'Humpback', 'Humpbacks', 'Southern', 'Resident', 'Residents', 'Orcasound', 'OrcaHello', 'Js', 'Ks', 'Ls', 'Transients', 'Minke', 'Gray', 'Killer', 'Whale', 'Whales', 'Pod', 'Pods', 'Clip', 'Bout', 'AI', 'Human']);

/**
 * The text with the report's own hydrophones taken out ("on Sunset Bay hydrophone", "calls on Sunset Bay"),
 * and with the reporter's names in its closing parentheses, so that what is left can speak of a place.
 */
function withoutOwnHydrophones(text: string): string {
    let t = withoutCredits(text).replace(/\bby AI\b/gi, ' ');
    for (const {re} of FORMS) {
        const source = re.source, flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
        // a hydrophone's name followed by the word hydrophone, or the object of "on"
        t = t.replace(new RegExp(String.raw`(?:\b(?:on|in)\s+(?:the\s+)?)?${source}(?:\s+(?:test\s+)?(?:hydrophones?|hydro|node)\b)?`, flags),
            m => /^(?:on|in)\s/i.test(m) || /(?:hydrophones?|hydro|node)$/i.test(m) ? ' ' : m);
    }
    return t.replace(/\b(?:hydrophones?|hydro|node|orcasound|orcahello|livestream)\b/gi, ' ');
}

/**
 * Whether the text gives where the animals are, or which way they are going, apart from the hydrophone that
 * heard them. It leans hard toward yes: a report wrongly taken to give none loses its place on the track's line.
 * `direction` is the compass reader's (readDirection in src/sighting-text.ts): a hedged direction counts, and
 * "unknown" and "milling" are no direction. Besides it, a placing word (at, off, near, between, mid …) followed
 * by anything that is not the hydrophone just named, a distance, coordinates, a word that says the point was
 * put there on purpose (estimated, interpolated, half-way), a heading, a part of a group, or a capitalised word
 * in the middle of a sentence that is not an animal's name. The words are a list, from the gold set and
 * from real reports a review found; a phrase it lacks takes a placed report off its line (decision 128).
 */
export function givesOwnPosition(text: string, direction: string | null): boolean {
    if (direction !== null && direction !== 'unknown' && direction !== 'milling') return true;
    const t = withoutOwnHydrophones(text);
    if (PLACING.test(t) || DISTANCE.test(t) || COORDINATE.test(t) || PLACED_ON_PURPOSE.test(t)) return true;
    if (COMPASS_OF.test(t) || MOVING.test(t) || GROUP_PART.test(t) || BOUND.test(t)) return true;
    for (const m of t.matchAll(/(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}\b/g)) if (!NOT_A_PLACE.has(m[0])) return true;
    return false;
}

/** The position in the text of the first word that says the animals' place or heading (for which comes first). */
function firstPositionAt(text: string): number {
    const at = [PLACING, COMPASS_OF, MOVING, GROUP_PART, BOUND].map(re => re.exec(text)?.index ?? Infinity);
    return Math.min(...at);
}

/**
 * How the text says the animals were known.
 *
 * Not heard: nothing that says a listening device, or a sound a device is taken to have heard; a person
 * hearing with their ears ("heard them from the beach") is not heard. A device a negation governs ("no calls
 * on Bush Point hydrophone") is none. Seen and heard: heard, and a word that says someone saw the animals, or a
 * direction or a place stated before the sound as the report's subject ("K pod northbound and audible on Sunset
 * Bay"), unless it is hedged, which makes it context the reporter has from elsewhere ("calls, likely
 * northbound"). Otherwise heard.
 */
export function readKnownBy(text: string, direction: string | null): KnownBy {
    const t = positive(text).replace(NOT_SEEN, ' ').replace(WEBCAM_HYDRO, ' hydrophone ');
    // thermal imaging "detects" with a camera, not by listening
    if (THERMAL.test(t)) return 'not-heard';
    const device = DEVICE_WORD.test(t) || SOUND_NOUN.test(t) || (HEARING_VERB.test(t) && hydrophonesNamed(text).length > 0);
    if (!device) return 'not-heard';
    if (SEEN.test(t)) return 'seen-and-heard';
    if (givesOwnPosition(t, direction) && !HEDGED.test(t)) {
        const sound = Math.min(...[SOUND_NOUN, HEARING_VERB, DEVICE_WORD].map(re => re.exec(t)?.index ?? Infinity));
        if (firstPositionAt(t) < sound || (direction !== null && direction !== 'unknown' && direction !== 'milling')) return 'seen-and-heard';
    }
    return 'heard';
}

/** Whether a hydrophone as `hydrophonesNamed` writes it is one of Orcasound's, a row of data/reference/hydrophones.tsv. */
export const isOrcasoundHydrophone = (slug: string): boolean => !slug.startsWith('other:');

const POSITIONS = new Map(hydrophoneNames.hydrophones.flatMap(h => 'lat' in h ? [[h.slug, {lat: h.lat as number, lon: h.lon as number}] as const] : []));
/** Where an Orcasound hydrophone is, from data/reference/hydrophone-names.json, or undefined. */
export const hydrophonePosition = (slug: string) => POSITIONS.get(slug);

/** The most a relayed report's point may be from the hydrophone it relays: twice its hearing range (decision 128). */
export const RELAY_REACH_M = 12_000;

function metresBetween(a: {lat: number, lon: number}, b: {lat: number, lon: number}): number {
    const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

// What a relayed report is made of besides the hydrophone and the animals (data/reference/relayed-words.json).
const WORDS = new Set(relayedWords.words.map(w => w.toLowerCase()));
const COLLECTION_TAGS = new Set<string>(relayedWords.collectionTags);

const FORM_SOURCES = hydrophoneNames.hydrophones.flatMap(h => [...h.forms, ...(('exact' in h ? h.exact : []) as string[])])
    .toSorted((a, b) => b.length - a.length)
    .map(f => f.trim().split(/\s+/).map(escape).join(String.raw`\s+`));
const ANY_FORM = `(?:${FORM_SOURCES.join('|')})`;
const DEVICE_AFTER = String.raw`(?:\s+(?:test\s+)?(?:hydrophones?|hydro|node)\b)?`;
// "Andrews Bay and Lime Kiln hydrophone", "Orcasound Lab hydrophone": hydrophone names, a list of them, and the word for the device.
const OWN_HYDROPHONES = new RegExp(String.raw`(?<![\w])${ANY_FORM}(?:\s*(?:,|&|\band\b)\s*${ANY_FORM})*${DEVICE_AFTER}(?:\s*(?:,|&|\band\b)\s*${ANY_FORM}${DEVICE_AFTER})*`, 'gi');
const FORM_RE = new RegExp(String.raw`(?<![\w])${ANY_FORM}(?![\w])`, 'i');
const URL_ORCASOUND = /https?:\/\/live\.orcasound\.net\/\S*/gi;
const TIMES = /\b\d{1,2}:\d{2}(?:\s*(?:-|–|to|until)\s*\d{1,2}:\d{2})?\b|\b\d{4}\s*-\s*\d{4}\b/gi;
const CALL_TYPE = /\bS\d{1,2}s?\b/g;
// a whole number that is not part of a decimal, a time or a coordinate
const COUNT = /(?<![\d.:°-])\d+(?![\d.:°])/g;
// A reporter's credit: a name, or names, in the closing parentheses.
const NAME_WORD = String.raw`(?:[A-Z][\w'’.-]*|de|la|van|von|der)`;
const CREDIT = new RegExp(String.raw`^(?:ID\s+)?${NAME_WORD}(?:\s+${NAME_WORD}){0,4}$`);
const isCredit = (inside: string): boolean => !/\d/.test(inside) && !FORM_RE.test(inside) &&
    inside.split(/\s*(?:,|&|;|\band\b)\s*/).every(part => CREDIT.test(part.trim()));

/** The text without the reporter's credits in its closing parentheses; a parenthesis that is not one stays. */
function withoutCredits(text: string): string {
    let t = text;
    for (;;) {
        const m = /\s*\(([^()]*)\)\s*$/.exec(t);
        if (!m || !isCredit(m[1]!)) return t;
        t = t.slice(0, m.index);
    }
}

/**
 * The words of a text that a relayed report is not made of: what is left when the hydrophones it names (with their
 * device word), the animals the reader finds, times, counts and call types, reporters' credits in the closing
 * parentheses and Orcasound's own links are taken out, and the words of the closed list. Empty for a text that is
 * fully understood. A negation, a place, a direction, a word for seeing: anything the list does not know is left.
 */
export function unexplainedWords(text: string): string[] {
    let t = withoutCredits(text.replace(URL_ORCASOUND, ' '));
    // only where the match has its word for the device
    t = t.replace(OWN_HYDROPHONES, m => /\b(?:hydrophones?|hydro|node)\b/i.test(m) ? ' ' : m);
    const spans = [...namedCodes(t), ...groupTokens(t)].sort((a, b) => b.start - a.start);
    for (const sp of spans) t = t.slice(0, sp.start) + ' ' + t.slice(sp.end);
    t = t.replace(TIMES, ' ').replace(CALL_TYPE, ' ').replace(COUNT, ' ');
    return (t.match(/[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g) ?? []).filter(w => !WORDS.has(w.toLowerCase()));
}

/**
 * The Orcasound hydrophone a report only relays, or null (decision 128). Only a text that is fully understood
 * (`unexplainedWords` is empty), has a word for a device (hydrophone, hydro, node) and names a hydrophone of
 * Orcasound's; where the point is given (`at`), within `RELAY_REACH_M` of it:
 * of the Orcasound hydrophones the text names, the nearest to the point, or the first when there is no point.
 */
export function relayedHydrophone(text: string, opts: {at?: {lat: number, lon: number} | null} = {}): string | null {
    if (!DEVICE_WORD.test(text) || unexplainedWords(text).length > 0) return null;
    const named = hydrophonesNamed(text).filter(isOrcasoundHydrophone);
    if (!opts.at) return named[0] ?? null;
    const near = named.flatMap(slug => {
        const where = hydrophonePosition(slug);
        const d = where ? metresBetween(opts.at!, where) : Infinity;
        return d <= RELAY_REACH_M ? [{slug, d}] : [];
    }).sort((a, b) => a.d - b.d);
    return near[0]?.slug ?? null;
}

/** Whether a body's own bracket prefix, if it has one, is a collection's tag. Given the body as plain text (`plainBody`, HTML removed, the tag still in place) ("[J pod seen] Calls on …" is not). */
export function hasOnlyACollectionTag(body: string): boolean {
    const m = /^\s*\[([^\]:]*)(?::[^\]]*)?\]/.exec(body);
    return !m || COLLECTION_TAGS.has(m[1]!.trim());
}
