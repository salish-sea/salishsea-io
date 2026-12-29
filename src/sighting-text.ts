/**
 * How the site reads a sighting's free text: the names it gives, each as a claim that the
 * animal or group was present or absent, with how sure the reporter was (a catalogue code,
 * a pod or a population, decision 121); and the direction of travel. A few rules over the words, with no model, no
 * network and no dictionary, so the build (scripts/read-path/derive/readings.ts) and the
 * browser (identifiers.ts) run the same code and get the same answer every time
 * (decision 105, which replaced the build's regular expressions).
 *
 * readSighting takes a sighting's body as a source stores it; readText takes the part a
 * reader should read, which reportText cuts from it. The codes are found as the old regex
 * found them, plus three things it could not see: a code written without its letter after
 * a slash or comma ("T36/36Bs", "T36A1s, 65A5"), which takes the letter of the code before
 * it or T when the text says Biggs; a hyphen inside a code ("T65-A3"); and an exclusion,
 * "(-D)", "(-T46D)", "minus T137A", "minus T60D&E", whose animals are absent, a short form
 * resolved against the matriline before it. A negation in a sentence makes absent the
 * codes it governs: "no T100E", "not the T090s actually", "I don't recognize this as any
 * T077", and a list after it ("no T060D T060E", "Not seeing T65A2 & A3"). A code's leading
 * zeros are dropped while a digit follows ("T065A" is "T65A"), as the register's fold
 * compares codes. A hedge word marks the codes that follow it up to the next comma:
 * "likely" and "presumably" make them probable, "possibly", "maybe", "not sure" and "?"
 * possible (decision 054's certainty); a "?" directly after a name or a behaviour phrase (one
 * space may stand between) makes only that mention possible, by the one rule in
 * src/mentions.ts and src/behaviour.ts (`ownMarks`) that both readers pass to src/hedge.ts, and
 * a "?" that ends a sentence hedges nothing after it; a spaced hyphen between two names
 * continues a list, so a hedge reaches both. Pods are "J pod", "J Pod", "Jpod", "Js", "J and K pods", and are named "J pod"
 * as the register labels them; populations are "Biggs", "Bigg's", "transients" ("Bigg's")
 * and "SRKW", "southern residents" ("Southern Resident"). A pod or a population is found
 * where it is written, as a code is, so a hedge reaches it. Codes, pods and populations go
 * through one negation rule: a negated code is absent, while a negated pod or population
 * ("not SRKW", "no J pod or K pod") is dropped from the claims and not recorded as absent;
 * a negated question makes any of them possible, its own "?" hedging nothing after it, and a
 * question applies to the mentions inside it only. A negation's list takes pods as written,
 * "Js, Ks or Ls" included. Where the names are found (the codes, pods and populations) is
 * src/mentions.ts, and no other pattern recognises a name: the negation's list rule and a
 * question's comma rule walk those tokens (`orListFrom`, `negatedQuestions` there). The direction is a compass word or
 * abbreviation, "NB", "SW bound", "trending N", ignoring a bearing ("north of Alki",
 * "1/2 mile southeast of"), a place name ("West Point"), a spread ("north to south", "N to
 * S") and "facing"; after "now", "then" or "turned", the direction after the cue wins,
 * and "stalled" or "milling" there means milling. Its behaviour tags and the part of a
 * spread group its position is come from src/behaviour.ts (decision 116). How the animals
 * were known (heard on a hydrophone, seen, or both), the hydrophones the text names and whether
 * it gives a position of its own are read by src/heard.ts (decision 128). The species words it
 * uses ("humpbacks", "KWs", "Baleen whale") are found as pods and populations are, so the same
 * negation and hedges reach them, and go in `taxa` as register entities, not among the claims
 * (decision 121, amended 2026-12-02).
 *
 * Measured against the hand-read gold set (scripts/read-path/fixtures/gold/, decision
 * 102), whose hard strata and the first half of its random strata it was developed
 * against; the second half is held out (scripts/gold/gold.ts). sighting-text.test.ts
 * records the rows it gets wrong today.
 */

import { readBehaviour, readGroupPart, ownMarks, type GroupPart } from './behaviour.ts';
import { namedCodes, groupTokens, markAfter, LIST_DETERMINER, shortFormAt, POD_JOIN, NEGATION, ASKS, negatedQuestions, orListFrom, SENTENCE_END, type Code, type Group, type NameKind } from './mentions.ts';
import { reaches, rank, type Certainty } from './hedge.ts';
import { hydrophonesNamed, givesOwnPosition, readKnownBy, type KnownBy } from './heard.ts';

