/**
 * The reader against the gold set (decision 102): the rows it gets wrong today, by field,
 * so a change to its rules shows here as a change to the list, reviewed in its pull request.
 */

import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGold, loadHeard } from '../scripts/gold/gold.ts';
import hydrophoneNames from '../data/reference/hydrophone-names.json' with { type: 'json' };
import relayedWords from '../data/reference/relayed-words.json' with { type: 'json' };
import { FIELDS, scoreRow, type Field } from '../scripts/gold/score.ts';
import { readBehaviour } from './behaviour.ts';
import { absent, hedged, identifierLabels, podLetters, present, readDirection, readSighting, readText, reportText } from './sighting-text.ts';
import { hydrophonePosition, isOrcasoundHydrophone, relayedHydrophone } from './heard.ts';
import { relaysHydrophone } from './relayed.ts';

/**
 * Row 143 excludes an animal it fails to name ("T46s minus T46s"); row 136 names a calf's mother as context, which costs it
 * codes present and certainty alike.
 */
const WRONG_TODAY: Record<Field, number[]> = {
    direction: [], codes_present: [136], codes_absent: [143], codes_hedged: [], certainty: [136], pods: [],
};

describe('reading sighting text', () => {
    test('which gold rows it gets wrong, by field', () => {
        const wrong: Record<Field, number[]> = {direction: [], codes_present: [], codes_absent: [], codes_hedged: [], certainty: [], pods: []};
        for (const row of loadGold()) {
            const scores = scoreRow(row, readText(reportText(row.comment)));
            for (const f of FIELDS) if (!scores[f]) wrong[f].push(row.row);
        }
        expect(wrong).toEqual(WRONG_TODAY);
    });

    test.each([
        ['Biggs T36/36Bs & T49A1 spread SB, leaders here', ['T36', 'T36Bs', 'T49A1'], [], [], 'south'],
        ['Biggs T46s (-D), T100Bs, and T100E heading southeast', ['T46s', 'T100Bs', 'T100E'], ['T46D'], [], 'southeast'],
        ['Biggs T60s minus T60D&E milling and drifting SW', ['T60s'], ['T60D', 'T60E'], [], 'southwest'],
        ['Biggs T137s and likely T36A1s spread out, northbound', ['T137s', 'T36A1s'], [], ['T36A1s'], 'north'],
        ['Orcas had been northbound, now stalled, surface activity', [], [], [], 'milling'],
        ['blows of SRKWs seen north of Alki', [], [], [], null],
        ['K pod, some spread, some facing west', [], [], [], null],
        ['T65-A3 and T49-A2', ['T65A3', 'T49A2'], [], [], null],
    ] as const)('%j', (text, wantPresent, wantAbsent, wantHedged, direction) => {
        const got = readText(text);
        expect(present(got)).toEqual(wantPresent);
        expect(absent(got)).toEqual(wantAbsent);
        expect(hedged(got)).toEqual(wantHedged);
        expect(got.direction).toBe(direction);
    });

    test('a hedge word gives its certainty', () => {
        const claims = readText('Biggs T137s and likely T36A1s, maybe T65A5, northbound').claims;
        expect(claims).toEqual([
            {code: "Bigg's", presence: 'present', certainty: 'certain', kind: 'population'},
            {code: 'T137s', presence: 'present', certainty: 'certain', kind: 'code'},
            {code: 'T36A1s', presence: 'present', certainty: 'probable', kind: 'code'},
            {code: 'T65A5', presence: 'present', certainty: 'possible', kind: 'code'},
        ]);
        expect(readText('T46s (-D) northbound').claims).toEqual([
            {code: 'T46s', presence: 'present', certainty: 'certain', kind: 'code'},
            {code: 'T46D', presence: 'absent', certainty: 'certain', kind: 'code'},
        ]);
    });

    test('a pod list', () => {
        expect(podLetters(readText('J, K, and L pods spread out northbound'))).toEqual(['J', 'K', 'L']);
        expect(podLetters(readText('Js and Ks southbound, possibly Ls'))).toEqual(['J', 'K', 'L']);
        expect(podLetters(readText('J Pod SB'))).toEqual(['J']);
        expect(podLetters(readText('J POD and K Pod spread out'))).toEqual(['J', 'K']);
        expect(podLetters(readText('J AND K PODS NB'))).toEqual(['J', 'K']);
        expect(readDirection('SRKWs very spread N to S, leaders SW bound')).toBe('southwest');
        expect(readDirection('kpod, very spread out south and east bound')).toBe('southeast');
        expect(readDirection('south and east bound, then turned northbound')).toBe('north');
    });

    // From Peter's marks on the Facebook demo's sends of 2026-11-29 (salish-i1a.3.19), and the
    // Maplify reports that a comparison over the whole mirror showed changing with them.
    test.each([
        // a direction inside a place's name or a bracket that qualifies one is not the heading
        ['Large group of orcas moving south on B side of island [northwest Hat Island]. Spy Hopping', 'south'],
        ['Five gray whales spread between southeast Hat Island and Camano Head', null],
        // a heading that goes on is the heading; a direction after it is where the group moved
        ['945 Viewing from fort Casey lighthouse, still SB but have moved west', 'south'],
        ['still heading north, drifted east toward the shore', 'north'],
        ['still SB, then turned north', 'north'],
        ['now farther west, still SB', 'south'],
        ['09:00 still SB. 10:00 still heading north.', 'north'],
        // where the observer looks is not where the animals head
        ['0954 seeing a few looking due east from PNP lighthouse. Seem to be facing northeast ish', null],
        ['From Stanley park sea wall looking north with whales travelling west', 'west'],
        // "pointed" and "aimed" are the animals' heading in Orca Network's reports
        ['Humpback pointed south in shipping lanes', 'south'],
        ['young humpback, aimed westbound', 'west'],
        ['1 large humpback heading northwest Several miles before this', 'northwest'],
        ['1 large humpback heading due northwest Several miles before this', 'northwest'],
        ['Watching northbound orcas from shore', 'north'],
        // Ocean Wise's form field is a heading whatever follows it
        ['Traveling: West Location: South Pender From: Land (close to water)', 'west'],
        ['Traveling: North-West From: Ferry', 'northwest'],
        ['920 more closer to the Kitsap side, steady NB.', 'north'],
    ] as const)('the heading of %j', (text, direction) => {
        expect(readDirection(text)).toBe(direction);
    });

    test('pods and populations are claims, in the register\'s words, in the order the text gives them (decision 121)', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('J and K pods NB, T65A5 with them')).toEqual(['J pod', 'K pod', 'T65A5']);
        expect(labels("Biggs and southern residents both")).toEqual(["Bigg's", 'Southern Resident']);
        expect(labels('Transients near the ferry, SRKWs further out')).toEqual(["Bigg's", 'Southern Resident']);
        expect(labels("Bigg's southbound")).toEqual(["Bigg's"]);
        expect(readText('J pod').claims).toEqual([{code: 'J pod', presence: 'present', certainty: 'certain', kind: 'pod'}]);
        // the codes alone, for the readers that want catalogue codes
        expect(present(readText('J pod and T65A5'))).toEqual(['T65A5']);
    });

    test('a hedge word reaches a pod or a population as it reaches a code', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('Faint calls, likely J pod, northbound')).toEqual(['J pod']);
        expect(readText('likely J pod').claims[0]!.certainty).toBe('probable');
        expect(labels('possibly J pod, Biggs seen too')).toEqual(['J pod?', "Bigg's"]);
        expect(labels('maybe SRKW')).toEqual(['Southern Resident?']);
    });

    test('a hedge word before a pod list reaches every pod in it', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('possibly J, K and L pods')).toEqual(['J pod?', 'K pod?', 'L pod?']);
        expect(labels('likely J, K and L pods')).toEqual(['J pod', 'K pod', 'L pod']);
    });

    test('a name given plainly anywhere is not made possible by a "?" on another mention', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('J pod confirmed by CWR. More Js?')).toEqual(['J pod']);
        expect(labels('J pod? More Js?')).toEqual(['J pod?']);
    });

    test('a pod or a population right after a negation is dropped, not read as present or absent', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('Not SRKW, these are transients')).toEqual(["Bigg's"]);
        expect(labels('No J pod today, only T65As')).toEqual(['T65As']);
        expect(readText('No J pod today').claims).toEqual([]);
        expect(labels('residents, not transients')).toEqual([]);
        expect(labels('no transients today')).toEqual([]);
        expect(labels('no J and K pods')).toEqual([]);
        // "not sure" is a hedge, "not only" and "not just" affirm, a negated question asks
        expect(labels('not sure J pod')).toEqual(['J pod?']);
        expect(labels('not only J pod')).toEqual(['J pod']);
        expect(labels('not just Biggs')).toEqual(["Bigg's"]);
        expect(labels('Isn\'t it J pod?')).toEqual(['J pod?']);
        // a name mentioned elsewhere without a negation stays
        expect(labels('J pod here. Not J pod later')).toEqual(['J pod']);
    });

    test('pods and populations go through the same negation rule as codes', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('No J pod or K pod')).toEqual([]);
        expect(labels('No J pod, K pod or L pod today')).toEqual([]);
        expect(labels('This is not J pod\'s usual range')).toEqual(['J pod']);
        expect(labels('not sure if Biggs')).toEqual(["Bigg's?"]);
        // the list can mix codes and groups; only the code is written as absent
        const mixed = readText('No T65A or J pod');
        expect(identifierLabels(mixed)).toEqual([]);
        expect(absent(mixed)).toEqual(['T65A']);
        expect(absent(readText('No J pod'))).toEqual([]);
    });

    test('a question applies to the mentions inside it, not to the name everywhere', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels("Isn't it J pod? J pod confirmed.")).toEqual(['J pod']);
        expect(labels("Isn't it T65A? T65A confirmed.")).toEqual(['T65A']);
        expect(labels("Isn't it T65A?")).toEqual(['T65A?']);
    });

    test('pod spellings: a curly apostrophe, a slash list, run-together letters', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('J’s northbound')).toEqual(['J pod']);
        expect(labels('J/K pods')).toEqual(['J pod', 'K pod']);
        expect(labels('JK pods')).toEqual(['J pod', 'K pod']);
        expect(labels('JKL pods')).toEqual(['J pod', 'K pod', 'L pod']);
        expect(labels('JK northbound')).toEqual([]);
    });

    test('a bare "Bigg" is not a population', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('Michael Bigg catalogue')).toEqual([]);
        for (const word of ['Biggs', "Bigg's", 'Bigg’s', 'transient', 'transients']) expect(labels(`${word} southbound`)).toEqual(["Bigg's"]);
    });

    test('a dash that ends a clause ends a hedge, as it does for behaviour (src/hedge.ts)', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('not sure of ID - T65A northbound')).toEqual(['T65A']);
        expect(labels('possibly T65A — T46s here too')).toEqual(['T65A?', 'T46s']);
        // a hyphen inside a code, or a long dash in a range, ends nothing
        expect(labels('possibly T65-A3')).toEqual(['T65A3?']);
        expect(labels("possibly 4–6 Bigg's")).toEqual(["Bigg's?"]);
        expect(labels('possibly T65A–T65A5')).toEqual(['T65A?', 'T65A5?']);
    });

    test('a "?" directly after a name makes that name possible and reaches no further', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('Js? and Ks heading north')).toEqual(['J pod?', 'K pod']);
        expect(labels('T65A? and T65B heading north')).toEqual(['T65A?', 'T65B']);
        expect(labels('J pod? Biggs also')).toEqual(['J pod?', "Bigg's"]);
        // a "?" after the last pod of a list reaches the whole list
        expect(labels('J and K pods?')).toEqual(['J pod?', 'K pod?']);
        expect(labels('Are these Js or Ks?')).toEqual(['J pod?', 'K pod?']);
        expect(labels('Are these Js, Ks & Ls?')).toEqual(['J pod?', 'K pod?', 'L pod?']);
        // a plural's apostrophe may stand between the name and its "?"
        expect(labels("T46B's? and T65A")).toEqual(['T46B?', 'T65A']);
        // a "?" standing apart, not ending a sentence, still hedges the names after it, up to the comma
        expect(labels('Who ? the T65As, I think')).toEqual(['T65As?']);
    });

    test('a "?" that ends a sentence hedges nothing after it', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        // the year of published text had no report that relied on the old reach, and "Who is that ?" asks
        // about the animals it follows, not those named next, so the standalone "?" no longer reaches a name
        expect(labels('Who is that ? T65A, T65B')).toEqual(['T65A', 'T65B']);
        expect(labels('Is this J pod? Foraging off Lime Kiln')).toEqual(['J pod?']);
        expect(readText('Is this J pod? Foraging off Lime Kiln').behaviour).toEqual(['foraging']);
        expect(readText('Who is that? Foraging').behaviour).toEqual(['foraging']);
    });

    test('a "?" that ends a sentence hedges back over its own sentence', () => {
        const read = (text: string) => ({labels: identifierLabels(readText(text)), tags: readText(text).behaviour});
        expect(read('Perhaps it was "de-gloved" by Bigg\'s killer whales?').labels).toEqual(["Bigg's?"]);
        expect(read('any idea which pod this is, J pod?').labels).toEqual(['J pod?']);
        expect(read('T65B northbound. Is this T65A foraging?')).toEqual({labels: ['T65B', 'T65A'], tags: ['foraging?']});
        // a name given plainly elsewhere outranks it
        expect(read('T65A northbound. Was that T65A?').labels).toEqual(['T65A']);
        expect(read('perhaps T65A').labels).toEqual(['T65A?']);
    });

    test('a hyphen list continues over any name the parsers read, and a sentence-ending "?" ends an earlier hedge', () => {
        const read = (text: string) => ({labels: identifierLabels(readText(text)), tags: readText(text).behaviour});
        expect(read('possibly T36A - t36b').labels).toEqual(['T36A?', 'T36B?']);
        expect(read('possibly Jpod - K POD').labels).toEqual(['J pod?', 'K pod?']);
        expect(read('Perhaps T65A? Foraging')).toEqual({labels: ['T65A?'], tags: ['foraging']});
    });

    test('readBehaviour alone and readText agree on a negated question\'s "?"', () => {
        const text = "Isn't it J pod near shore? foraging";
        expect(readBehaviour(text)).toEqual(['foraging']);
        expect(readText(text).behaviour).toEqual(['foraging']);
    });

    test('a negation reads lists and questions of names by the parsers\' own tokens', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('No Js, K POD or L POD')).toEqual([]);
        expect(labels('No Jpod, Kpod or Lpod?')).toEqual(['J pod?', 'K pod?', 'L pod?']);
        const lower = readText('No t65a, t65b or t65c');
        expect(identifierLabels(lower)).toEqual([]);
        expect(absent(lower).sort()).toEqual(['T65A', 'T65B', 'T65C']);
        const anyOf = readText('No T65A, T65B or any of the T65Cs');
        expect(identifierLabels(anyOf)).toEqual([]);
        expect(absent(anyOf).sort()).toEqual(['T65A', 'T65B', 'T65Cs']);
        expect(identifierLabels(readText('No T65A, T65B or any T65Cs'))).toEqual([]);
        // a pod list is one item of a negated list
        expect(labels('No T65A, J and K pods or L pod')).toEqual([]);
        // "&" after a comma continues a negated question
        expect(labels('No T65A, & T65B?')).toEqual(['T65A?', 'T65B?']);
        // a numbered short form ends a negated list, read by the negation loop's own rule
        const short = readText('no T65A, T65B or A4');
        expect(identifierLabels(short)).toEqual([]);
        expect(absent(short).sort()).toEqual(['T65A', 'T65A4', 'T65B']);
        // unchanged: a bare "not" and a comma is a correction, and a comma ends a question's clause
        expect(labels('Not T090s, T030Bs or T037s')).toEqual(['T30Bs', 'T37s']);
    });

    test('a "?" belongs to the one mention before it, a name or a behaviour (one rule for both readers)', () => {
        const read = (text: string) => ({labels: identifierLabels(readText(text)), tags: readText(text).behaviour});
        expect(read('T65A? foraging')).toEqual({labels: ['T65A?'], tags: ['foraging']});
        expect(read('milling? T65A')).toEqual({labels: ['T65A'], tags: ['milling?']});
        expect(read('J pod ? foraging')).toEqual({labels: ['J pod?'], tags: ['foraging']});
    });

    test('a negation lists pods as pods are written, bare plurals included', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('No Js, Ks or Ls today')).toEqual([]);
        expect(labels("No Js, K's or L pod")).toEqual([]);
    });

    test('a negated question makes pods and populations possible, and its "?" ends with it', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('No J pod, K pod or L pod?')).toEqual(['J pod?', 'K pod?', 'L pod?']);
        expect(labels("Isn't it J pod near shore? K pod confirmed.")).toEqual(['J pod?', 'K pod']);
        expect(labels("Isn't it T65A near shore? T65B confirmed.")).toEqual(['T65A?', 'T65B']);
    });

    test('a spaced hyphen between two names continues a list, and a hedge reaches both', () => {
        const labels = (text: string) => identifierLabels(readText(text));
        expect(labels('possibly T36A - T36B')).toEqual(['T36A?', 'T36B?']);
        expect(labels('possibly J pod - K pod')).toEqual(['J pod?', 'K pod?']);
        expect(labels('possibly T36A - T36B northbound')).toEqual(['T36A?', 'T36B?']);
        // not a name before the hyphen, or not one after it: the dash ends the hedge
        expect(labels('not sure of ID - T65A northbound')).toEqual(['T65A']);
        expect(labels('possibly T36A - 3 whales, T36B')).toEqual(['T36A?', 'T36B']);
    });

    test('a body as Maplify stores it: the collection tag and the attribution are not read', () => {
        const got = readSighting('[Orca Network] Biggs T046s (-D) heading NB (Jane Doe)<br><br>Submitted by T10 Trusted Observer Via Webmap');
        expect(got.claims).toEqual([
            {code: "Bigg's", presence: 'present', certainty: 'certain', kind: 'population'},
            {code: 'T46s', presence: 'present', certainty: 'certain', kind: 'code'},
            {code: 'T46D', presence: 'absent', certainty: 'certain', kind: 'code'},
        ]);
        expect(got.direction).toBe('north');
    });

    test('leading zeros go while a digit follows', () => {
        expect(present(readText('T065A5, T001 and J00'))).toEqual(['T65A5', 'T1', 'J0']);
    });

    test('a report Orca Network wrote inside its tag', () => {
        expect(reportText('[Orca Network: Biggs T68s, 68Bs, 68Cs Pt Marrowstone]<br><br>Submitted by a Trusted Observer'))
            .toBe('Biggs T68s, 68Bs, 68Cs Pt Marrowstone');
        expect(reportText('[Orca Network: CRC53 Little Patch still feeding]]')).toBe('CRC53 Little Patch still feeding');
        expect(reportText('[Orca Network] J pod SB')).toBe('J pod SB');
        // a bracket that holds a code is the report's own, not a collection's tag
        expect(present(readSighting('[T65A5] heading north'))).toEqual(['T65A5']);
    });

    test('codes in lower case, when they touch their number', () => {
        expect(present(readText('Biggs t71b1, t71b2 northbound'))).toEqual(['T71B1', 'T71B2']);
        // a bare number is a count, even in a list
        expect(present(readText('crc 21 and 22 eastbound'))).toEqual(['CRC21']);
        expect(present(readText('at 3 pm, all 4 whales'))).toEqual([]);
    });

    test("all three prefixes of the BC humpback catalogue, a nickname after the code left alone", () => {
        expect(present(readText('12:20, BCY0141 Falcon is feeding around Richmond Beach'))).toEqual(['BCY141']);
        expect(present(readText('BCY0458 Raptor and BCX1068 Split Fluke circling'))).toEqual(['BCY458', 'BCX1068']);
        expect(present(readText('BCX1856 Honu, BCZ0338 Geometry'))).toEqual(['BCX1856', 'BCZ338']);
        // only X, Y and Z: other letters after BC are not the catalogue's
        expect(present(readText('BCA0141 and BC0141'))).toEqual([]);
    });

    test('a number without its letter is a code only in a list of codes or right after Biggs', () => {
        expect(present(readText('T46s, T87, T124A2s spread in 1s to 4s southbound'))).toEqual(['T46s', 'T87', 'T124A2s']);
        expect(present(readText('Biggs 36Bs northbound'))).toEqual(['T36Bs']);
    });

    test('words run together are not a code', () => {
        expect(present(readText('Biggs T124A2s and T49A1Southbound'))).toEqual(['T124A2s']);
        expect(present(readText('Biggs T46s and T87directional changes'))).toEqual(['T46s']);
    });

    test('a negation in a sentence makes the codes it governs absent (salish-sepv)', () => {
        // as people correct each other in comments on iNaturalist
        const corrected = readText('@ms104 - not the T090s actually. This was the T030Bs, the T117Bs and T124C');
        expect(present(corrected)).toEqual(['T30Bs', 'T117Bs', 'T124C']);
        expect(absent(corrected)).toEqual(['T90s']);
        const unknown = readText("I don't recognize this as any T077 orca. Possibly T065A5.");
        expect(present(unknown)).toEqual(['T65A5']);
        expect(absent(unknown)).toEqual(['T77']);
        // a list after the negation is governed by it; "but" starts what is present
        const listed = readText('Not T137A or T137B, but T137D');
        expect(absent(listed)).toEqual(['T137A', 'T137B']);
        expect(present(listed)).toEqual(['T137D']);
        expect(absent(readText("Biggs T65As, no T65A5"))).toEqual(['T65A5']);
        // a list with only a space between, and a short form after a code
        expect(absent(readText('T060s (no T060D T060E)'))).toEqual(['T60D', 'T60E']);
        const shortForm = readText('T65A, A4, A6 grouped circling. Not seeing T65A2 & A3');
        expect(absent(shortForm)).toEqual(['T65A2', 'T65A3']);
        // too far from the negation, or past a comma, is not governed by it
        expect(present(readText('No IDs yet, T65As heading north'))).toEqual(['T65As']);
        expect(present(readText('not seen since the encounter with T49As'))).toEqual(['T49As']);
    });

    test('"not sure" is a hedge, and "no doubt" and "not only" affirm', () => {
        expect(readText('not sure but maybe T65A').claims).toEqual([{code: 'T65A', presence: 'present', certainty: 'possible', kind: 'code'}]);
        expect(readText("Not sure if it's T65A").claims).toEqual([{code: 'T65A', presence: 'present', certainty: 'possible', kind: 'code'}]);
        expect(readText('No doubt T19B Galiano').claims).toEqual([{code: 'T19B', presence: 'present', certainty: 'certain', kind: 'code'}]);
        expect(present(readText('Not only T19B but T19C too'))).toEqual(['T19B', 'T19C']);
        expect(present(readText('Not just T65A but T65B'))).toEqual(['T65A', 'T65B']);
        // a question asks; its "?" hedges
        expect(readText("Isn't it T65A?").claims).toEqual([{code: 'T65A', presence: 'present', certainty: 'possible', kind: 'code'}]);
        expect(absent(readText("It isn't T65A. Maybe T65B?"))).toEqual(['T65A']);
        // a later question doesn't cancel an earlier negation
        for (const text of ['No T65A, but is it T65B?', 'No T65A, is it T65B?']) {
            expect(absent(readText(text))).toEqual(['T65A']);
            expect(present(readText(text))).toEqual(['T65B']);
        }
        expect(readText("Isn't it T65A, or T65B?").claims.map(c => [c.code, c.presence, c.certainty]))
            .toEqual([['T65A', 'present', 'possible'], ['T65B', 'present', 'possible']]);
    });

    test('more negations: a verb of seeing, a letter alone in a list, and not a word', () => {
        expect(absent(readText("I don't see T65A here"))).toEqual(['T65A']);
        expect(absent(readText('Not seen T65A today'))).toEqual(['T65A']);
        // "never seen" is said of animals that are there
        expect(present(readText('Have never seen the T65As this far north before!'))).toEqual(['T65As']);
        expect(absent(readText('No T65A & B today'))).toEqual(['T65A', 'T65B']);
        // "I" is a word, not T65I, and "E of" a bearing, not T65E
        expect(absent(readText('not T65A, I think'))).toEqual(['T65A']);
        expect(absent(readText('No T65A, E of Lime Kiln'))).toEqual(['T65A']);
    });

    test('a correction after a comma is present; a list in a parenthesis is not', () => {
        for (const [text, gone, there] of [
            ['Not T090s, T030Bs', ['T90s'], ['T30Bs']],
            ['not the T65As, the T65Bs', ['T65As'], ['T65Bs']],
            ['T49As (no T049A1, T049A2)', ['T49A1', 'T49A2'], ['T49As']],
            ['no T65A, A4 and A6 either', ['T65A', 'T65A4', 'T65A6'], []],
        ] as const) {
            expect(absent(readText(text)), text).toEqual(gone);
            expect(present(readText(text)), text).toEqual(there);
        }
    });

    test('what is not a negation of the code after it', () => {
        expect(present(readText('Unsure whether or not T65A2 was with them'))).toEqual(['T65A2']);
        expect(present(readText('If not T65A, then T65B'))).toEqual(['T65A', 'T65B']);
        expect(present(readText("This is not T65A's usual range"))).toEqual(['T65A']);
        // an ellipsis or "i.e." stays inside the question
        expect(readText("Isn't it T65A... or T65B?").claims.map(c => [c.code, c.presence, c.certainty]))
            .toEqual([['T65A', 'present', 'possible'], ['T65B', 'present', 'possible']]);
        // a question with an auxiliary and a pronoun runs to its "?", past commas, "i.e." and an ellipsis
        for (const text of ["Isn't it T65A, the one with the notch?", "Isn't that the T65As, Peter?",
                            "Isn't it T65A i.e. T65A2's mom?", "Isn't it T65A... Or T65B?"]) {
            expect(absent(readText(text)), text).toEqual([]);
        }
        // an apostrophe plural is still negated; "not T65A or not T65B" negates both
        expect(absent(readText("No T124D's with them today"))).toEqual(['T124D']);
        expect(absent(readText('Not T65A or not T65B'))).toEqual(['T65A', 'T65B']);
        // a bare "not" before a comma is a correction, even with alternatives after "or"
        expect(present(readText('Not T090s, T030Bs or T037s'))).toEqual(['T30Bs', 'T37s']);
        expect(present(readText('Not T65A, T65B or something like that'))).toEqual(['T65B']);
        // any possessive is about something of the animal's
        for (const text of ["Not T65A's son", "not T65A's new calf", "isn't T65A's boy"]) {
            expect(absent(readText(text)), text).toEqual([]);
        }
        expect(absent(readText("no T46B's, T46C's or T46D's"))).toEqual(['T46B', 'T46C', 'T46D']);
        for (const text of ["no T65A's spotted", "no T65A's yesterday", "No T65A's were seen", "no T65A's off Lime Kiln"]) {
            expect(absent(readText(text)), text).toEqual(['T65A']);
        }
        // "nor" makes a list even after a bare "not"; a determiner may come before the last code
        expect(absent(readText('Not T65A, T65B nor T65C'))).toEqual(['T65A', 'T65B', 'T65C']);
        expect(absent(readText('No T65A, T65B or the T65Cs'))).toEqual(['T65A', 'T65B', 'T65Cs']);
        // an abbreviation doesn't end a sentence
        expect(absent(readText('(approx. 10 whales, no T65A, T65B)'))).toEqual(['T65A', 'T65B']);
        expect(absent(readText("Isn't that T65A off Pt. Roberts?"))).toEqual([]);
        // a question in form, without its "?"
        expect(absent(readText("Isn't it T65A, that's for sure"))).toEqual([]);
        expect(absent(readText("It isn't T65A, that's for sure"))).toEqual(['T65A']);
        // after "no", a comma list ending in "or" is one list
        expect(absent(readText('no T65A, T65B or T65C seen'))).toEqual(['T65A', 'T65B', 'T65C']);
        // a parenthesis left open in an earlier sentence doesn't make a later comma a list
        expect(present(readText('(T65As seen. Not T090s, T030Bs'))).toEqual(['T65As', 'T30Bs']);
        // a distant "?" in a later clause neither cancels the negation nor hedges other codes
        const distant = readText('No T65A today, lots of T137s though, anyone know who else?');
        expect(absent(distant)).toEqual(['T65A']);
        expect(distant.claims.find(c => c.code === 'T137s')).toEqual({code: 'T137s', presence: 'present', certainty: 'certain', kind: 'code'});
    });

    test("a compass word in a reporter's name is not a direction", () => {
        expect(readText('Likely Jpod, spread out moving south, southeast (Katie West)').direction).toBe('southeast');
        expect(readText('Biggs T65As southbound (Steve East)').direction).toBe('south');
        expect(readText('Biggs. Off East Sooke Park near shore').direction).toBe(null);
        expect(readText('Heading South between Long Point and Snake').direction).toBe('south');
        expect(readText('Biggs Southbound (Randy Witter)').direction).toBe('south');
    });
});

