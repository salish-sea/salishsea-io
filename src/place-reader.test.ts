/**
 * The place finder against the gold set's hand-read `places` labels (decision 102, salish-quqf.8
 * step 1a): which labels it finds as a listed place, which only as a name no list holds, which it
 * misses, and what it finds that no label names. Like src/sighting-text.test.ts, the lists below
 * are what it does today, so a change to the finder shows here as a change to them, reviewed in
 * its pull request. The labels are the truth; the lists are not targets.
 *
 * The finder is still the Facebook demo's (tools/facebook-demo/places.mjs), unchanged; it moves
 * into src/ as a later step of the issue, scored against these lists.
 *
 * The place lists come from the basemap, as the site's search reads them. Their URLs hold a hash
 * of their contents, so a URL's list never changes; the test fetches each once and keeps it in
 * node_modules/.cache, since OpenStreetMap's positions can't be checked in (ODbL, data/README.md).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadGold } from '../scripts/gold/gold.ts';
// @ts-expect-error the demo is plain JavaScript, with no declarations
import { loadPlaces } from '../tools/facebook-demo/places.mjs';

type Found = {name: string, kind?: string, unknown?: boolean};

const CACHE = new URL('../node_modules/.cache/place-lists/', import.meta.url);

/** fetch, answered from the cache when the list has been fetched before. */
async function cachedFetch(url: string): Promise<{ok: boolean, status: number, json(): Promise<unknown>}> {
    const file = new URL(new URL(url).pathname.split('/').at(-1)!, CACHE);
    const answer = (list: unknown) => ({ok: true, status: 200, json: async () => list});
    try {
        return answer(JSON.parse(readFileSync(file, 'utf8')));
    } catch { /* not cached yet, or a broken copy: fetch it again */ }
    const res = await fetch(url);
    if (!res.ok) return res;
    const text = await res.text();
    const list: unknown = JSON.parse(text); // a list that doesn't parse fails here and is never cached
    mkdirSync(CACHE, {recursive: true});
    writeFileSync(file, text);
    return answer(list);
}

/**
 * Labels that say where on the water rather than name a place: a side of a channel, the shore, a
 * buoy without a name a list could hold. The finder isn't meant to find them; they are counted
 * apart so a miss of a named place stands out.
 */
const PHRASES = new Set(['close to shore', 'ferry lanes', 'W of mid channel', 'west side of channel', 'mid channel', 'W of mid',
    'ferry dock', 'green buoy', 'jetty', 'buoy line', 'WSF']);

const words = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Whether a found place is the one a label names: the found name's words run inside the label's
 * ("Langley" in "Sandy Point, Langley", "Anacortes" in "Anacortes terminal"), or the label's
 * words begin the found name ("Kopachuck" for Kopachuck State Park).
 */
function names(label: string, found: Found): boolean {
    const [l, f] = [` ${words(label)} `, ` ${words(found.name)} `];
    return l.includes(f) || f.startsWith(l);
}

const outcome = () => ({listed: [] as string[], unknown: [] as string[], missed: [] as string[], phrases: [] as string[], extra: [] as string[]});

/** Each label by what the finder did with it, and each place it found that no label names, as "row: name". */
async function score() {
    const find: (text: string) => Found[] = await loadPlaces(cachedFetch);
    const out = outcome();
    for (const row of loadGold()) {
        const found = find(row.text);
        for (const label of row.places) {
            const at = found.filter(f => names(label, f));
            const where = PHRASES.has(label) ? (at.length ? 'extra' : 'phrases')
                : at.some(f => !f.unknown) ? 'listed' : at.length ? 'unknown' : 'missed';
            if (where !== 'extra') out[where].push(`${row.row}: ${label}`);
        }
        for (const f of found)
            if (!row.places.some(label => !PHRASES.has(label) && names(label, f))) out.extra.push(`${row.row}: ${f.unknown ? '?' : ''}${f.name}`);
    }
    return out;
}

/**
 * What the demo's finder does today. The 45 labelled rows hold 60 labels: 15 position phrases
 * and 45 named places, of which it finds 29 as a listed place, 8 only as a name it can't place,
 * and misses 8 (Lime Kiln twice; Sitka and Humboldt are outside the lists' area). The match is
 * loose: Hood Canal Bridge counts as found because the finder found Hood Canal, the water.
 * Its finds that no label names are mostly observers' names in the credits (Smith Island for
 * "Joe Smith", Blake Island for "Blake-Linda"), and "Point Blue Lighthouse" in "From Point Blue
 * Lighthouse Observer", which the labels don't count as a place.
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
        '70: Kopachuck',
        '81: Orcas Island',
        '81: Deer Harbor',
        '91: West Point lighthouse',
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
        '53: Andrews Bay hydrophone',
        '79: Andrews Bay',
        '81: Jones Island',
        '83: North Beach',
        '117: Purdy Spit',
        '126: Owen Beach',
        '183: Centerville Beach',
    ],
    missed: [
        '25: Kayu Kayu',
        '77: Thea Foss Waterway',
        '79: Lime Kiln',
        '94: Lime Kiln',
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
        '3: Smith Island',
        '59: Smith Island',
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
        '144: Blake Island',
        '162: Smith Island',
    ],
};

describe('finding places in sighting text', () => {
    test('which gold labels it finds, misses, or finds only as a name, and what else it finds', async () => {
        expect(await score()).toEqual(TODAY);
    }, 60_000);
});