export type { Certainty };
export type Presence = 'present' | 'absent';
/**
 * What kind of name a claim is (decision 121): a catalogue `code` ("T65A5", "J27s"), a `pod`
 * ("J pod") or a `population` ("Bigg's", "Southern Resident"). A pod's and a population's
 * names are the register's labels for them, the words a bout's tags use.
 */
export type ClaimKind = Exclude<NameKind, 'taxon'>;
/**
 * One name the text gives: whether it says the animal or group was there, and how sure the
 * reporter was. For a pod or a population `code` holds its name, as a bout's tag has it.
 */
export type Claim = {code: string, presence: Presence, certainty: Certainty, kind: ClaimKind};
/** A species or wider taxon the text says was there, by its register entity ("SSA:0000901"), with how sure the reporter was. */
export type TaxonClaim = {taxon: string, certainty: Certainty};

export type Reading = {
    /** The animals and groups the text names (codes, pods and populations); species are in `taxa`. */
    claims: Claim[];
    /**
     * The species and wider taxa the text names by their common words ("humpbacks", "KWs",
     * "baleen whale"), in text order, those it negates left out. Not inferred from a code, a pod
     * or a population: "J pod" alone gives no killer whale here.
     */
    taxa: TaxonClaim[];
    /** A compass direction ("north" … "northwest"), "milling", "unknown", or null. */
    direction: string | null;
    /** What the text says the animals were doing, in the reporters' words (decision 116). */
    behaviour: string[];
    /** The part of a spread group the text puts at the reported position, if it says. */
    groupPart: GroupPart | null;
    /** How the text says the animals were known: heard on a listening device, seen, or both (decision 128). */
    knownBy: KnownBy;
    /** The hydrophones the text names, in text order: an Orcasound one by its slug in data/reference/hydrophones.tsv, another as `other:` and its name. */
    hydrophones: string[];
    /** Whether the text gives where the animals are or which way they are going, apart from the hydrophone that heard them. */
    ownPosition: boolean;
};

/** The catalogue codes alone: these three don't take pods or populations (decision 121). */
const codesOf = (r: Pick<Reading, 'claims'>) => r.claims.filter(c => c.kind === 'code');
export const present = (r: Pick<Reading, 'claims'>) => codesOf(r).filter(c => c.presence === 'present').map(c => c.code);
export const absent = (r: Pick<Reading, 'claims'>) => codesOf(r).filter(c => c.presence === 'absent').map(c => c.code);
export const hedged = (r: Pick<Reading, 'claims'>) => codesOf(r).filter(c => c.presence === 'present' && c.certainty !== 'certain').map(c => c.code);
/** The letters of the pods the text says were there ("J pod" is "J"), as the gold set's `pods` column has them. */
export const podLetters = (r: Pick<Reading, 'claims'>) =>
    r.claims.filter(c => c.kind === 'pod' && c.presence === 'present').map(c => c.code.replace(/ pod$/, ''));
/**
 * The names present as an occurrence's identifiers write them (decision 109): codes, pods
 * and populations in the order the text gives them (decision 121). One the reporter says
 * was only possibly there ends in '?', as a bout's tag does (decision 054), and a probable
 * one is plain. The build writes the same (derive/occurrences.sql).
 */
export const identifierLabels = (r: Pick<Reading, 'claims'>) =>
    r.claims.filter(c => c.presence === 'present').map(c => c.certainty === 'possible' ? `${c.code}?` : c.code);

/** A body as plain text: the "Submitted by" attribution and any HTML removed, whitespace collapsed; its collection tag still in place. */
export function plainBody(body: string): string {
    return body.replace(/<br><br>Submitted by .*$/s, '').replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/**
 * The part of a sighting's body a reader should read: the collection tag at the front
 * ("[Orca Network] "), Maplify's trailing "Submitted by …" attribution and any HTML
 * removed, whitespace collapsed. The gold set's `text` column was cut the same way. From
 * 2020 to early 2022 Orca Network wrote the whole report inside the tag, after a colon
 * ("[Orca Network: T65As northbound]"), and then the report is what follows the colon.
 */
export function reportText(body: string): string {
    let text = plainBody(body);
    const tag = /^\[([^\]:]+)(?::([^\]]*))?\]+/.exec(text);
    // A collection's name has no digits; "[T65A5] heading north" is a note, and is read.
    if (tag && !/\d/.test(tag[1]!)) text = ((tag[2] ?? '') + ' ' + text.slice(tag[0].length)).trim();
    return text;
}