/**
 * How the animals were known (decision 128): the rows each of the three labels `known_by`, `hydrophones`
 * and `own_position` is wrong on today, from the text as `readSighting` reads it. A row labelled `unclear`
 * is not scored, and `own_position` is scored on the rows labelled heard or seen-and-heard, the ones
 * where it can decide anything.
 *
 * What is true of the fit. The first version of the rule was written from the even-numbered rows (of both
 * files) alone, and the second list of each field is the rows it was not fitted to. It is not a clean split,
 * and later changes did not keep it. These words and forms are in the rule, and the only gold rows that
 * contain them are odd-numbered: the sound word *vocals* (237, 349); the seen words *visual* (325), *watching*
 * (353), *camera* (333) and *flukes* (231); the placing words *passing*, *towards*, *along* and *in front of*; the
 * heading word *swimming* (353); the hedges *possibly*, *maybe* and *seems*; the pattern "last heard on … webcam"
 * (215), and the form "PT hydrophones" (313, 315). The forms "OS Lab", "Orcasound hydrophone", "Sunset Bay
 * hydrophones" and "PT hydrophone" are from the plan's brief, not from the labels. The rules for a device word, a
 * negation, the past, a distance, coordinates and "placed on purpose", and the texts in the tests of a relayed
 * report, are from a review of 117 real marks and its invented examples, not from the labels at all. A change to
 * the rule changes a list, as a reviewed edit.
 */
