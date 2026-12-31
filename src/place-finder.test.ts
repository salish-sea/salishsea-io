/**
 * The place finder against the gold set's hand-read `places` labels (decision 102, salish-quqf.8
 * step 1a): which labels it finds as a listed place, which only as a name no list holds, which it
 * misses, and what it finds that no label names. Like src/sighting-text.test.ts, the lists below
 * are what it does today, so a change to the finder shows here as a change to them, reviewed in
 * its pull request. The labels are the truth; the lists are not targets.
 *
 * The finder is src/place-finder.ts, with the lists src/finder-lists.ts combines; its rules are tested on made-up places in
 * src/place-finder.rules.test.ts.
 *
 * The place lists and water regions come from the basemap, fetched once and cached
 * (scripts/gold/place-lists.ts).
 */

import { describe, expect, test } from 'vitest';
import { loadGold } from '../scripts/gold/gold.ts';
import { loadFinder, loadOutlines, loadRegions } from '../scripts/gold/place-lists.ts';
import { byRole, loadStaffPoints, margins, outlines, scoreRows, summarise } from '../scripts/gold/staff-points-score.ts';
import { readFileSync } from 'node:fs';
import { roleAt } from './place-finder.ts';

type Found = {name: string, kind?: string, unknown?: boolean};

/**
 * Labels that say where on the water rather than name a place: a side of a channel, the shore, a
 * buoy without a name a list could hold. The finder isn't meant to find them; they are counted
 * apart so a miss of a named place stands out.
 */
const PHRASES = new Set(['close to shore', 'ferry lanes', 'W of mid channel', 'west side of channel', 'mid channel', 'W of mid',
    'ferry dock', 'green buoy', 'jetty', 'buoy line', 'WSF',
    // and in the 200 drawn Orca Network reports
    'along shoreline', 'inside buoys', '800 yds offshore', 'mid channel to east of', 'mid channel to east', 'midchannel', 'east of midchannel',
    'across inlet', 'channel buoy', 'mid-channel', 'inshore', 'very close to shore', 'midchannel to east of channel']);

const words = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Whether a found place is the one a label names: the found name's words run inside the label's
 * ("Langley" in "Sandy Point, Langley", "Anacortes" in "Anacortes terminal"), or the label's
 * words begin the found name ("Kopachuck" for Kopachuck State Park), or the found name's words but
 * its last, two or more of them, begin the label ("Lime Kiln" of Lime Kiln Point in "Lime Kiln webcam").
 */
const OTHER_PLACE = /^(?:state|county|park|beach|point|bay|harbor|harbour|head|spit|marina|lighthouse|terminal)\b/;

function names(label: string, found: Found): boolean {
    // a found name without its "The": The Narrows for "Narrows bridge"
    const [l, f] = [` ${words(label)} `, ` ${words(found.name).replace(/^the /, '')} `];
    // or the found name without its word for a kind of place begins the label: Lime Kiln Point for "Lime Kiln webcam"
    const stem = words(found.name).split(' ').slice(0, -1).join(' ');
    // (one word will do for an island, "Vashon shore" being Vashon Island's, unless the next word
    // names another place: "Camano state park" is not Camano Island)
    const islandStem = found.kind === 'island' && l.startsWith(` ${stem} `) && !OTHER_PLACE.test(l.slice(stem.length + 2));
    return l.includes(f) || f.startsWith(l) || (stem.includes(' ') && l.startsWith(` ${stem} `)) || islandStem;
}

const outcome = () => ({listed: [] as string[], unknown: [] as string[], missed: [] as string[], phrases: [] as string[], extra: [] as string[]});

/** Each label by what the finder did with it, and each place it found that no label names, as "row: name". */
function scoreLabels(find: (text: string) => Found[], rows: readonly {id: number, text: string, places: readonly string[]}[]) {
    const out = outcome();
    for (const row of rows) {
        const found = find(row.text);
        for (const label of row.places) {
            const at = found.filter(f => names(label, f));
            const where = PHRASES.has(label) ? (at.length ? 'extra' : 'phrases')
                : at.some(f => !f.unknown) ? 'listed' : at.length ? 'unknown' : 'missed';
            if (where !== 'extra') out[where].push(`${row.id}: ${label}`);
        }
        for (const f of found)
            if (!row.places.some(label => !PHRASES.has(label) && names(label, f))) out.extra.push(`${row.id}: ${f.unknown ? '?' : ''}${f.name}`);
    }
    return out;
}

