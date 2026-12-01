/**
 * How a sighting's text says the animals were known: heard on a hydrophone or another
 * listening device, seen, or both; which hydrophones it names; and whether it gives a
 * position or a direction of its own (decision 128). Read by src/sighting-text.ts, so the
 * build and the browser read it alike (decision 105), and scored against the gold set's
 * `known_by`, `hydrophones` and `own_position` labels (decision 102,
 * src/sighting-text.test.ts).
 *
 * Words only: no model, no network. The collection tag at the front of the report
 * ("[Orcasound]", "[WSSJI]") is evidence, and reaches the rule as `tag` though `reportText`
 * cuts it from the text. The hydrophones' names are data, data/reference/hydrophone-names.json.
 *
 * The rule leans toward "this report gives a position of its own" wherever it is unsure,
 * because a report wrongly taken to have none loses its place on the track's line
 * (`relayedHydrophone`), while one wrongly taken to have one only stays where it was.
 */

import hydrophoneNames from '../data/reference/hydrophone-names.json' with { type: 'json' };

/** How the text says the animals were known (the gold set's `known_by`, without `unclear`, a reader's verdict the rule does not give). */
export type KnownBy = 'heard' | 'seen-and-heard' | 'not-heard';

// Words that say a sound: nouns for what is heard, which a listening device is taken to have
// heard even when none is named ("Faint K calls on Sunset Bay"), and the verbs of hearing,
// which a person on the shore does too and so need a device or a source tag beside them.
const SOUND_NOUN = /\b(calls?|calling|vocali[sz]\w*|vocals?|clicks?|whistles?|squeals?|squeaks?|echolocation|signals?|detections?|detected|detects?)\b/i;
const HEARING_VERB = /\b(audible|heard|hear|hears|hearing|listening|listened|listeners?)\b/i;
// A listening device or station named as such.
const DEVICE = /\b(hydrophones?|hydro|orcahello|listening (?:station|array)|test node|node|simres|automated detections?)\b|\bby AI\b/i;
/** The collection tags of reports that relay a listening device or an acoustic project. */
const LISTENING_TAGS = new Set(['orcasound', 'wssji', 'obi', 'mbari', 'malahat', 'whalesound.ca', 'raincoast', 'ooi']);
const THERMAL = /\bthermal\b/i;
// Words that say the animals were seen by someone, not only heard.
const SEEN = /\b(visible|visual|seen|see|saw|spotted|sighted|sighting|viewing|viewed|watching|webcam|cam|camera|surfac\w*|breach\w*|dorsal|fins?|logging|lunge\w*|photo\w*|flukes?|spy ?hop\w*|observed|looked|blows?|trailers?|leaders?|milling|foraging|spread)\b/i;
// "Too dark to see anything, but can hear them" says they were not seen.
const NOT_SEEN = /\b(too dark to see|unable to see|can'?t see|cannot see|couldn'?t see|not seen|unseen|no sighting)\b/gi;
// A webcam or a livestream named as the place sound was heard is the listening equipment.
const WEBCAM_HYDRO = /webcam\/hydrophone|webcam livestream|hydrophone\/livestream|(?:audible|heard|last heard) on [A-Za-z' ]{3,30} (?:web ?cam|cam)/gi;
// What a hedge makes of a direction: context the reporter knows from elsewhere, not a sighting.
const HEDGED = /\b(likely|probably|presumably|possibly|maybe|inferred|appears?|appeared|seems?|based on|due to|earlier|previous\w*|last)\b/i;
// A place or a direction of its own, in words the compass reader (readDirection) does not take.
const OWN_PLACE = new RegExp([
    String.raw`\b(?:north|south|east|west|[NSEW]{1,2})\s+of\b`,
    String.raw`\b(?:toward|towards|past|passing|near|nearing|off|offshore|inshore|approaching|entering|leaving|crossing|in front of|in line with|mid[- ]?channel|middle of|about here|right here|here|trailers?|leaders?)\b`,
    String.raw`\b(?:head(?:ing|ed)|trend\w*|moving|travell?ing|going|continu\w*|swimming)\b`,
    String.raw`\b[NSEW]{1,2}B\b|\b(?:north|south|east|west|[nsew]{1,2})[a-z]*[- ]?bound\b`,
].join('|'), 'i');
// What says nothing of where the animals are, and is cut before the test above.
const NO_POSITION = /direction of travel (?:is |and ecotype )?(?:unknown|unconfirmed)|direction (?:unknown|unconfirmed|not given)|location (?:and numbers )?approximate|numbers approximate|location unknown/gi;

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
 * text that talks of hearing or of a hydrophone.
 */
export function hydrophonesNamed(text: string): string[] {
    if (!(DEVICE.test(text) || SOUND_NOUN.test(text) || HEARING_VERB.test(text))) return [];
    const found: {slug: string, at: number}[] = [];
    for (const {slug, re} of FORMS) {
        const at = re.exec(text)?.index;
        if (at !== undefined) found.push({slug, at: at});
    }
    // a place named only by a longer form ("Lime Kiln Point") counts once, at the first of its forms
    found.sort((a, b) => a.at - b.at);
    return [...new Set(found.map(f => f.slug))];
}

/**
 * Whether the text gives where the animals are, or which way they are going, apart from the hydrophone
 * that heard them. `direction` is the compass reader's (readDirection in src/sighting-text.ts): a hedged
 * direction counts, and "unknown" and "milling" are no direction.
 */
export function givesOwnPosition(text: string, direction: string | null): boolean {
    if (direction !== null && direction !== 'unknown' && direction !== 'milling') return true;
    return OWN_PLACE.test(text.replace(NO_POSITION, ' '));
}

/** The position in the text of the first word that says the animals' place or heading (for which comes first). */
function firstPositionAt(text: string): number {
    const m = OWN_PLACE.exec(text.replace(NO_POSITION, s => ' '.repeat(s.length)));
    return m ? m.index : Infinity;
}

/**
 * How the text says the animals were known. `tag` is the report's collection tag ("Orcasound"), which
 * `reportText` cuts from the text, or null.
 *
 * Not heard: nothing that says a listening device, a sound a device is taken to have heard, or a
 * source that listens; a person hearing with their ears ("heard them from the beach") is not heard.
 * Seen and heard: heard, and a word that says someone saw the animals, or a direction or a place
 * stated before the sound as the report's subject ("K pod northbound and audible on Sunset Bay"),
 * unless it is hedged, which makes it context the reporter has from elsewhere ("calls, likely
 * northbound"). Otherwise heard.
 */
export function readKnownBy(text: string, tag: string | null, direction: string | null): KnownBy {
    const fromListening = tag !== null && LISTENING_TAGS.has(tag.trim().toLowerCase());
    const t = text.replace(NOT_SEEN, ' ').replace(WEBCAM_HYDRO, ' hydrophone ');
    // thermal imaging "detects" with a camera, not by listening
    if (THERMAL.test(t)) return 'not-heard';
    const device = DEVICE.test(t) || SOUND_NOUN.test(t) || (fromListening && HEARING_VERB.test(t))
        || (HEARING_VERB.test(t) && hydrophonesNamed(t).length > 0);
    if (!device) return 'not-heard';
    if (SEEN.test(t)) return 'seen-and-heard';
    if (givesOwnPosition(t, direction) && !HEDGED.test(t)) {
        const sound = Math.min(...[SOUND_NOUN, HEARING_VERB, DEVICE].map(re => re.exec(t)?.index ?? Infinity));
        if (firstPositionAt(t) < sound || (direction !== null && direction !== 'unknown' && direction !== 'milling')) return 'seen-and-heard';
    }
    return 'heard';
}

/** Whether a hydrophone as `hydrophonesNamed` writes it is one of Orcasound's, a row of data/reference/hydrophones.tsv. */
export const isOrcasoundHydrophone = (slug: string): boolean => !slug.startsWith('other:');

/**
 * The Orcasound hydrophone a report only relays, or null (decision 128): the report's reading says the animals
 * were heard, not seen, on a hydrophone of Orcasound's, and gives no position or direction of its own. A report
 * like that repeats what the hydrophone's own bouts and stretches already show, and its point is where a person
 * guessed the animals were, so the track's line leaves it out. The first such hydrophone the text names, where it
 * names several.
 */
export function relayedHydrophone(reading: {knownBy: KnownBy, hydrophones: readonly string[], ownPosition: boolean}): string | null {
    if (reading.knownBy !== 'heard' || reading.ownPosition) return null;
    return reading.hydrophones.find(isOrcasoundHydrophone) ?? null;
}