const labelled = () => [...loadGold(), ...loadHeard()].filter(r => r.known_by !== 'unclear');
const halves = (rows: ReturnType<typeof labelled>) => ({even: rows.filter(r => r.row % 2 === 0), odd: rows.filter(r => r.row % 2 === 1)});

const WRONG_KNOWN_BY = {even: [212, 312], odd: [231, 237, 349]};
const WRONG_HYDROPHONES = {even: [], odd: [231, 325, 347]};
const WRONG_OWN_POSITION = {even: [300, 302, 322, 336, 342], odd: [315]};

describe('the hydrophone names (data/reference/hydrophone-names.json)', () => {
    const tsv = readFileSync(new URL('../data/reference/hydrophones.tsv', import.meta.url), 'utf8');
    const slugs = tsv.trim().split('\n').slice(1).map(l => l.split('\t')[1]!);
    test('every Orcasound hydrophone has its forms, and every slug that is not "other:" is a hydrophone of Orcasound\'s', () => {
        const named = hydrophoneNames.hydrophones.map(h => h.slug);
        for (const slug of slugs) expect(named, slug).toContain(slug);
        for (const slug of named.filter(isOrcasoundHydrophone)) expect(slugs, slug).toContain(slug);
    });
    test('each hydrophone\'s name in the reference table is one of its forms', () => {
        for (const line of tsv.trim().split('\n').slice(1)) {
            const [, slug, name] = line.split('\t');
            const mine = hydrophoneNames.hydrophones.find(h => h.slug === slug)!;
            const bare = name!.replace(/^(DAS - |Beach Camp at )/, '');
            expect(readSighting(`calls on ${bare} hydrophone`).hydrophones.includes(slug!) || mine.forms.some(f => name!.includes(f))).toBe(true);
        }
    });
});