/**
 * What the finder does today. The 45 labelled rows hold 60 labels: 15 position phrases
 * and 45 named places, of which it finds 31 as a listed place, 8 only as a name it can't place,
 * and misses 6 (Sitka and Humboldt are outside the lists' area); "Lime Kiln", which it missed
 * twice, is found since Peter confirmed it as a short form (data/abbreviations.tsv, 2026-11-30). The match is
 * loose: Hood Canal Bridge counts as found because the finder found Hood Canal, the water.
 * Its only finds that no label names are "Point Blue Lighthouse" in "From Point Blue Lighthouse
 * Observer", which the labels don't count as a place; observers' names in the credits, which it
 * once read as places (Smith Island for "(Joe Smith)"), are no longer read.
 */
const TODAY = {
    listed: [
        '9: Olele Point',
        '18: Oakland Bay',
        '23: Dyes Inlet',
        '24: Glendale',
        '30: Victor',
        '32: Anacortes terminal',
        '37: Holmes Harbor',
        '39: Edmonds',
        '53: Andrews Bay hydrophone',
        '70: Kopachuck',
        '79: Andrews Bay',
        '79: Lime Kiln',
        '81: Orcas Island',
        '81: Deer Harbor',
        '91: West Point lighthouse',
        '94: Lime Kiln',
        '95: Port Susan',
        '99: Hood Canal Bridge',
        '100: Skunk Bay webcam',
        '108: Polnell Point',
        '125: Alki Point',
        '126: Vashon ferry dock',
        '136: Vancouver, BC',
        '137: Sandy Point, Langley',
        '157: Tacoma shoreline',
        '161: Tacoma shoreline',
        '162: Vashon shore',
        '169: Bellingham Cruise Terminal',
        '169: Fairhaven',
        '181: Meadow Point',
        '187: Mabana boat launch',
        '188: Wing Point',
        '197: Lagoon Point',
    ],
    unknown: [
        '4: Blakely Rocks',
        '81: Jones Island',
        '83: North Beach',
        '117: Purdy Spit',
        '126: Owen Beach',
        '183: Centerville Beach',
    ],
    missed: [
        '25: Kayu Kayu',
        '77: Thea Foss Waterway',
        '123: Sitka',
        '181: Shilshole breakwater',
        '183: Humboldt',
        '185: tango buoy',
    ],
    phrases: [
        '13: close to shore',
        '24: ferry lanes',
        '36: WSF',
        '70: W of mid channel',
        '91: west side of channel',
        '94: close to shore',
        '126: ferry dock',
        '144: mid channel',
        '162: W of mid',
        '181: green buoy',
        '183: jetty',
        '189: buoy line',
        '196: mid channel',
        '199: mid channel',
        '200: W of mid',
    ],
    extra: [
        '102: ?Point Blue Lighthouse',
        '103: ?Point Blue Lighthouse',
        '107: ?Point Blue Lighthouse',
        '109: ?Point Blue Lighthouse',
        '110: ?Point Blue Lighthouse',
        '111: ?Point Blue Lighthouse',
        '114: ?Point Blue Lighthouse',
        '115: ?Point Blue Lighthouse',
        '133: ?Point Blue Lighthouse',
        '134: ?Point Blue Lighthouse',
        '135: ?Point Blue Lighthouse',
    ],
};

describe('finding places in sighting text', () => {
    test('which gold labels it finds, misses, or finds only as a name, and what else it finds', async () => {
        expect(scoreLabels(await loadFinder(), loadGold().map(r => ({id: r.row, text: r.text, places: r.places})))).toEqual(TODAY);
    }, 60_000);

    test('"GG beach" is Golden Gardens, and "GG" alone is nothing (data/abbreviations.tsv)', async () => {
        const find = await loadFinder();
        const names = (text: string) => find(text).map(p => p.name + (p.unknown ? '?' : ''));
        expect(names('Orcas heading north off GG beach')).toEqual(['Golden Gardens Park']);
        // Maplify's reports write "GG" for the Golden Gate Bridge and for gray whales.
        expect(names('whales swimming directly under GG Bridge')).toEqual([]);
    }, 60_000);
});