/** A sighting's body, as a source stores it, read. */
export function readSighting(body: string): Reading {
    return readText(reportText(body));
}

const EXCLUDE = /\(\s*-\s*|\bminus\b|(?<=[A-Za-z0-9]s)\s+-(?=[A-Z])/g;
// What may stand between a negation and the first code it governs: a few words of the
// same clause, "the", "any", "think this is", "recognize this as any", and no punctuation.
const NEGATED_GAP = /^(?:\s+(?:the|a|an|any|one|of|this|that|these|those|it|it['’]s|is|was|are|were|be|as|actually|from|in|part|recognize|think|believe|see|seen|seeing|either|even|quite|just))*\s+$/i;
// What may stand between two codes a negation governs, matched at the start of the rest:
// a slash, "&", "and", "or", "nor", only a space ("no T060D T060E"), or a comma. A comma
// continues the list only inside a parenthesis the negation is in ("(no T049A1, T049A2)")
// or before a short form ("no T65A, A4"); elsewhere it starts a correction ("Not T090s,
// T030Bs"), whose codes are present.
const NEGATED_LIST = new RegExp(String.raw`^\s*(?:(?:[,\/&+]|and|or|nor)\s*)*(?:${LIST_DETERMINER}\s+)?`, 'i');
// A code with "'s" is a possessive when a word for the animal's kin, body, range or habits
// follows, perhaps after one adjective ("not T65A's usual range", "not T65A's new calf",
// "isn't T65A's boy"): it says nothing about whether the animal was there. Otherwise it
// is a plural written with an apostrophe ("No T124D's today", "no T65A's spotted").
const POSSESSIVE = /^['’]s\s+(?:[a-z]+\s+)?(?:son|daughter|boy|girl|calf|calves|baby|kid|offspring|mom|mother|sister|brother|siblings?|family|pod|group|matriline|youngest|oldest|eldest|newest|usual|normal|typical|range|territory|area|home|haunt|dorsal|fin|saddle|markings?|behaviou?r)\b/i;

/** The code with its trailing s removed, and the last letter group removed if asked. */
const base = (code: string, dropLastGroup: boolean) => {
    let b = code.replace(/s$/, '');
    if (dropLastGroup) b = b.replace(/[A-Z]\d*$/, '');
    return b;
};

/** The text a reader should read (reportText), read. */
export function readText(text: string): Reading {
    const named = namedCodes(text);
    const groups = groupTokens(text);

    // Exclusions: a cue, then codes or short suffixes up to the next word that is neither.
    const absent = new Set<string>();
    const excludedIdx = new Set<number>();
    for (const cue of text.matchAll(EXCLUDE)) {
        let pos = cue.index! + cue[0].length;
        // The matriline the short forms are relative to: the last code before the cue.
        const before = named.filter(t => t.end <= cue.index!).at(-1);
        let previousAbsent: string | null = null;
        for (;;) {
            const rest = text.slice(pos);
            // A list of absent animals continues over a comma or an ampersand; "and" starts the next present group.
            const gap = /^[\s,&]*/.exec(rest)![0];
            const at = pos + gap.length;
            const tok: Code | undefined = named.find(t => t.start === at);
            if (tok) {
                absent.add(tok.text); excludedIdx.add(named.indexOf(tok)); previousAbsent = tok.text; pos = tok.end; continue;
            }
            const short = /^([A-Z]\d*s?)(?![A-Za-z])/.exec(text.slice(at));
            if (short && (before || previousAbsent)) {
                const suffix = short[1]!;
                let code: string;
                if (previousAbsent) code = base(previousAbsent, true) + suffix;
                else {
                    const b = base(before!.text, false);
                    const lastGroup = /[A-Z]\d*$/.exec(b)?.[0];
                    code = (lastGroup && lastGroup[0] === suffix[0] ? b.slice(0, -lastGroup.length) : b) + suffix;
                }
                absent.add(code); previousAbsent = code; pos = at + suffix.length; continue;
            }
            break;
        }
    }
    // Every name the text gives, codes and groups alike, in the order the text gives them. One
    // negation rule reads them all (below); what it does depends on the kind.
    type Name = Group;
    const all: Name[] = [
        ...named.map((t): Name => ({start: t.start, end: t.end, text: t.text, kind: 'code'})),
        ...groups,
    ].sort((a, b) => a.start - b.start);
    // Names the text says are not there, or not governed into a claim: an excluded or negated code
    // (also written as absent) and a negated pod or population (dropped, not written as absent:
    // absence is recorded for codes only).
    const dropped = new Set<Name>();
    const codeNames = all.filter(n => n.kind === 'code');
    for (const i of excludedIdx) dropped.add(codeNames[i]!);
    // Negations: the first name within a few words of the same clause, then the names listed
    // after it, a short form of a code taking its matriline from the code before it ("Not
    // seeing T65A2 & A3"), as an exclusion's does. A negated question ("Isn't it J pod?") makes
    // its names possible instead.
    // A negated question's spans, for the names inside it; its closing "?" is among the shared marks.
    const questions = negatedQuestions(text);
    // The one set of "?" positions that belong to a mention, shared with readBehaviour.
    const marks = ownMarks(text);
    for (const cue of text.matchAll(NEGATION)) {
        const rest = text.slice(cue.index!);
        const asks = ASKS.test(rest);
        if (questions.some(q => q.start === cue.index!)) continue;
        if (asks) continue;
        const first = all.find(t => t.start >= cue.index! + cue[0].length);
        if (!first || !NEGATED_GAP.test(text.slice(cue.index! + cue[0].length, first.start) || ' ')) continue;
        // "not T65A's usual range" is about the animal's range, not whether it was there
        if (POSSESSIVE.test(text.slice(first.end))) continue;
        // inside a parenthesis that opens before the negation and is still open
        const open = text.lastIndexOf('(', cue.index!);
        const inParens = open > text.lastIndexOf(')', cue.index!) && !new RegExp(SENTENCE_END).test(text.slice(open, cue.index!));
        // a bare "not" followed by a comma is a correction ("Not T090s, T030Bs or T037s");
        // after "no" or a negative verb, a comma list ending in "or" or "nor" is one list
        const bareNot = /^not$/i.test(cue[0]);
        let previous = null as Name | null;
        let pos = first.start;
        for (;;) {
            const at: number = previous === null ? pos : pos + NEGATED_LIST.exec(text.slice(pos))![0].length;
            const gap = text.slice(pos, at);
            const bareComma = gap.includes(',') && !/[\/&+]|\b(?:and|or|nor)\b/i.test(gap);
            const tok: Name | undefined = all.find(t => t.start === at);
            // "no T65A, T65B or T65C": a comma list that ends in "or" or "nor" is one list
            // "nor" can't start a correction, so it makes a list even after a bare "not"
            const orList = bareComma && orListFrom(text, all, at, bareNot);
            if (tok && (!bareComma || inParens || orList)) {
                dropped.add(tok);
                // a pod written in one list ("J, K pods") is negated together
                if (tok.group !== undefined) for (const g of all) if (g.group === tok.group) dropped.add(g);
                if (tok.kind === 'code') absent.add(tok.text);
                previous = tok;
                // step over a plural's apostrophe ("no T46B's, T46C's")
                pos = tok.end + (/^['’]s\b/.test(text.slice(tok.end)) && !POSSESSIVE.test(text.slice(tok.end)) ? 2 : 0);
                continue;
            }
            if (tok) break;
            // a short form with a digit ("& A3"), or a matriline's letter alone after a list
            // separator ("& B"), but not a word such as "I" or a direction ("E of Lime Kiln");
            // only after a code
            const listed = /[,\/&+]|\b(?:and|or|nor)\b/i.test(gap);
            const short: string | null = previous?.kind !== 'code' ? null : shortFormAt(text.slice(at), listed);
            if (short) {
                const code: string = base(previous!.text, true) + short;
                absent.add(code); previous = {start: at, end: at + short.length, text: code, kind: 'code'}; pos = at + short.length; continue;
            }
            break;
        }
    }
    // Every name present: those not dropped.
    const names: Name[] = all.filter(n => !dropped.has(n));
    const kindOf = new Map<string, NameKind>();
    for (const n of names) if (!kindOf.has(n.text)) kindOf.set(n.text, n.kind);
    const present = [...kindOf.keys()];

    // Hedges: the names after a hedge word, up to the next comma, period or closing bracket,
    // carry the word's certainty; a name under two hedges takes the weaker. A "?" directly
    // after a name makes that name possible and reaches no further (decision 121), except
    // that after the last pod of a list ("J and K pods?") or the last of "Js or Ks?" it
    // reaches the whole list; a "?" standing apart hedges the names after it, as a hedge word
    // does. Each mention has its own certainty, and a name takes the strongest of them: one
    // given plainly anywhere is plain (decision 054), whatever a "?" on another mention says.
    // A hedge word reaches every pod of a list through the list's first letter.
    // A plural's apostrophe may stand between a name and its "?": "T46B's?".
    const marked = names.map(() => false);
    names.forEach((n, i) => {
        if (markAfter(text, n.end) === null) return;
        marked[i] = true;
        if (n.group !== undefined) names.forEach((m, j) => { if (m.group === n.group) marked[j] = true; });
        for (let j = i; n.plural && j > 0; j--) {
            const before = names[j - 1]!;
            if (!before.plural || !POD_JOIN.test(text.slice(before.end, names[j]!.start))) break;
            marked[j - 1] = true;
        }
    });
    // A name inside a negated question is possible in that mention only: "Isn't it J pod? J pod
    // confirmed." names J pod plainly.
    const mention = names.map((n, i): Certainty =>
        marked[i] || questions.some(q => n.start >= q.start && n.end <= q.end) ? 'possible' : 'certain');
    for (const {from, to, level} of reaches(text, marks)) {
        names.forEach((t, i) => {
            if ((t.scopeStart ?? t.start) >= from && (t.scopeEnd ?? t.end) <= to && mention[i] !== 'possible') mention[i] = level;
        });
    }
    const certainty = new Map<string, Certainty>();
    names.forEach((n, i) => {
        const have = certainty.get(n.text);
        if (have === undefined || rank[mention[i]!] > rank[have]) certainty.set(n.text, mention[i]!);
    });
    const taxa: TaxonClaim[] = present.filter(name => kindOf.get(name) === 'taxon')
        .map(taxon => ({taxon, certainty: certainty.get(taxon) ?? 'certain'}));
    const claims: Claim[] = [
        ...present.filter(name => kindOf.get(name) !== 'taxon')
            .map(code => ({code, presence: 'present' as const, certainty: certainty.get(code) ?? 'certain', kind: kindOf.get(code) as ClaimKind})),
        ...[...absent].map(code => ({code, presence: 'absent' as const, certainty: 'certain' as const, kind: 'code' as const})),
    ];

    const direction = readDirection(text);
    return {
        claims, taxa, direction, behaviour: readBehaviour(text, marks), groupPart: readGroupPart(text),
        knownBy: readKnownBy(text, direction), hydrophones: hydrophonesNamed(text), ownPosition: givesOwnPosition(text, direction),
    };
}

const FULL: Record<string, string> = {
    north: 'north', south: 'south', east: 'east', west: 'west',
    northeast: 'northeast', northwest: 'northwest', southeast: 'southeast', southwest: 'southwest',
    n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest',
};
// A compass word, or a compass abbreviation that the words around it make a direction.
const COMPASS = /\b((?:north[- ]?(?:east|west)|south[- ]?(?:east|west)|north|south|east|west)(?:\s?-?bound)?|(?:NB|SB|EB|WB)|(?<=\b(?:heading|headed|trending|trend|going|moving|traveling|travelling|drifting|continuing|direction)\s+)(?:NE|NW|SE|SW|N|S|E|W)|(?:NE|NW|SE|SW|N|S|E|W)(?=\s*-?\s*(?:bound|direction|toward)))\b/gi;
const MILLING = /\b(milling|stalled|directional changes|multi ?-?directional|shuffling|foraging)\b/i;
const TRAVEL_WORD = /^(?:heading|headed|traveling|travelling|moving|going|swimming|trending|continuing|tracking|turning|now|then|turned|direction)$/i;
const UNKNOWN = /direction (?:unknown|unconfirmed|not given)|no direction/i;
const CHANGE = /\b(now|then|turned|flipped|changed direction|committed to)\b/gi;
// A heading the text says continues: "still SB", "still heading south", "still going north".
const STILL = /\bstill\s+(?:(?:heading|headed|traveling|travelling|moving|going|trending|tracking)\s+)?$/i;

// "south and east bound": one direction from two words.
const COMPOUND = /\b(north|south)\s+and\s+(east|west)\s*-?\s*bound\b/gi;

function mentions(text: string): {at: number, dir: string}[] {
    const out: {at: number, dir: string}[] = [];
    const compounds = [...text.matchAll(COMPOUND)].map(m => ({at: m.index!, end: m.index! + m[0].length, dir: `${m[1]!.toLowerCase()}${m[2]!.toLowerCase()}`}));
    out.push(...compounds);
    for (const m of text.matchAll(COMPASS)) {
        if (compounds.some(c => m.index! >= c.at && m.index! < c.end)) continue;
        const word = m[1]!;
        const before = text.slice(0, m.index!);
        const after = text.slice(m.index! + word.length);
        const key = word.toLowerCase().replace(/bound$/, '').replace(/[- ]/g, '').replace(/^(n|s|e|w)b$/, '$1');
        const dir = FULL[key];
        if (!dir) continue;
        if (/\bfacing\s*$/i.test(before)) continue;                              // facing west
        // where the observer looks is not where the animals head: "looking due east from PNP".
        // "Pointed" and "aimed" are the animals' heading in Orca Network's reports ("pointed south").
        // A "-bound" word or NB, SB, EB, WB is always the animals': "watching northbound orcas".
        if (!/bound$|^[NSEW]B$/i.test(word) && /\b(?:looking|look|looked|looks|gazing|scanning|viewing|watching)\s+(?:due\s+|to\s+the\s+|towards?\s+(?:the\s+)?)?$/i.test(before)) continue;
        if (/^\s+of\b/i.test(after)) continue;                                   // north of Alki, W of mid
        if (/^\s+(side|end|shore)\b/i.test(after)) continue;                     // west side of channel
        if (/^\s+to\s+(north|south|east|west|N|S|E|W)\b/.test(after)) continue;  // north to south
        if (/^\s*-\s*(north|south|east|west)\b/i.test(after)) continue;          // north-south spread
        if (/\bto\s*$/i.test(before) && /\b(north|south|east|west|N|S|E|W)\s+to\s*$/.test(before)) continue;
        // Ocean Wise's form field "Traveling: North-West" is a heading, whatever word follows it ("From: Land")
        const formField = /\btravell?ing:\s*$/i.test(before);
        if (!formField && /^\s+[A-Z][a-z]/.test(after) && /^(north|south|east|west)$/i.test(word)) continue; // West Point, North Beach
        // "[northwest Hat Island]": a part of a place, unless a word of travel comes before ("heading northwest Several miles")
        if (!formField && /^\s+[A-Z][a-z]/.test(after) && /^(?:north|south)[- ]?(?:east|west)$/i.test(word)
            && !/\b(?:heading|headed|traveling|travelling|moving|going|swimming|trending|continuing|tracking|turning|turned|pointed|aimed)\s+(?:due\s+)?$/i.test(before)) continue;
        // Steve East, Katie West, Off East Sooke Park: a name, unless the word before says it travels (Heading South)
        const capitalBefore = /\b([A-Z][a-z]+)\s+$/.exec(before);
        if (/^(North|South|East|West)$/.test(word) && capitalBefore && !TRAVEL_WORD.test(capitalBefore[1]!)) continue;
        if (/\d\s*(?:mile|miles|mi|km|nm|yards?)\s*$/i.test(before)) continue;   // 1/2 mile southeast of
        out.push({at: m.index!, dir});
    }
    return out;
}

export function readDirection(text: string): string | null {
    if (UNKNOWN.test(text)) return 'unknown';
    const all = mentions(text).sort((a, b) => a.at - b.at);
    let cueEnd = -1;
    for (const c of text.matchAll(CHANGE)) cueEnd = c.index! + c[0].length;
    // "still SB but have moved west": a heading the text says goes on is the heading, and a
    // direction after it is where the group moved, unless a change cue comes after it. The
    // last such heading is the latest ("09:00 still SB. 10:00 still heading north.").
    const still = all.filter(m => STILL.test(text.slice(0, m.at))).at(-1);
    if (still && cueEnd < still.at) return still.dir;
    if (cueEnd >= 0) {
        const afterCue = all.find(m => m.at >= cueEnd);
        if (afterCue) return afterCue.dir;
        if (MILLING.test(text.slice(cueEnd))) return 'milling';
    }
    if (all.length) return all.at(-1)!.dir;
    return MILLING.test(text) ? 'milling' : null;
}