describe('reading how the animals were known', () => {
    const wrongOn = (rows: ReturnType<typeof labelled>, wrong: (r: ReturnType<typeof labelled>[number], got: ReturnType<typeof readSighting>) => boolean) =>
        rows.filter(r => wrong(r, readSighting(r.comment))).map(r => r.row);

    test.each(['even', 'odd'] as const)('which %s-numbered rows it gets wrong, by label', half => {
        const rows = halves(labelled())[half];
        expect(wrongOn(rows, (r, got) => got.knownBy !== r.known_by)).toEqual(WRONG_KNOWN_BY[half]);
        expect(wrongOn(rows, (r, got) => JSON.stringify(got.hydrophones) !== JSON.stringify(r.hydrophones))).toEqual(WRONG_HYDROPHONES[half]);
        expect(wrongOn(rows.filter(r => r.known_by !== 'not-heard'), (r, got) => got.ownPosition !== r.own_position)).toEqual(WRONG_OWN_POSITION[half]);
    });

    test.each([
        ['Faint calls on Sunset Bay hydrophone, location approximate', 'heard', ['sunset-bay'], false],
        ['Calls on Sunset Bay hydrophones', 'heard', ['sunset-bay'], false],
        ['Orcas audible on OS Lab hydrophone', 'heard', ['orcasound-lab'], false],
        ['J pod calls on the PT hydrophone', 'heard', ['port-townsend'], false],
        ['SRKWs on Lime Kiln and Orcasound hydrophones', 'heard', ['other:Lime Kiln', 'orcasound-lab'], false],
        ['Faint calls on Bush Point hydrophone and Andrews Bay hydrophone', 'heard', ['bush-point', 'andrews-bay'], false],
        ['J pod northbound and audible on Sunset Bay hydrophone', 'seen-and-heard', ['sunset-bay'], true],
        ['J pod calls on Sunset Bay hydrophone, likely northbound', 'heard', ['sunset-bay'], true],
        ['Humpback blows visible on Lime Kiln webcam and calls on Lime Kiln hydrophone', 'seen-and-heard', ['other:Lime Kiln'], false],
        ['We heard them from the beach, heading north', 'not-heard', [], true],
        ['J pod near Bush Point, heading north', 'not-heard', [], true],
    ] as const)('%j', (text, knownBy, hydrophones, ownPosition) => {
        const got = readSighting(text);
        expect({knownBy: got.knownBy, hydrophones: got.hydrophones, ownPosition: got.ownPosition}).toEqual({knownBy, hydrophones: [...hydrophones], ownPosition});
    });
});