/**
 * The same finder against the points Orca Network's staff placed their reports at
 * (scripts/read-path/fixtures/staff-points/README.md). A report's reading is the first place the
 * text names where the animals were, by roleAt() (salish-i1a.3.13), or failing that the first
 * place it names: "southbound toward Point No Point" is read as Point No Point, a destination.
 * By the kind of that place, and again by its role: how many reports, the median distance from
 * the staff's point in km, and the share within 1 km and 5 km (2.5 km and 5 km by role). A water is measured to the edge of
 * its region, an island to its outline (basemap 2026.11.5, salish-sea/basemap#58) and a town with a
 * waterfront to its waterfront (2026.12.1: nine towns and Magnolia, decision 131), anything else to
 * its listed point (a ferry route to the middle of its terminals, not its route); an island's median was 6.3 km to its point, and a town's 4.1 km and a city's 6.7
 * km before their waterfronts. Observers' names in parentheses are not
 * read as places; when the set was drawn, 1,152 reports were more than 20 km off, 991 of them for that.
 * Most of the 89 left are a namesake far away (Sandy Point) or an ordinary word read as a place
 * ("Young humpback", "Current direction"). Three in four
 * readings of where the animals were are within 2.5 km of the staff's point, half of destinations
 * and a third of observers' spots. The staff read the same words, so given only a destination
 * they likely placed the point near it, and these shares overstate how close a destination is.
 */
const STAFF_TODAY = {
    placed: 1841,
    farOver20Km: 89,
    byKind: [
        {kind: 'water', reports: 565, medianKm: 0.3, within1: 0.64, within5: 0.91},
        {kind: 'island', reports: 419, medianKm: 1.3, within1: 0.41, within5: 0.91},
        {kind: 'point', reports: 367, medianKm: 1.9, within1: 0.25, within5: 0.82},
        {kind: 'community', reports: 125, medianKm: 2.1, within1: 0.26, within5: 0.82},
        {kind: 'town', reports: 105, medianKm: 2.5, within1: 0.21, within5: 0.79},
        {kind: 'park', reports: 70, medianKm: 1.6, within1: 0.31, within5: 0.86},
        {kind: 'village', reports: 52, medianKm: 2.6, within1: 0.27, within5: 0.67},
        {kind: 'city', reports: 36, medianKm: 2.8, within1: 0.28, within5: 0.64},
        {kind: 'ferry route', reports: 33, medianKm: 2.4, within1: 0.18, within5: 0.73},
        {kind: 'ferry_terminal', reports: 31, medianKm: 1.3, within1: 0.45, within5: 0.9},
        {kind: 'nature_reserve', reports: 22, medianKm: 2.9, within1: 0.05, within5: 0.77},
        {kind: 'bay', reports: 14, medianKm: 2.6, within1: 0.21, within5: 1},
        {kind: 'neighbourhood', reports: 2, medianKm: 1.6, within1: 0.5, within5: 1},
    ],
    byRole: [
        {role: 'animals', reports: 998, medianKm: 0.9, within2_5: 0.78, within5: 0.89},
        {role: 'destination', reports: 474, medianKm: 2, within2_5: 0.59, within5: 0.82},
        {role: 'offset', reports: 141, medianKm: 1.6, within2_5: 0.67, within5: 0.87},
        {role: 'origin', reports: 88, medianKm: 0.9, within2_5: 0.73, within5: 0.83},
        {role: 'observer', reports: 78, medianKm: 3.2, within2_5: 0.38, within5: 0.74},
        {role: 'extent', reports: 62, medianKm: 2.6, within2_5: 0.45, within5: 0.77},
    ],
};

/**
 * The margin each kind of place would need (salish-quqf.8, step 4; margins() in
 * scripts/gold/staff-points-score.ts): chosen so nine in ten of the even years' staff points fall
 * within it, then the share of the odd years' that do (`within`), the share within 2.5 km, the
 * margin salish-i1a.3.18 assumed (`within2_5`), and how many of the odd years' are more than 20 km
 * off, mostly misreadings. An island counts when it is measured to its outline, and only readings
 * of where the animals were count (salish-i1a.3.13), and a town with a waterfront counts measured
 * to it (decision 131). Nine in ten needs 4 km for an island, 4.5 km for a water and 5.5 km for a
 * town, of which only some have waterfronts yet; 2.5 km holds 85% of islands, 82% of headlands, 85%
 * of waters and 53% of towns (32% before their waterfronts). A headland's margin of 105.5 km is
 * the misreadings among the even years' 102 (Prospect Point, Carlson Point): with destinations
 * left out, more than one in ten of what is left is a misreading, so a margin chosen on so few
 * readings measures the finder's errors more than the staff's offset.
 */
