/**
 * The place finder against the gold set's hand-read `places` labels (decision 102, salish-quqf.8
 * step 1a): which labels it finds as a listed place, which only as a name no list holds, which it
 * misses, and what it finds that no label names. Like src/sighting-text.test.ts, the lists below
 * are what it does today, so a change to the finder shows here as a change to them, reviewed in
 * its pull request. The labels are the truth; the lists are not targets.
 *
 * The finder is src/place-finder.ts, with the lists the Facebook demo's loader reads
 * (tools/facebook-demo/places.mjs); its rules are tested on made-up places in
 * src/place-finder.rules.test.ts.
 *
 * The place lists and water regions come from the basemap, fetched once and cached
 * (scripts/gold/place-lists.ts).
 */

import { describe, expect, test } from 'vitest';
import { loadGold } from '../scripts/gold/gold.ts';
import { loadFinder, loadOutlines, loadRegions } from '../scripts/gold/place-lists.ts';
import { loadStaffPoints, margins, outlines, scoreRows, summarise } from '../scripts/gold/staff-points-score.ts';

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
});

/**
 * The same finder against the points Orca Network's staff placed their reports at
 * (scripts/read-path/fixtures/staff-points/README.md): by the kind of the first place it reads,
 * how many reports, the median distance from the staff's point in km, and the share within 1 km
 * and 5 km, the first place being the first the text mentions. A water is measured to the edge of
 * its region and an island to its outline (basemap 2026.11.5, salish-sea/basemap#58), anything else
 * to its listed point; an island's median was 6.3 km to its point. Observers' names in parentheses are not
 * read as places; when the set was drawn, 1,152 reports were more than 20 km off, 991 of them for that.
 * Most of the 106 left are a namesake far away (Sandy Point) or an ordinary word read as a place
 * ("Young humpback", "Current direction").
 */
const STAFF_TODAY = {
    placed: 1794,
    farOver20Km: 106,
    byKind: [
        {kind: 'water', reports: 563, medianKm: 0.4, within1: 0.58, within5: 0.87},
        {kind: 'island', reports: 393, medianKm: 1.3, within1: 0.41, within5: 0.9},
        {kind: 'point', reports: 347, medianKm: 2, within1: 0.24, within5: 0.81},
        {kind: 'community', reports: 120, medianKm: 2.1, within1: 0.23, within5: 0.82},
        {kind: 'town', reports: 112, medianKm: 4, within1: 0.09, within5: 0.65},
        {kind: 'park', reports: 77, medianKm: 1.9, within1: 0.3, within5: 0.83},
        {kind: 'village', reports: 55, medianKm: 2.8, within1: 0.13, within5: 0.67},
        {kind: 'city', reports: 36, medianKm: 7.2, within1: 0.03, within5: 0.31},
        {kind: 'ferry_terminal', reports: 32, medianKm: 1.3, within1: 0.44, within5: 0.91},
        {kind: 'nature_reserve', reports: 28, medianKm: 2.6, within1: 0.04, within5: 0.82},
        {kind: 'ferry route', reports: 17, medianKm: 3.8, within1: 0.06, within5: 0.65},
        {kind: 'bay', reports: 14, medianKm: 2.6, within1: 0.21, within5: 1},
    ],
};

/**
 * The margin each kind of place would need (salish-quqf.8, step 4; margins() in
 * scripts/gold/staff-points-score.ts): chosen so nine in ten of the even years' staff points fall
 * within it, then the share of the odd years' that do (`within`), the share within 2.5 km, the
 * margin salish-i1a.3.18 assumed (`within2_5`), and how many of the odd years' are more than 20 km
 * off, mostly misreadings. An island counts when it is measured to its outline. Nine in ten needs
 * 4.5 km for an island, 6.5 km for a water, 8.5 km for a town and 12 km for a headland; 2.5 km
 * holds 81% of islands, 72% of waters, 62% of headlands and 38% of towns.
 */
const MARGINS_TODAY = [
    {kind: 'water', chosenOn: 354, marginKm: 6.5, testedOn: 209, within: 0.89, within2_5: 0.72, over20: 16},
    {kind: 'island', chosenOn: 244, marginKm: 4.5, testedOn: 138, within: 0.92, within2_5: 0.81, over20: 1},
    {kind: 'point', chosenOn: 224, marginKm: 12, testedOn: 123, within: 0.92, within2_5: 0.63, over20: 9},
    {kind: 'community', chosenOn: 79, marginKm: 6.5, testedOn: 41, within: 0.83, within2_5: 0.56, over20: 1},
    {kind: 'town', chosenOn: 70, marginKm: 8.5, testedOn: 42, within: 0.93, within2_5: 0.38, over20: 0},
    {kind: 'park', chosenOn: 51, marginKm: 7.5, testedOn: 26, within: 0.92, within2_5: 0.65, over20: 0},
    {kind: 'village', chosenOn: 43, marginKm: 111.5, testedOn: 12, within: 1, within2_5: 0.42, over20: 0},
    {kind: 'city', chosenOn: 26, marginKm: 11.5, testedOn: 10, within: 0.6, within2_5: 0.1, over20: 1},
    {kind: 'ferry_terminal', chosenOn: 21, marginKm: 6.5, testedOn: 11, within: 1, within2_5: 0.82, over20: 0},
    {kind: 'nature_reserve', chosenOn: 21, marginKm: 10.5, testedOn: 7, within: 1, within2_5: 0.71, over20: 0},
    {kind: 'ferry route', chosenOn: 11, marginKm: 10, testedOn: 6, within: 0.83, within2_5: 0.33, over20: 1},
    {kind: 'bay', chosenOn: 11, marginKm: 4, testedOn: 3, within: 1, within2_5: 0.67, over20: 0},
];

describe('placing Orca Network reports', () => {
    test('how far the places it reads are from the staff\'s points', async () => {
        const list = await loadOutlines(null);
        const scored = scoreRows(await loadFinder(), await loadRegions(), loadStaffPoints(), list ? outlines(list) : undefined);
        expect({placed: scored.length, farOver20Km: scored.filter(s => s.km > 20).length, byKind: summarise(scored)}).toEqual(STAFF_TODAY);
        expect(margins(scored)).toEqual(MARGINS_TODAY);
    }, 120_000);
});

/**
 * The finder against the places a person read in the 200 drawn Orca Network reports, by Maplify
 * id, scored as the gold set's labels are above. 41 reports hold 49 labels: 19 position phrases
 * and 30 named places, of which it finds 18 as a listed place, 6 only as a name it can't place
 * (Duwamish Head, Agate Pass, Tillicum Beach among them) and misses 6. Its two finds that no
 * label names are Smith Island for "[Marla Smith]", a credit in square brackets, which are not
 * taken as credits because staff put places in them, and Camano Island, its reading of "Camano
 * state park", which it misses.
 */
const DRAWN_TODAY = {
    listed: [
        '151034: Narrows bridge',
        '152176: West Point',
        '157534: eastern side of Holmes Harbor',
        '179925: possession sound',
        '181531: Mukilteo Lighthouse',
        '181531: Everett',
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
        '153798: Duwamish Head',
        '179903: Tillicum Beach',
        '185533: Duwamish Head',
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
