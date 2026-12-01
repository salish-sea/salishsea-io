/**
 * The place finder's rules, each on a few made-up places (salish-quqf.8). Moved here with the
 * finder from the Facebook demo's tests (tools/facebook-demo/demo.test.mjs), which CI doesn't run;
 * the tests of the demo's loaders, which read its data files, stay there. How the finder scores
 * on real reports is src/place-reader.test.ts.
 */

import { describe, expect, test } from 'vitest';
import { creditSpans, placeFinder, withinOneEdit, type FinderPlace } from './place-reader.ts';

const at = (lon: number, lat: number, zoom = 11) => (name: string, kind: string): FinderPlace => ({name, kind, lon, lat, zoom, otherNames: []});

describe('placeFinder', () => {
    test('place names, with the generic word dropped and whale words left alone', () => {
        const place = at(-122.5, 48.1);
        const find = placeFinder([place('Camano Island', 'island'), place('Camano Head', 'point'), place('Saratoga Passage', 'water'), place('Orcas Island', 'island'), place('Point No Point', 'point')]);
        const names = (t: string) => find(t).map(p => p.name);
        expect(names('1150 Northbound Saratoga. Hugging Camano.')).toEqual(['Saratoga Passage', 'Camano Island']);
        expect(names('They have turned west at Camano Head.')).toEqual(['Camano Head']);
        expect(names('Orcas off Point No Point')).toEqual(['Point No Point']);
        expect(names('heading to the point')).toEqual([]);
    });

    test('a named place the gazetteers lack is unknown, not a shorter name inside it', () => {
        const place = at(-123.1, 49.2);
        const find = placeFinder([place('Richmond', 'city'), place('Alki Point', 'point'), place('Elliott Bay', 'water')]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('12:20, BCY0141 Falcon is feeding around Richmond Beach')).toEqual(['Richmond Beach?']);
        expect(names('Off Alki Point heading to Elliott Bay')).toEqual(['Alki Point', 'Elliott Bay']);
        expect(names('Seen from Richmond, heading north')).toEqual(['Richmond']);
        expect(names('Viewing from Boston harbor 9:19 heading north')).toEqual(['Boston harbor?']);
        expect(names('just north of Richmond ferry')).toEqual(['Richmond']);
    });

    test('a known name at the end of a capitalised run is found, with nothing unknown', () => {
        const place = at(-123, 48.8);
        const find = placeFinder([place('Camano Island', 'island'), place('North Pender Island', 'island')]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('Hugging Camano Island')).toEqual(['Camano Island']);
        expect(names('North Pender Island, heading east')).toEqual(['North Pender Island']);
    });

    test('a listed name written with Pt, a lower-case start, more words after it, or a slip of spelling', () => {
        const place = at(-122.4, 47.6);
        const find = placeFinder([place('Alki Point', 'point'), place('Elliott Bay', 'water'), place('Harstine Island', 'island'), place('Port Angeles Harbor', 'water'),
            place('Dana Passage', 'water'), place('Port Angeles', 'town'), place('Camano Island', 'island'), place('Sandy Point', 'point'), place('Sands Point', 'point'), place('Ozzy Point', 'point')]);
        const found = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : '') + (p.written ? ` as ${p.written}` : ''));
        expect(found('10:59 passing Alki Pt continuing northbound')).toEqual(['Alki Point as Alki Pt']);
        expect(found('sea lions spotted here in Elliot Bay')).toEqual(['Elliott Bay as Elliot Bay']);
        expect(found('hunting between Harsteine Island and Johnson Point')).toEqual(['Harstine Island as Harsteine Island', 'Johnson Point?']);
        expect(found('2 orcas inbound into port Angeles harbor')).toEqual(['Port Angeles Harbor']);
        expect(found('Orcas heading east in Dana Passage Mid Channel, across from Henderson Inlet')).toEqual(['Dana Passage', 'Henderson Inlet?']);
        // An unlisted place that starts with a listed name is unknown; a slip after the sentence's
        // words, or with a lower-case start and another spelling of its kind, is still found.
        expect(found('watching from Elliott Bay Marina')).toEqual(['Elliott Bay Marina?']);
        expect(found('Hugging Camamo Island')).toEqual(['Camano Island as Camamo Island']);
        expect(found('2 orcas inbound into port Angeles harbour')).toEqual(['Port Angeles Harbor as port Angeles harbour']);
        // A name as close to two listed names, or a short one spelled differently, is not guessed at.
        expect(found('off Sandi Point')).toEqual(['Sandi Point?']);
        expect(found('off Ozzi Point')).toEqual(['Ozzi Point?']);
    });

    test('a small community counts only when capitalised and placed', () => {
        const community = (name: string): FinderPlace => ({...at(-122.5, 47.8, 14)(name, 'community'), community: true});
        const find = placeFinder([community('Eglon'), community('Eldon'), community('Richmond Beach'), community('Pebble Beach')]);
        const found = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(found('heading southwest toward Eglon')).toEqual(['Eglon']);
        expect(found('Thanks Eldon! Great photos')).toEqual([]);
        expect(found('Thanks Pat and Eldon! Great photos')).toEqual([]);
        expect(found('spread between Richmond Beach and Eglon')).toEqual(['Richmond Beach', 'Eglon']);
        expect(found('Richmond Beach; later off Richmond Beach')).toEqual(['Richmond Beach']);
        expect(found('At Richmond beach and have not seen anything yet')).toEqual(['Richmond Beach']);
        // Not placed: shown as a name we don't know, as before the list had it.
        expect(found('Richmond Beach, 12:20, two orcas')).toEqual(['Richmond Beach?']);
        expect(found('Bean Hollow pebble beach in California')).toEqual([]);
    });

    test('a shore park is found by its name, what reporters call it, or a short form after a placing word', () => {
        // As the demo's loader (readParks) gives these four parks.
        const park = (name: string, lon: number, lat: number, zoom: number, shortNames: string[], otherNames: string[] = []): FinderPlace =>
            ({name, kind: 'park', lon, lat, zoom, otherNames, park: true, shortNames});
        const parks = [
            park('Alki Beach Park', -122.4, 47.587, 15, ['Alki', 'Alki Beach']),
            park('Charles Richey Senior Viewpoint', -122.417, 47.574, 15, ['Charles Richey Senior', 'Constellation'], ['Constellation Park']),
            park('Marine Park', -122.51, 48.72, 15, ['Marine']),
            park('Stamm Overlook Park', -122.359, 47.834, 16, ['Stamm', 'Stamm Overlook']),
        ];
        const point = at(-122.42, 47.576, 12)('Alki Point', 'point');
        const find = placeFinder([point, ...parks]);
        const found = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(found('Just saw his blow directly out from Stamm')).toEqual(['Stamm Overlook Park']);
        expect(found('10:50 from Constellation seeing at least 7')).toEqual(['Charles Richey Senior Viewpoint']);
        // In lower case a short form is too often an ordinary word or a name: not found.
        expect(found('Watching from the seawall, first time in washington, from stamm')).toEqual([]);
        expect(found('Location Constellation Park West Seattle')).toEqual(['Charles Richey Senior Viewpoint']);
        expect(found('the stamm family')).toEqual([]);
        expect(found('within the alki beach park area, a marine park')).toEqual([]);
        expect(found('from Stamm Hall, report harassment of Marine Mammals')).toEqual([]);
        expect(found('from Stamm SE bound')).toEqual(['Stamm Overlook Park']);
        // A short form that is a listed place's name without its last word isn't the park's:
        // "off Alki" is Alki Point's (which the finder doesn't read from "Alki" alone), never Alki Beach Park.
        expect(found('heading off Alki')).toEqual([]);
    });

    test('places come in the order the text first mentions them, each with where it is mentioned', () => {
        const place = at(-123.1, 49.2);
        const find = placeFinder([place('Richmond', 'city'), place('Alki Point', 'point'), place('Stuart Island', 'island'), at(-125, 50)('Stuart Island', 'island')],
            [{abbreviation: 'AP', place: 'Alki Point', terminal: false}]);
        const text = 'Off Richmond Beach, then AP, then Stuart Island and back to Alki Point';
        const got = find(text);
        expect(got.map(p => [p.name, p.spans.map(([a, b]) => text.slice(a, b))])).toEqual([
            ['Richmond Beach', ['Richmond Beach']], ['Alki Point', ['AP', 'Alki Point']], ['Stuart Island', ['Stuart Island']]]);
        // every listed place of a name, not only the first
        expect(got[2]!.places!.map(p => p.lon)).toEqual([-123.1, -125]);
    });

    test('an observer\'s name in the credits is not a place, but a place in parentheses is', () => {
        const place = at(-122.6, 47.9);
        const find = placeFinder([place('Smith Island', 'island'), place('John Passage', 'water'), place('Detwiller Point', 'point'), place('Boston Harbor', 'water'), place('Camano Island', 'island')]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('J pod very spread out southbound (Marla Smith)')).toEqual([]);
        expect(names('Northbound inside buoys (relayed by John Storbeck)')).toEqual([]);
        expect(names('T65As northbound (ID Marla Smith, Susan John)')).toEqual([]);
        expect(names('Southbound off Smith Island (Marla Smith)')).toEqual(['Smith Island']);
        expect(names('Biggs milling (Detwiller Point)')).toEqual(['Detwiller Point']);
        // With the real lists this reads as Boston Harbor and Marina Island, a misreading older than the credit rule.
        expect(names('Orcas (north of Boston Harbor Marina but on that shore)')).toEqual(['Boston Harbor Marina?']);
        // an organisation's or a kind word in one credit doesn't make the others places
        expect(names('NB (Marla Smith, Sound Action)')).toEqual([]);
        expect(names('NB (Jan-John West)')).toEqual([]);
        // a place in parentheses, as a commenter writes it, is still found
        expect(names('Orcas heading south (Smith Island)')).toEqual(['Smith Island']);
        expect(names('Orcas (off Camano) southbound')).toEqual(['Camano Island']);
        const withAbbreviation = placeFinder([place('Edmonds', 'city'), place('Hood Canal', 'water'), place('Point No Point', 'point')],
            [{abbreviation: 'PNP', place: 'Point No Point', terminal: false}]);
        expect(withAbbreviation('Orcas heading south (Edmonds) and (Hood Canal) and (PNP)').map(p => p.name)).toEqual(['Edmonds', 'Hood Canal', 'Point No Point']);
        // in parentheses, a ferry, a park after "from", and an organisation inside a credit
        const more = placeFinder([place('Smith Island', 'island'), at(-122.36, 47.83, 16)('Stamm Overlook Park', 'park'),
            at(-122.495, 47.795, 13)('Kingston', 'ferry_terminal'), at(-122.385, 47.813, 13)('Edmonds', 'ferry_terminal')].map((p) =>
            p.kind === 'park' ? {...p, park: true, shortNames: ['Stamm']} : p), [],
            [{name: 'Kingston', route: 'Edmonds–Kingston', terminals: ['Edmonds', 'Kingston']}]);
        const moreNames = (t: string) => more(t).map(p => p.name);
        expect(moreNames('seen from (Kingston Ferry)')).toEqual(['Edmonds–Kingston ferry']);
        expect(moreNames('Orcas (from Stamm)')).toEqual(['Stamm Overlook Park']);
        expect(moreNames('NB (Marla Smith Puget Sound Express)')).toEqual([]);
        // square brackets are a place staff gloss, not a credit
        expect(names('Tillicum Beach [Camano] heading south')).toEqual(['Tillicum Beach?', 'Camano Island']);
        const credits = (t: string) => creditSpans(t).map(([a, b]) => t.slice(a, b));
        expect(credits('SB (Marla Smith, Yvonne Welty) (ID later by ON) (relayed from Victoria Clipper V)'))
            .toEqual(['Marla Smith', 'Yvonne Welty', 'ID later by ON', 'relayed from Victoria Clipper V']);
        expect(credits('cut off (ID Marla Smith')).toEqual(['ID Marla Smith']);
        expect(credits('T46s (-D) (viewing from southside) (Whidbey side) (in Edmonds)')).toEqual([]);
    });

    test('a mention elsewhere in the text, and names across a full stop, are each their own', () => {
        const place = at(-123.1, 49.2);
        const find = placeFinder([place('Richmond', 'city'), place('Alki Point', 'point')]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('Richmond Beach; later seen from Richmond')).toEqual(['Richmond Beach?', 'Richmond']);
        expect(names('Richmond Beach. Alki Point.')).toEqual(['Richmond Beach?', 'Alki Point']);
    });

    test('confirmed abbreviations, and no name across a line break', () => {
        const place = at(-122.5, 47.9);
        const find = placeFinder([place('Point No Point', 'point'), place('Camano Island', 'island'), place('Richmond', 'city')],
            [{abbreviation: 'PNP', place: 'Point No Point', terminal: false}]);
        const names = (t: string) => find(t).map(p => p.name + (p.abbreviation ? ` (${p.abbreviation})` : '') + (p.unknown ? '?' : ''));
        expect(names('Humpbacks N of PNP SE bound')).toEqual(['Point No Point (PNP)']);
        expect(names('pnp is not it')).toEqual([]);
        expect(names('Camano Island\nRichmond Beach')).toEqual(['Camano Island', 'Richmond Beach?']);
    });

    test('a named ferry is its route, and a ferry terminal is the terminal', () => {
        const terminal = (name: string, lon: number, lat: number) => at(lon, lat, 13)(name, 'ferry_terminal');
        const find = placeFinder([terminal('Edmonds', -122.385, 47.813), terminal('Kingston', -122.495, 47.795), at(-122.49, 47.79, 12)('Kingston', 'town'), at(-122.473, 47.748, 13)('Point Jefferson', 'point')],
            [{abbreviation: 'Jeff Head', place: 'Point Jefferson', terminal: false}],
            [{name: 'Kingston', route: 'Edmonds–Kingston', terminals: ['Edmonds', 'Kingston']}, {name: 'Edmonds', route: 'Edmonds–Kingston', terminals: ['Edmonds', 'Kingston']}]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('humpback north of the Kingston Ferry')).toEqual(['Edmonds–Kingston ferry']);
        expect(names('seen from the Edmonds ferry and the Kingston ferry')).toEqual(['Edmonds–Kingston ferry']);
        expect(names('at the Kingston ferry terminal')).toEqual(['Kingston']);
        expect(names('at the Kingston Ferry Terminal')).toEqual(['Kingston']);
        expect(names('the Kingston ferry docking at Edmonds')).toEqual(['Edmonds–Kingston ferry', 'Edmonds']);
        expect(names('midchannel off E Jeff Head!')).toEqual(['Point Jefferson']);
        expect(find('the Kingston ferry')[0]!.line).toEqual([[-122.385, 47.813], [-122.495, 47.795]]);
    });

    test('the place a reading chose comes first among the places of its name', () => {
        const island = at(-122.88, 48.5, 12)('Lopez Island', 'island'), terminal = at(-122.68, 48.57, 13)('Lopez Island', 'ferry_terminal');
        const find = placeFinder([island, terminal], [{abbreviation: 'LPZ', place: 'Lopez Island', terminal: true}]);
        const got = find('LPZ [Lopez Island] dock');
        expect(got.map(p => [p.kind, p.places!.map(x => x.kind)])).toEqual([['ferry_terminal', ['ferry_terminal', 'island']]]);
        expect(got[0]!.lon).toBe(terminal.lon);
    });

    test('a place under an alias and under its name is one entry, with every place of both', () => {
        const north = {...at(-123.18, 48.68, 12)('Stuart Island', 'island'), otherNames: ['Boundary Stuart']};
        const south = at(-122.9, 47.2, 12)('Stuart Island', 'island');
        const got = placeFinder([north, south])('Stuart Island, then Boundary Stuart');
        expect(got).toHaveLength(1);
        expect(got[0]!.places).toEqual([north, south]);
        expect(got[0]!.alike).toBe(2);
    });

    test('a listed name is not read across the end of a sentence or a line', () => {
        const find = placeFinder([at(-123.43, 48.12)('Port Angeles', 'town'), at(-122.8, 46.86)('St. Helens', 'town')]);
        const names = (t: string) => find(t).map(p => p.name);
        expect(names('Back in Port. Angeles was next.')).toEqual([]);
        expect(names('Port\r\nAngeles')).toEqual([]);
        expect(names('off Port Angeles, near St. Helens')).toEqual(['Port Angeles', 'St. Helens']);
    });

    test('a terminal code is the terminal, and a phrase matches in any case', () => {
        const place = at(-122.88, 48.57, 12);
        const find = placeFinder([place('Lopez Island', 'island'), place('Lopez Island', 'ferry_terminal'), place('Ediz Hook', 'point')],
            [{abbreviation: 'LPZ', place: 'Lopez Island', terminal: true}, {abbreviation: 'the hook', place: 'Ediz Hook', terminal: false}]);
        const got = (t: string) => find(t).map(p => `${p.name} ${p.kind}`);
        expect(got('LPZ [Lopez Island] dock')).toEqual(['Lopez Island ferry_terminal']);
        expect(got('viewed from the hook with binos')).toEqual(['Ediz Hook point']);
        expect(got('The hook again')).toEqual(['Ediz Hook point']);
        expect(got('lpz dock')).toEqual([]); // a code in capitals must be written so
    });

    test('a word left when "Island" is dropped is not a name when a report uses it as a word', () => {
        const find = placeFinder([at(-122.35, 47.58, 12)('Harbor Island', 'island')]);
        expect(find('off Harbor Island now').map(p => p.name)).toEqual(['Harbor Island']);
        expect(find('from Boston Harbor').map(p => p.name)).toEqual(['Boston Harbor']);
    });
});

describe('withinOneEdit', () => {
    test('one letter added, dropped, changed, or two neighbours swapped', () => {
        expect(withinOneEdit('elliot', 'elliott') && withinOneEdit('eglon', 'elgon') && withinOneEdit('harsteine', 'harstine')).toBe(true);
        expect(withinOneEdit('marine', 'marina park') || withinOneEdit('boston', 'bolton x')).toBe(false);
    });
});