const MARGINS_TODAY = [
    {kind: 'water', chosenOn: 196, marginKm: 4.5, testedOn: 110, within: 0.93, within2_5: 0.85, over20: 4},
    {kind: 'island', chosenOn: 196, marginKm: 4, testedOn: 89, within: 0.91, within2_5: 0.85, over20: 1},
    {kind: 'point', chosenOn: 111, marginKm: 105.5, testedOn: 62, within: 0.97, within2_5: 0.82, over20: 4},
    {kind: 'town', chosenOn: 37, marginKm: 5.5, testedOn: 18, within: 0.94, within2_5: 0.56, over20: 0},
    {kind: 'community', chosenOn: 38, marginKm: 5, testedOn: 17, within: 1, within2_5: 0.65, over20: 0},
    {kind: 'park', chosenOn: 20, marginKm: 2, testedOn: 13, within: 0.38, within2_5: 0.77, over20: 0},
    {kind: 'city', chosenOn: 17, marginKm: 6.5, testedOn: 3, within: 0.67, within2_5: 0.67, over20: 1},
    {kind: 'village', chosenOn: 17, marginKm: 283.5, testedOn: 3, within: 1, within2_5: 0.67, over20: 0},
    {kind: 'ferry route', chosenOn: 7, marginKm: 5, testedOn: 7, within: 0.57, within2_5: 0.43, over20: 0},
    {kind: 'ferry_terminal', chosenOn: 9, marginKm: 7, testedOn: 4, within: 1, within2_5: 0.75, over20: 0},
    {kind: 'nature_reserve', chosenOn: 9, marginKm: 5, testedOn: 0, within: NaN, within2_5: NaN, over20: 0},
    // Magnolia, a neighbourhood from basemap 2026.12.1
    {kind: 'neighbourhood', chosenOn: 2, marginKm: 2.5, testedOn: 0, within: NaN, within2_5: NaN, over20: 0},
    // Andrews Bay: its other 13 reports name the hydrophone there, an observer's place
    {kind: 'bay', chosenOn: 1, marginKm: 2.5, testedOn: 0, within: NaN, within2_5: NaN, over20: 0},
];

describe('placing Orca Network reports', () => {
    test('how far the places it reads are from the staff\'s points', async () => {
        const list = await loadOutlines(null);
        const scored = scoreRows(await loadFinder(), await loadRegions(), loadStaffPoints(), list ? outlines(list) : undefined);
        expect({placed: scored.length, farOver20Km: scored.filter(s => s.km > 20).length, byKind: summarise(scored), byRole: byRole(scored)}).toEqual(STAFF_TODAY);
        expect(margins(scored)).toEqual(MARGINS_TODAY);
    }, 120_000);
});

/**
 * The finder against the places a person read in the 200 drawn Orca Network reports, by Maplify
 * id, scored as the gold set's labels are above. 41 reports hold 49 labels: 19 position phrases
 * and 30 named places, of which it finds 20 as a listed place, 4 only as a name it can't place
 * (Agate Pass and Tillicum Beach among them) and misses 6. Its two finds that no
 * label names are Smith Island for "[Marla Smith]", a credit in square brackets, which are not
 * taken as credits because staff put places in them, and Camano Island, its reading of "Camano
 * state park", which it misses.
 */
const DRAWN_TODAY = {
    listed: [
        '151034: Narrows bridge',
        '152176: West Point',
        '153798: Duwamish Head',
        '157534: eastern side of Holmes Harbor',
        '179925: possession sound',
        '181531: Mukilteo Lighthouse',
        '181531: Everett',
        '185533: Duwamish Head',
        '187894: Upright Channel',
        '195184: Lions Park',
        '204136: Clinton',
        '206541: west side of Case Inlet',
        '208827: Doe Bay Resort',
        '209121: Eld Inlet',
        '213459: Lime Kiln webcam',
        '216681: Carr Inlet',
        '239916: Skunk Bay cam',
        '263386: Point Evans',
        '263703: Bainbridge',
        '263726: Golden Gardens',
    ],
    unknown: [
        '179903: Tillicum Beach',
        '224132: Agate Pass',
        '239672: Sunset Bay hydrophone',
        '254615: Moran Beach County Park',
    ],
    missed: [
        '152663: Camano state park',
        '175482: gulf islands',
        '179925: muk-mid channel',
        '179925: whidbey-midchannel',
        '182620: Pt D terminal',
        '263703: mid Shilshoe',
    ],
    phrases: [
        '149614: along shoreline',
        '149652: inside buoys',
        '150977: 800 yds offshore',
        '152176: mid channel to east of',
        '152740: mid channel to east',
        '157534: close to shore',
        '157621: midchannel',
        '157870: east of midchannel',
        '159415: close to shore',
        '161548: across inlet',
        '161795: channel buoy',
        '179903: mid-channel',
        '180620: close to shore',
        '181548: close to shore',
        '185167: inshore',
        '213152: ferry lanes',
        '228496: very close to shore',
        '263445: mid channel',
        '263703: midchannel to east of channel',
    ],
    extra: [
        '152663: Camano Island',
        '154643: Smith Island',
    ],
};

