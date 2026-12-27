/**
 * The place finder's rules, each on a few made-up places (salish-quqf.8). Moved here with the
 * finder from the Facebook demo's tests (tools/facebook-demo/demo.test.mjs), which CI doesn't run;
 * the tests of the demo's loaders, which read its data files, stay there. How the finder scores
 * on real reports is src/place-finder.test.ts.
 */

import { describe, expect, test } from 'vitest';
import { pairsBetween, placeFinder, roleAt, withinOneEdit, type FinderPlace } from './place-finder.ts';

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
        // A confirmed placing word places as "near" does: "IVO", in the vicinity of, in capitals as written.
        const ivo = placeFinder([community('Eglon')], [{abbreviation: 'IVO', placing: true}]);
        expect(ivo('southbound IVO Eglon').map(p => p.name)).toEqual(['Eglon']);
        expect(ivo('southbound ivo Eglon')).toEqual([]);
        expect(ivo('southbound IVO Nowhere Point').map(p => p.name + (p.unknown ? '?' : ''))).toEqual(['Nowhere Point?']);
        const phrase = placeFinder([], [{abbreviation: 'vicinity of', placing: true}]);
        expect(phrase('Vicinity Of Nowhere Point').map(p => p.name + (p.unknown ? '?' : ''))).toEqual(['Nowhere Point?']);
    });

    test('a shore park is found by its name, what reporters call it, or a short form after a placing word', () => {
        // As the loader (finderParks in scripts/read-path/finder-lists.ts) gives these four parks.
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
        // A city named right after a place within it only says where that place is.
        const withCity = placeFinder([point, ...parks, at(-122.33, 47.61, 11)('Seattle', 'city'), at(-122.63, 48.75, 11)('Bellingham', 'city')]);
        const inCity = (t: string) => withCity(t).map(p => p.name);
        expect(inCity('Location Constellation Park West Seattle')).toEqual(['Charles Richey Senior Viewpoint']);
        expect(inCity('off Alki Point, Seattle')).toEqual(['Alki Point']);
        expect(inCity('10:50 from Constellation Park West Seattle')).toEqual(['Charles Richey Senior Viewpoint']);
        // but not a city far from it, nor one named as a place of its own, nor its other mentions
        expect(inCity('Stamm Overlook Park, Bellingham')).toEqual(['Stamm Overlook Park', 'Bellingham']);
        expect(inCity('between Alki Point and Seattle')).toEqual(['Alki Point', 'Seattle']);
        expect(inCity('Alki Point West Seattle; later off downtown Seattle')).toEqual(['Alki Point', 'Seattle']);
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
        const find = placeFinder([place('Smith Island', 'island'), place('John Passage', 'water'), place('Detwiller Point', 'point'), place('Boston Harbor', 'water'),
            place('Camano Island', 'island'), place('Whidbey Island', 'island'), place('Clinton', 'town'), place('Point No Point', 'point'), place('Elliott Bay', 'water'),
            place('Hood Canal', 'water'), place('Edmonds', 'city')],
            [{abbreviation: 'PNP', place: 'Point No Point', terminal: false}]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        // a name next to a first name or a surname
        expect(names('J pod very spread out southbound (Marla Smith)')).toEqual([]);
        expect(names('Northbound inside buoys (relayed by John Storbeck)')).toEqual([]);
        expect(names('T65As northbound (ID Marla Smith, Susan John)')).toEqual([]);
        expect(names('J pod (Marla Smith and Susan John)')).toEqual([]);
        expect(names('SB (ID\'d by Marla Smith)')).toEqual([]);
        expect(names('Gray feeding (Clinton Duckworth)')).toEqual([]);
        expect(names('close to shore (MC Smith)')).toEqual([]);
        expect(names('NB (Jan-John West)')).toEqual([]);
        expect(names('NB (Marla Smith, Sound Action)')).toEqual([]);
        expect(names('cut off (ID Marla Smith')).toEqual([]);
        // places in parentheses, as a commenter writes them
        expect(names('Southbound off Smith Island (Marla Smith)')).toEqual(['Smith Island']);
        expect(names('Orcas heading south (Whidbey)')).toEqual(['Whidbey Island']);
        expect(names('Orcas (off Camano) southbound')).toEqual(['Camano Island']);
        expect(names('Orcas heading south (Elliot Bay)')).toEqual(['Elliott Bay']);
        // not hidden: this list lacks the lighthouse, so it is a name the finder can't place
        expect(names('Orcas (Point No Point Lighthouse)')).toEqual(['Point No Point Lighthouse?']);
        expect(names('Orcas heading south (Edmonds) and (Hood Canal) and (PNP)')).toEqual(['Edmonds', 'Hood Canal', 'Point No Point']);
        expect(names('Biggs milling (Detwiller Point)')).toEqual(['Detwiller Point']);
        expect(names('Orcas (Camano NB)')).toEqual(['Camano Island']);
        // an unclosed parenthesis ends at the line
        expect(names('southbound (ID Marla Smith\nLater off Camano, Whidbey')).toEqual(['Camano Island', 'Whidbey Island']);
        // With the real lists this reads as Boston Harbor and Marina Island, a misreading older than the credit rule.
        expect(names('Orcas (north of Boston Harbor Marina but on that shore)')).toEqual(['Boston Harbor Marina?']);
        // in parentheses, a ferry and a park after "from"
        const more = placeFinder([at(-122.36, 47.83, 16)('Stamm Overlook Park', 'park'),
            at(-122.495, 47.795, 13)('Kingston', 'ferry_terminal'), at(-122.385, 47.813, 13)('Edmonds', 'ferry_terminal')].map((p) =>
            p.kind === 'park' ? {...p, park: true, shortNames: ['Stamm']} : p), [],
            [{name: 'Kingston', route: 'Edmonds–Kingston', terminals: ['Edmonds', 'Kingston']}]);
        expect(more('seen from (Kingston Ferry)').map(p => p.name)).toEqual(['Edmonds–Kingston ferry']);
        expect(more('Orcas (from Stamm)').map(p => p.name)).toEqual(['Stamm Overlook Park']);
        // a park's own word after its short name is still the park; a capitalised name or a word for another kind of place is not
        expect(more('view from Stamm park').map(p => p.name)).toEqual(['Stamm Overlook Park']);
        expect(more('from Stamm NB').map(p => p.name)).toEqual(['Stamm Overlook Park']);
        expect(more('from Stamm Gate').map(p => p.name)).toEqual([]);
        expect(more('from Stamm point').map(p => p.name)).toEqual(['Stamm point']);
        // square brackets are a place staff gloss
        expect(names('Tillicum Beach [Camano] heading south')).toEqual(['Tillicum Beach?', 'Camano Island']);
    });

    test('an island\'s name is the island, not the ferry terminal that lists it, and two places stay two', () => {
        const island = at(-123.08, 48.53, 11)('San Juan Island', 'island');
        const terminal = {...at(-123.01, 48.535, 13)('Friday Harbor', 'ferry_terminal'), otherNames: ['San Juan Island']};
        const harbor = at(-123.01, 48.54, 13)('Friday Harbor', 'water');
        const find = placeFinder([terminal, island, harbor]);
        expect(find('off San Juan Island, later in Friday Harbor').map(p => [p.name, p.kind])).toEqual([['San Juan Island', 'island'], ['Friday Harbor', 'water']]);
    });

    test('an unknown name later placed joins the entry its place already has', () => {
        const foo = {...at(-122.5, 47.8, 14)('Foo Beach', 'community'), otherNames: ['Foo Beach Community'], community: true};
        const got = placeFinder([foo])('Foo Beach, 12:20. Later off Foo Beach Community, then at Foo Beach.');
        expect(got.map(p => [p.name, p.spans.length])).toEqual([['Foo Beach', 3]]);
    });

    test('an unknown name\'s span starts at its first word', () => {
        const t = 'Off  Foobar Beach heading north';
        const [got] = placeFinder([])(t);
        expect(t.slice(...got!.spans[0]!)).toBe('Foobar Beach');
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
        // PT is Port Townsend in capitals only: "Pt" is short for Point (salish-i1a.3.27)
        const pt = placeFinder([place('Port Townsend', 'town'), place('Whidbey Island', 'island'), place('Point Defiance', 'point')],
            [{abbreviation: 'PT', place: 'Port Townsend', terminal: false}]);
        expect(pt('J pod heading southeast, closer to PT than Whidbey').map(p => `${p.name} ${p.roles}`)).toEqual(['Port Townsend animals', 'Whidbey Island offset']);
        expect(pt('off Pt Defiance, near Pt. Wilson').map(p => p.name)).not.toContain('Port Townsend');
        // in capitals, "PT" before a point's name is that point, and after a time it is Pacific Time
        expect(pt('ORCAS OFF PT DEFIANCE').map(p => p.name)).not.toContain('Port Townsend');
        expect(pt('off PT. Defiance heading north').map(p => p.name)).not.toContain('Port Townsend');
        expect(pt('seen at 3:15 PM PT off Whidbey').map(p => p.name)).toEqual(['Whidbey Island']);
        expect(pt('J pod passing Whidbey at 1pm PT').map(p => p.name)).toEqual(['Whidbey Island']);
        expect(pt('J35 PT side of the inlet').map(p => p.name)).toEqual(['Port Townsend']);
        expect(pt('audible on PT hydrophone, near PT/COUP ferry lanes').map(p => p.name)).toEqual(['Port Townsend']);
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

    test('a crossing named by both its terminals is the route, and a name of two routes needs the other', () => {
        const terminal = (name: string, lon: number, lat: number) => at(lon, lat, 13)(name, 'ferry_terminal');
        const route = (name: string, r: string, terminals: string[]) => ({name, route: r, terminals});
        const find = placeFinder([terminal('Mukilteo Ferry Terminal', -122.304, 47.949), terminal('Clinton', -122.351, 47.975), at(-122.30, 47.94, 12)('Mukilteo', 'town'),
            terminal('Fauntleroy', -122.396, 47.523), terminal('Vashon Island', -122.464, 47.510), terminal('Tahlequah', -122.507, 47.333), terminal('Point Defiance', -122.514, 47.306),
            at(-122.46, 47.43, 10)('Vashon Island', 'island')], [],
            [route('Mukilteo', 'Mukilteo–Clinton', ['Mukilteo Ferry Terminal', 'Clinton']), route('Clinton', 'Mukilteo–Clinton', ['Mukilteo Ferry Terminal', 'Clinton']),
             route('Fauntleroy', 'Fauntleroy–Vashon', ['Fauntleroy', 'Vashon Island']), route('Vashon', 'Fauntleroy–Vashon', ['Fauntleroy', 'Vashon Island']),
             route('Tahlequah', 'Point Defiance–Tahlequah', ['Point Defiance', 'Tahlequah']), route('Vashon', 'Point Defiance–Tahlequah', ['Point Defiance', 'Tahlequah'])]);
        const names = (t: string) => find(t).map(p => p.name);
        // the first terminal is part of the route's mention, not a town of its own
        expect(names('J pod in the Mukilteo/Clinton ferry lanes')).toEqual(['Mukilteo–Clinton ferry']);
        expect(names('Trailing group Mukilteo Clinton ferry traffic lanes')).toEqual(['Mukilteo–Clinton ferry']);
        expect(names('seen from the Clinton to Mukilteo ferry')).toEqual(['Mukilteo–Clinton ferry']);
        expect(names('off Mukilteo, near the Clinton ferry')).toEqual(['Mukilteo', 'Mukilteo–Clinton ferry']);
        // Vashon has a crossing at each end: alone it names neither, so it is the island
        expect(names('passing Vashon ferry lane westbound')).toEqual(['Vashon Island']);
        expect(names('crossing the Vashon-Fauntleroy ferry lane')).toEqual(['Fauntleroy–Vashon ferry']);
        expect(names('just past Fauntleroy/Vashon ferry lanes')).toEqual(['Fauntleroy–Vashon ferry']);
        expect(names('off the Tahlequah/Vashon ferry')).toEqual(['Point Defiance–Tahlequah ferry']);
        expect(names('the Tahlequah ferry')).toEqual(['Point Defiance–Tahlequah ferry']);
    });

    test("a boat's own name is its route without 'ferry', but not the salmon", () => {
        const terminal = (name: string, lon: number, lat: number) => at(lon, lat, 13)(name, 'ferry_terminal');
        const route = (name: string, boat = false) => ({name, route: 'Port Angeles–Victoria', terminals: ['Port Angeles', 'Victoria'], ...(boat ? {boat} : {})});
        const find = placeFinder([terminal('Port Angeles', -123.431, 48.122), terminal('Victoria', -123.372, 48.422), at(-123.43, 48.11, 12)('Port Angeles', 'town')], [],
            [route('Port Angeles'), route('Coho', true), route('Black Ball', true), {name: 'Orcas', route: 'Anacortes–Orcas', terminals: ['Anacortes', 'Orcas Island']}]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('Two small orcas seen from Coho heading north')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('While on the Coho')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('SEEN FROM COHO')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('SEEN FROM COHO HEADING NORTH')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('seen from Coho NB')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('seen from Coho Heading north')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('off Coho point')).toEqual(['Coho point?']);
        expect(names('off Coho-Point')).not.toContain('Port Angeles–Victoria ferry');
        expect(names('OFF COHO POINT')).toEqual([]); // not the boat; a name in capitals the finder doesn't know is not read
        expect(names('visible from Black Ball ferry')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('off the Port Angeles ferry')).toEqual(['Port Angeles–Victoria ferry']);
        expect(names('feeding on coho off Port Angeles')).toEqual(['Port Angeles']);
        expect(names('chasing Coho salmon off Port Angeles')).toEqual(['Port Angeles']);
        expect(names('the Coho run is late')).toEqual([]);
        expect(names('chasing Coho Salmon off Port Angeles')).toEqual(['Port Angeles']);
        expect(names('off Coho Point')).toEqual(['Coho Point?']);
        expect(find('seen from Coho/Black Ball ferry').map(p => p.spans)).toEqual([[[10, 31]]]);
        // a terminal's name is no boat's, even where it names no place by itself
        expect(names('Orcas seen heading north')).toEqual([]);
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
        // and whichever of the two the lists give first
        expect(placeFinder([south, north])('Stuart Island, then Boundary Stuart')).toHaveLength(1);
    });

    test('a town named for the island it stands on gives way to the island, but not a city or a water', () => {
        const find = placeFinder([at(-122.461, 47.448)('Vashon', 'town'), at(-122.479, 47.421)('Vashon Island', 'island'),
            at(-123.12, 49.28)('Vancouver', 'city'), at(-125, 49.6)('Vancouver Island', 'island'),
            at(-122.95, 47.17)('Squaxin Passage', 'water'), at(-122.92, 47.18)('Squaxin Island', 'island')]);
        const kinds = (t: string) => find(t).map(p => `${p.name} ${p.kind}`);
        expect(kinds('Biggs close to Vashon shore')).toEqual(['Vashon Island island']);
        expect(kinds('a whale near Vancouver, BC')).toEqual(['Vancouver city']);
        expect(kinds('orcas in Squaxin')).toEqual(['Squaxin Passage water']);
        // the island the town stands on, though another of the name comes first in the lists
        const twice = placeFinder([at(-122.461, 47.448)('Vashon', 'town'), at(-125, 50)('Vashon Island', 'island'), at(-122.479, 47.421)('Vashon Island', 'island')]);
        expect(twice('close to Vashon shore')[0]!.lon).toBe(-122.479);
    });

    test('"Narrows" alone is The Narrows, but not in a longer name', () => {
        const find = placeFinder([at(-122.539, 47.291)('The Narrows', 'water'), at(-122.44, 47.25)('Tacoma', 'city'),
            {...at(-122.564, 47.27)('Narrows Park', 'park'), park: true, shortNames: ['Narrows']}]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('slowly SE bound into Narrows')).toEqual(['The Narrows']);
        expect(names('Into Narrows now, slowly')).toEqual(['The Narrows']);
        expect(names('southbound under the Narrows bridge')).toEqual(['The Narrows']);
        expect(names('SB towards Tacoma Narrows')).toEqual(['Tacoma Narrows?']);
        expect(names('eastbound into Port Washington Narrows')).toEqual(['Port Washington Narrows?']);
    });

    test('a misspelled name reads as the first of its places, as the name itself does', () => {
        const terminal = at(-122.68, 48.57, 13)('Lopez Island', 'ferry_terminal'), island = at(-122.88, 48.5, 12)('Lopez Island', 'island');
        const find = placeFinder([terminal, island]);
        expect(find('off Lopez Island')[0]!.kind).toBe('island');
        expect(find('off Lopezz Island')[0]!.kind).toBe('island');
    });

    test('a ferry route needs two terminals it can find', () => {
        const find = placeFinder([at(-122.5, 47.8)('Kingston', 'ferry_terminal')], [], [{name: 'Kingston', route: 'Nowhere', terminals: []}]);
        expect(find('the Kingston ferry').map(p => p.name)).toEqual(['Kingston']);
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

    test('a listed name made only of words that say where on a place is not read as one', () => {
        const place = at(-123, 48.4);
        const find = placeFinder([place('South End', 'water'), place('Middle Channel', 'water'), place('Fox Island', 'island'),
            place('East Passage', 'water'), place('West Point', 'point')]);
        const names = (t: string) => find(t).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('coming up on the south end of fox island mid channel')).toEqual(['Fox Island']);
        expect(names('spread across middle channel')).toEqual([]);
        // Capitalised, it is a name we don't know, as "Mid Channel" is, and not the listed water.
        expect(names('Northbound in Middle Channel')).toEqual(['Middle Channel?']);
        expect(names('East Passage, heading to West Point')).toEqual(['East Passage', 'West Point']);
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

describe('roleAt', () => {
    // the role of the place written in [brackets], which are taken out before the rule reads the text
    const role = (written: string) => {
        const start = written.indexOf('['), end = written.indexOf(']') - 1;
        return roleAt(written.replace(/[[\]]/g, ''), start, end);
    };
    test('where the animals were, when nothing says otherwise', () => {
        expect(['Orcas off [Kingston]', 'northbound passing [Kingston]', 'Biggs in [Port Susan]', 'NB into [Port Susan]', '[Whidbey] side of mid channel'].map(role))
            .toEqual(['animals', 'animals', 'animals', 'animals', 'animals']);
    });
    test('where they were heading', () => {
        expect(['southbound toward [Kingston]', 'heading into [Port Susan]', 'approaching [Kingston]', 'moving north to [Whidbey] side'].map(role))
            .toEqual(['destination', 'destination', 'destination', 'destination']);
        // but not where they are close to on the way
        expect(role('moving south close to the [Harstine] shore')).toBe('animals');
    });
    test('where they came from, and where the observer was', () => {
        expect(['southbound out of [Penn Cove]', 'headed south from [Hunter Point] into Eld Inlet', 'seen traveling NW from [Hat]'].map(role))
            .toEqual(['origin', 'origin', 'origin']);
        expect(['viewed and filmed from [Carkeek]', 'audible on [Bush Point] hydrophone', 'From [Green Point], beyond midchannel', 'passed near us on [Salmon Beach]'].map(role))
            .toEqual(['observer', 'observer', 'observer', 'observer']);
    });
    test('a place measured from, and the ends of a spread', () => {
        expect(role('Orcas 1 km from [Kingston]')).toBe('offset');
        expect(['N of [Clinton]', 'N. of [Clinton]', '3-4 miles north of [Langley]', '1/2 mile SE [Yeomalt Pt]'].map(role)).toEqual(['offset', 'offset', 'offset', 'offset']);
        expect(role('seen from ([Carkeek])')).toBe('observer');
        expect(role('calls heard on the hydrophone at [Bush Point]')).toBe('observer');
        expect(role('From [Kingston] heading south, mid channel')).toBe('origin');
        expect(role('off [Bush Point]\nhydrophones are quiet')).toBe('animals');
        expect(['spread from Clinton to [Hat Island]', 'spread S [Bainbridge] to south of Blake'].map(role)).toEqual(['extent', 'extent']);
        // the place a position is compared with is not where the animals were (salish-i1a.3.27)
        expect(['J pod heading southeast, closer to PT than [Whidbey]', 'Orcas nearer Edmonds than the [Kingston] side', 'Camano side rather than [Whidbey]', 'heading to Narrows vs [Carr]', 'heading to Narrows vs. [Carr]',
            'Orcas spread out closer to PT than [Whidbey]', 'closer to PT than to [Whidbey]', 'closer to PT than off [Whidbey]',
            'heading to Narrows VS. [Carr]'].map(role))
            .toEqual(['offset', 'offset', 'offset', 'offset', 'offset', 'offset', 'offset', 'offset', 'offset']);
        // only "closer" and "nearer" compare places so: this compares speeds
        expect(role('Js moving more slowly than at [Point No Point]')).toBe('animals');
        // but the place before "than" is, and "than" in other senses compares nothing
        expect(['J pod closer to [Whidbey] than the mark', 'more than 5 orcas off [Whidbey]', 'less than 3 miles from shore at [Whidbey]'].map(role))
            .toEqual(['animals', 'animals', 'animals']);
        // a spread with no ends named leaves the place where the animals were
        expect(role('slightly spread NB past [Maxwelton]')).toBe('animals');
        expect(role('spread from Clinton to Hat Island passing [Sandy Point]')).toBe('animals');
    });
    test('the last cue before the place wins: towards one place, then in another', () => {
        expect(role('heading towards Possession, now in [Port Susan]')).toBe('animals');
        expect(role('2 orcas heading northbound towards Bangor out from [Hazel Point]')).toBe('origin');
    });
});

describe('pairsBetween', () => {
    const place = at(-122.5, 47.9);
    const find = placeFinder([place('Point No Point', 'point'), place('Whidbey Island', 'island'), place('Camano Head', 'point'), place('Hat Island', 'island'),
        place('Kingston', 'town'), place('Edmonds', 'town'), place('Tolmie State Park', 'park'), place('Johnson Point', 'point'), place('McNeil Island', 'island'), place('Fox Island', 'island')]);
    const pairs = (t: string) => pairsBetween(t, find(t)).map(p => [p.a.name, p.b.name]);

    test('two places the animals were between, or a spread was between', () => {
        expect(pairs('T99s southeast-bound between Point No Point and South Whidbey')).toEqual([['Point No Point', 'Whidbey Island']]);
        expect(pairs('K pod SB mid channel between Kingston & Edmonds')).toEqual([['Kingston', 'Edmonds']]);
        expect(pairs('Grays spread between Camano Head and Hat Island')).toEqual([['Camano Head', 'Hat Island']]);
        // the finder reads "Tolmie" alone; the rest of the name comes before "and"
        expect(pairs('seen between Tolmie state Park and Johnsons point')).toEqual([['Tolmie State Park', 'Johnson Point']]);
    });

    test('not a heading between two places, nor two places without "between"', () => {
        expect(pairs('looking like could head between Mcneil and Fox island')).toEqual([]);
        expect(pairs('J pod off Kingston and Edmonds')).toEqual([]);
        expect(pairs('between 12:38 and 12:51 off Kingston')).toEqual([]);
        expect(pairs('between Kingston, then north to Edmonds')).toEqual([]);
        expect(pairs('Js seen between 3-4pm off Kingston and Edmonds')).toEqual([]);
        // one "between" makes one pair
        expect(pairs('Ts between Kingston and Edmonds and later off Point No Point')).toEqual([['Kingston', 'Edmonds']]);
    });
});