/**
 * The reading that matters (decision 128): a report that only relays what one of Orcasound's hydrophones
 * heard (`relayedHydrophone`) leaves its track's line. Scored against the labels `known_by` is `heard`, a
 * hydrophone of Orcasound's is named, and `own_position` is false. A report the rule takes for one that
 * is not (a placed sighting leaving its line) is the costly mistake; one it misses stays as it is.
 */
describe('a report that relays a hydrophone', () => {
    const labelledRelayed = (r: ReturnType<typeof labelled>[number]) =>
        r.known_by === 'heard' && r.hydrophones.some(isOrcasoundHydrophone) && !r.own_position;
    const relayedOf = (r: ReturnType<typeof labelled>[number]) => relayedHydrophone(reportText(r.comment)) !== null;

    test('which rows it takes for a relayed report that is not one, and which it misses', () => {
        const rows = labelled();
        expect(rows.filter(labelledRelayed)).toHaveLength(48);
        expect(rows.filter(r => relayedOf(r) && !labelledRelayed(r)).map(r => r.row)).toEqual([]);
        // 211, 251 and 287 name no word for a device ("calls on Sunset Bay")
        expect(rows.filter(r => !relayedOf(r) && labelledRelayed(r)).map(r => r.row)).toEqual([211, 251, 287]);
    });

    test('placed reports at Sunset Bay that mention audibility are not relayed reports', () => {
        for (const row of [260, 262, 264, 265]) {
            const r = labelled().find(x => x.row === row)!;
            expect(relayedOf(r), `row ${row}`).toBe(false);
        }
    });

    test('the ten rows of that group Peter did not review (288 he confirmed) give a direction, so none is a relayed report either way', () => {
        for (const row of [206, 207, 224, 242, 309, 329, 337, 346, 348, 350]) {
            const r = labelled().find(x => x.row === row)!;
            expect(readSighting(r.comment).ownPosition, `row ${row}`).toBe(true);
            expect(relayedOf(r), `row ${row}`).toBe(false);
        }
    });

    test('names the Orcasound hydrophone nearest the point, the first when there is none, and none for one that names only another', () => {
        const text = 'Calls on Lime Kiln hydrophone and Andrews Bay hydrophone';
        expect(relayedHydrophone(text)).toBe('andrews-bay');
        expect(relayedHydrophone('Calls on Orcasound Lab hydrophone and Andrews Bay hydrophone', {at: {lat: 48.5467, lon: -123.17}})).toBe('andrews-bay');
        expect(relayedHydrophone('Calls on Lime Kiln hydrophone')).toBe(null);
        expect(relayedHydrophone('Calls on hydrophone')).toBe(null);
        expect(relayedHydrophone('J pod seen, calls on Sunset Bay hydrophone')).toBe(null);
    });

    // Texts that four reviews invented or found, which an earlier version of the rule marked or might have. Each is
    // not relayed for one reason: it holds something the closed list of words (data/reference/relayed-words.json) does not know.
    test.each([
        // no word for a device, or a place's name where a hydrophone's should be
        'Js at Point Robinson. Heard them before we found them',
        'T-party just made a kill at Point Robinson, vocals galore',
        'Detected 4 orcas at Point Robinson',
        'Got several calls about orcas in Sunset Bay',
        'Passing Orcasound Lab',
        // a position of its own
        'J pod at Point No Point, calls on Sunset Bay hydrophone',
        'J pod between the ferries, audible on Bush Point hydrophone',
        'J pod mid Haro, calls on Orcasound Lab hydrophone',
        'J pod abeam of the lighthouse, calls on Orcasound Lab hydrophone',
        'Calls on Orcasound Lab hydrophone, group is at County Park',
        'Humpback, no calls on Bush Point hydrophone, 1 mile out from shore',
        'J pod at 48.55 N, 123.15 W; calls on Orcasound Lab hydrophone',
        'Calls on Orcasound Lab hydrophone, so estimating this half-way location',
        'Calls on Orcasound Lab hydrophone, position interpolated between sightings',
        'Calls on Andrews Bay hydrophone, about 3 km west',
        'calls on bush point hydrophone, orcas in mutiny bay',
        'j pod in haro strait, calls on orcasound lab hydrophone',
        'Calls on Bush Point hydrophone, 6 orcas under the ferry',
        'Calls on Sunset Bay hydrophone. Kingston side',
        'Orcas under the hydro lines in Port Townsend, calls loud',
        'Calls on Bush Point hydrophone, close to shore',
        'Calls on Sunset Bay hydrophone, then turned south',
        'Calls on Bush Point hydrophone (2 miles offshore)',
        'Whales in Andrews Bay; calls on Orcasound Lab hydrophone.',
        'J pod around Kingston, calls on Bush Point hydrophone',
        'J pod inside Admiralty Inlet, calls on Bush Point hydrophone',
        'J pod outside Active Pass, calls on Orcasound Lab hydrophone',
        'J pod beyond Point Wilson, calls on Bush Point hydrophone',
        'J pod nearby, calls on Sunset Bay hydrophone',
        'J pod entering the pass, calls on Orcasound Lab hydrophone',
        'J pod leaving the bay, calls on Andrews Bay hydrophone',
        'J pod crossing the strait, calls on Orcasound Lab hydrophone',
        'Lime Kiln and Orcasound hydrophones, now off Lime Kiln',
        // seen
        'Calls on Bush Point hydrophone, I can make out fins through binoculars',
        'Calls on Bush Point hydrophone, pec slaps and tail lobs',
        'Calls on Bush Point hydrophone, we are with them',
        'Calls on Bush Point hydrophone, no photos but whales visible.',
        'J pod seen from Bush Point, also on the hydrophone earlier',
        // a negation, and the past
        'J pod heard with our own ears from the beach, not on Orcasound Lab hydrophone',
        'No calls on Bush Point hydrophone',
        'Were heard on OS Lab hydrophone this morning, now at Lime Kiln',
        'Calls on Andrews Bay hydrophone yesterday',
        'Calls on Andrews Bay hydrophone last night',
        'Calls on Andrews Bay hydrophone an hour ago',
        'Calls on Andrews Bay hydrophone, previously on Orcasound Lab',
        // a bracket that is not a collection's tag is checked with the body, below
    ])('is not a relayed report: %s', text => {
        expect(relayedHydrophone(text)).toBe(null);
    });

    test.each([
        'Faint calls on Sunset Bay hydrophone, location approximate, likely K pod but IDs unconfirmed',
        'Humpback calls audible on Orcasound Lab hydrophone, location approximate',
        'Orcas audible on OS Lab hydrophone, location and numbers approximate, direction of travel and ecotype unknown',
        'Calls on Statsraad Lehmkuhl hydrophone',
        'SRKW faint calls on Lime Kiln and Orcasound hydrophones, location approximate (Justine Buckmaster)',
        'J pod calls heard on Sunset Bay hydrophone 07:16-07:54 (Alisa Lemire Brooks, ID Monika Wieland Shields)',
        'Biggs KW calls on Orcasound Lab hydrophone, S01 and S10 calls — https://live.orcasound.net/reports/cand_034IRek7iBlbA14WIBhv4V',
    ])('is a relayed report: %s', text => {
        expect(relayedHydrophone(text)).not.toBe(null);
    });

    test('any one unknown word, put anywhere in a relayed text, makes it not relayed', () => {
        const texts = [
            'Faint calls on Sunset Bay hydrophone, location approximate, likely K pod but IDs unconfirmed',
            'Orcas audible on OS Lab hydrophone, location and numbers approximate, direction of travel and ecotype unknown',
            'J pod calls heard on Sunset Bay hydrophone 07:16-07:54, faint and still audible',
        ];
        // (a word put inside a reporter's credit is another name in it, which is the credit's business, tested above)
        for (const text of texts) {
            expect(relayedHydrophone(text), text).not.toBe(null);
            const words = text.split(' ');
            for (let i = 0; i <= words.length; i++)
                for (const odd of ['zzyzx', 'Kingston', 'seen', 'north']) {
                    const changed = [...words.slice(0, i), odd, ...words.slice(i)].join(' ');
                    expect(relayedHydrophone(changed), changed).toBe(null);
                }
        }
    });

    test('a body that begins with a bracket that is not a collection\'s tag is not read, and one that does is', () => {
        const report = (body: string) => relaysHydrophone({provider_slug: 'maplify', accuracy: 1500, body, location: {lat: 48.55, lon: -123.17}});
        expect(report('[Orca Network] Calls on Andrews Bay hydrophone')).toBe('andrews-bay');
        expect(report('Calls on Andrews Bay hydrophone')).toBe('andrews-bay');
        expect(report('[J pod seen] Calls on Andrews Bay hydrophone')).toBe(null);
        expect(report('[OBI] Calls on Andrews Bay hydrophone')).toBe(null);
        // the prefix is checked after the HTML is removed, as reportText removes it
        expect(report('<p>[J pod seen] Calls on Andrews Bay hydrophone</p>')).toBe(null);
        expect(report('<p>[Orca Network] Calls on Andrews Bay hydrophone</p>')).toBe('andrews-bay');
        expect(report('[Orca Network] Calls on Andrews Bay hydrophone<br><br>Submitted by a Trusted Observer Via Webmap')).toBe('andrews-bay');
        expect(report('[T65A5] Calls on Andrews Bay hydrophone')).toBe(null);
    });

    test('a parenthesis that is not a reporter\'s credit reaches the position reader; a negation ends at "but"', () => {
        expect(readSighting('Calls on Bush Point hydrophone (2 miles offshore)').ownPosition).toBe(true);
        expect(readSighting('Calls on Bush Point hydrophone (Rachel Haight)').ownPosition).toBe(false);
        const both = readSighting('No calls on Bush Point hydrophone but calls on Andrews Bay hydrophone');
        expect(both.hydrophones).toEqual(['andrews-bay']);
        expect(both.knownBy).toBe('heard');
        const alone = readSighting('No calls on Bush Point hydrophone');
        expect(alone.hydrophones).toEqual([]);
        expect(alone.knownBy).toBe('not-heard');
    });

    test('the collection tags it allows are the bracket rows of maplify-collection-rules.tsv', () => {
        const rows = readFileSync(new URL('../data/reference/maplify-collection-rules.tsv', import.meta.url), 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'));
        const brackets = [...new Set(rows.filter(r => r[1] === 'bracket').map(r => r[2]!.replace(/^"|"$/g, '').trim()))].sort();
        expect(relayedWords.collectionTags).toEqual(brackets);
    });

    test('a report with a direction of its own, a far point, or a Orcasound hydrophone without a position is not the hydrophone\'s', () => {
        const base = {provider_slug: 'direct', accuracy: null, body: 'Calls on Andrews Bay hydrophone', location: {lat: 48.55, lon: -123.17}};
        expect(relaysHydrophone(base)).toBe('andrews-bay');
        // the direction its author chose in the form is a position of its own
        expect(relaysHydrophone({...base, direction: 'north'})).toBe(null);
        expect(relaysHydrophone({...base, accuracy: 290})).toBe(null);
        // 12 km is twice the hearing range
        expect(relaysHydrophone({...base, location: {lat: 48.55, lon: -123.17 + 11_000 / 73_000}})).toBe('andrews-bay');
        expect(relaysHydrophone({...base, location: {lat: 48.55, lon: -123.17 + 13_000 / 73_000}})).toBe(null);
        expect(relaysHydrophone({...base, location: null})).toBe(null);
    });
});

describe('the hydrophones\' positions', () => {
    test('are Orcasound\'s, as the map\'s hydrophone layer has them, where both have one', async () => {
        const layer = JSON.parse(readFileSync(new URL('./assets/orcasound-hydrophones.geojson', import.meta.url), 'utf8')) as
            {features: {geometry: {coordinates: [number, number]}, properties: {url: string}}[]};
        let compared = 0;
        for (const f of layer.features) {
            const slug = /orcasound\.net\/listen\/([^/]+)$/.exec(f.properties.url)?.[1];
            const at = slug && hydrophonePosition(slug);
            if (!at) continue;
            compared++;
            expect(at.lon, slug).toBeCloseTo(f.geometry.coordinates[0], 6);
            expect(at.lat, slug).toBeCloseTo(f.geometry.coordinates[1], 6);
        }
        expect(compared).toBe(7);
        // every Orcasound hydrophone of the table has a position of its own to be relayed
        for (const h of hydrophoneNames.hydrophones.filter(h => isOrcasoundHydrophone(h.slug))) expect(hydrophonePosition(h.slug), h.slug).toBeDefined();
    });
});

describe('reading the species a text names', () => {
    // Maplify's own species field is the measure here: the gold set has no label of its own for
    // species. A Maplify name stands for one entity only when data/maplify-names.json pairs it with
    // one ("Unspecified" stands for nine), and a killer whale's ecotype or community ("Southern
    // Resident Killer Whale") counts as killer whale. The pairs' scientific names are Maplify's and
    // not to be trusted ("Humpback" comes with Orcinus orca), so the name decides.
    const pairs: {name: string, entity_id: string}[] =
        JSON.parse(readFileSync(new URL('../data/maplify-names.json', import.meta.url), 'utf8')).pairs;
    const species = (p: {name: string, entity_id: string}) => /orca|killer|resident|bigg|transient/i.test(p.name) ? 'SSA:0000900' : p.entity_id;
    const field = new Map<string, Set<string>>();
    for (const p of pairs) field.set(p.name, (field.get(p.name) ?? new Set()).add(species(p)));
    const fieldSpecies = (name: string | null) => { const s = name === null ? undefined : field.get(name); return s?.size === 1 ? [...s][0]! : null; };

    /**
     * The rows whose text names a species besides the one Maplify's field gives, each read by hand.
     * Right: 23 (killer whales attacking a gray whale, both there), 229 ("an unknown baleen", the
     * wider group of the gray whale Maplify names) and 285 (Southern Residents and humpbacks, both
     * heard). Wrong: 122 ("Reported as humpback but presumably is the gray whale", a correction the
     * reader does not follow) and 228 ("sounds like an orca squeak", a comparison).
     */
    const BESIDES_THE_FIELD_TODAY = [23, 122, 228, 229, 285];

    test('which gold rows name a species besides Maplify\'s, and how many agree with it', () => {
        const besides: number[] = [];
        let agree = 0;
        for (const row of [...loadGold(), ...loadHeard()]) {
            const want = fieldSpecies(row.maplify_name);
            const got = readText(reportText(row.comment)).taxa.map(t => t.taxon);
            if (want === null || got.length === 0) continue;
            if (got.some(t => t !== want)) besides.push(row.row);
            else agree++;
        }
        expect(besides.sort((a, b) => a - b)).toEqual(BESIDES_THE_FIELD_TODAY);
        expect(agree).toBe(66); // not row 81, whose only "Orcas" is Orcas Island
    });

    // From Peter's marks on the Facebook demo's sends of 2026-11-29 (salish-i1a.3.20), and the words that must not count.
    test.each([
        ['Two humpbacks off Point No Point', ['SSA:0000901']],
        ['Baleen whale northbound towards Alki Point', ['SSA:0000935']],
        ['KWs heading south past Kingston', ['SSA:0000900']],
        ['a single male orca located off Point Caution', ['SSA:0000900']],
        ['ORCAS - Saratoga Passage', ['SSA:0000900']],
        ['Whale Type: Humpback Whale', ['SSA:0000901']],
        ['As I watched HB blows', ['SSA:0000901']],
        ['Gray southbound off Hat Island', ['SSA:0000905']],
        ['killer whales and a gray whale', ['SSA:0000900', 'SSA:0000905']],
        ['Orca Network relayed a report', []],
        ['Humpbacks off Orcas Island', ['SSA:0000901']],
        ['humpback near Orcas, heading west', ['SSA:0000901']],
        ['Orcas heading north past Orcas Island', ['SSA:0000900']],
        ['a group of Orcas off the island', ['SSA:0000900']],
        ['Humpbacks off ORCAS ISLAND', ['SSA:0000901']],
        ['KWS heading south, HBS milling', ['SSA:0000900', 'SSA:0000901']],
        ['Orca Updates are posted here', []],
        ['kw and hb in lower case are other words', []],
        ['Gray skies, nothing seen', []],
        ['definitely not orca', []],
        ['whales spread over 4 nm', []],
    ] as const)('%j', (text, taxa) => {
        expect(readText(text).taxa.map(t => t.taxon)).toEqual(taxa);
    });

    test('a hedge reaches a species as it reaches a pod', () => {
        expect(readText('Two presumably humpbacks on the Lime Kiln camera').taxa).toEqual([{taxon: 'SSA:0000901', certainty: 'probable'}]);
        expect(readText('humpback? too far to tell').taxa).toEqual([{taxon: 'SSA:0000901', certainty: 'possible'}]);
    });
});