describe('finding places in the drawn Orca Network reports', () => {
    test('which labels it finds, misses, or finds only as a name, and what else it finds', async () => {
        const rows = loadStaffPoints().filter(r => r.drawn).map(r => ({id: r.maplify_id, text: r.text, places: r.places!}));
        expect(scoreLabels(await loadFinder(), rows)).toEqual(DRAWN_TODAY);
    }, 60_000);
});

describe('where the finder says each place is mentioned', () => {
    test('on every fixture text, each mention is in the text, in order, and no two places share text', async () => {
        const find = await loadFinder();
        const texts = [...loadGold().map(r => r.text), ...loadStaffPoints().map(r => r.text)];
        const bad: string[] = [];
        for (const text of texts) {
            const got = find(text);
            for (const p of got) {
                for (const [a, b] of p.spans) if (!(0 <= a && a < b && b <= text.length)) bad.push(`${p.name} [${a}, ${b}) outside: ${text}`);
                if (p.spans.some((s, i) => i > 0 && s[0] < p.spans[i - 1]![0])) bad.push(`${p.name}'s mentions out of order: ${text}`);
            }
            if (got.some((p, i) => i > 0 && p.spans[0]![0] < got[i - 1]!.spans[0]![0])) bad.push(`places out of text order: ${text}`);
            const all = got.flatMap(p => p.spans.map(s => ({p: p.name, s}))).sort((x, y) => x.s[0] - y.s[0]);
            for (let i = 1; i < all.length; i++)
                if (all[i]!.s[0] < all[i - 1]!.s[1]) bad.push(`${all[i - 1]!.p} and ${all[i]!.p} overlap: ${text}`);
            // one entry per place: a route by its route, a listed place by the place it gives
            const ids = got.filter(p => !p.unknown).map(p => p.route ?? p.places?.[0]);
            if (new Set(ids).size !== ids.length) bad.push(`a place twice: ${text}`);
        }
        expect(bad).toEqual([]);
    }, 120_000);
});

/**
 * The role roleAt() gives each hand-labelled mention in scripts/read-path/fixtures/place-roles/:
 * where the animals were, where they were heading, where they came from, where the observer, a
 * webcam or a hydrophone was, a place a direction or distance is measured from, or one end of a
 * spread group. Mentions labelled as no place or as a place in another role (the ferry the observer
 * rode) are left out. The rule was written from the first 200, with two "closer to X than Y" mentions added on
 * 2026-12-02 (salish-i1a.3.27; see the fixtures' README), and tested on 100 drawn after it, by the
 * `set` of each mention; it gets 193 of 199 and 94 of 99 (93 before a fix a review found, for a
 * spread's place the animals were passing, which also corrected one tested on). Each mention it gets wrong, as
 * "row: label→rule".
 */
const ROLES_TODAY = {
    'written from': {right: 193, of: 199},
    'tested on': {right: 94, of: 99},
    wrong: [
        '0: observer→animals', '10: destination→animals', '11: extent→destination', '108: observer→animals', '115: animals→destination', '160: destination→animals', '244: observer→origin', '264: animals→destination', '278: destination→animals', '286: destination→animals', '294: animals→destination',
    ],
};

describe('the role of each place a report names', () => {
    test('against the hand-labelled mentions', () => {
        type Mention = {text: string, start: number, end: number, role: string, set: string};
        const rows = JSON.parse(readFileSync(new URL('../scripts/read-path/fixtures/place-roles/mentions.json', import.meta.url), 'utf8')) as Mention[];
        const got: Record<string, {right: number, of: number}> = {};
        const wrong: string[] = [];
        rows.forEach((r, i) => {
            if (r.role === 'not_a_place' || r.role === 'other') return;
            const role = roleAt(r.text, r.start, r.end);
            const set = got[r.set] ??= {right: 0, of: 0};
            set.of++;
            if (role === r.role) set.right++;
            else wrong.push(`${i}: ${r.role}→${role}`);
        });
        expect({...got, wrong}).toEqual(ROLES_TODAY);
    });
});
