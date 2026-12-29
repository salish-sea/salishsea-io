/**
 * The place finder's lists (src/finder-lists.ts) as Node loads them: the data files from the
 * checkout and the basemap's lists over the network.
 */

import { readFileSync } from 'node:fs';

import { combineFinderLists, type FinderLists } from '../../src/finder-lists.ts';
import type { PlaceList } from '../../src/places.ts';

export { ferryOtherNames, finderCommunities, finderListed, finderParks, parseAbbreviations, parseFerryRoutes } from '../../src/finder-lists.ts';

const data = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

type Fetch = (url: string) => Promise<{ok: boolean, status: number, json(): Promise<unknown>}>;

/** Reads the data files and fetches the basemap's lists. */
export async function loadFinderLists(fetchImpl: Fetch = fetch): Promise<FinderLists> {
    return combineFinderLists(async url => {
        const res = await fetchImpl(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        return res.json() as Promise<PlaceList>;
    }, {
        metadata: JSON.parse(data('src/basemap-style.json')).metadata,
        landmarks: data('data/reference/landmarks.tsv'),
        abbreviations: data('data/abbreviations.tsv'),
        ferryRoutes: data('data/ferry-routes.tsv'),
    });
}
