/**
 * The basemap's lists the place finder is scored with: its place lists and its water regions, from
 * the URLs the site's style names (src/basemap-style.json). Each URL holds a hash of the list's
 * contents, so the list behind a URL never changes; each is fetched once and kept in
 * node_modules/.cache, since OpenStreetMap's positions can't be checked in (ODbL, data/README.md).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { waterRegions, type RegionList, type WaterRegions } from '../read-path/water-regions.ts';
import { loadFinderLists } from '../read-path/finder-lists.ts';
import { placeFinder, type Found } from '../../src/place-finder.ts';
import type { OutlineList } from './staff-points-score.ts';

const CACHE = new URL('../../node_modules/.cache/place-lists/', import.meta.url);

/** fetch, answered from the cache when the list has been fetched before. */
export async function cachedFetch(url: string): Promise<{ok: boolean, status: number, json(): Promise<unknown>}> {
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

/** The place finder (src/place-finder.ts), with its lists (scripts/read-path/finder-lists.ts). */
export async function loadFinder(): Promise<(text: string) => Found[]> {
    const [places, abbreviations, routes] = await loadFinderLists(cachedFetch);
    return placeFinder(places, abbreviations, routes);
}

/** The basemap's water regions. */
export async function loadRegions(): Promise<WaterRegions> {
    const style = JSON.parse(readFileSync(new URL('../../src/basemap-style.json', import.meta.url), 'utf8'));
    const res = await cachedFetch(style.metadata['salishsea:places'].regions);
    if (!res.ok) throw new Error(`water regions: ${res.status}`);
    return waterRegions(await res.json() as RegionList);
}

/**
 * The outlines of islands and other places (salish-sea/basemap#58, from version 2026.11.5): from
 * a local file named by PLACE_OUTLINES, to score one before it is published, or else from the
 * style (`salishsea:places`.outlines); null when there is neither. The test passes null, so a
 * local file never changes what it records.
 */
export async function loadOutlines(path: string | null | undefined = process.env.PLACE_OUTLINES): Promise<OutlineList | null> {
    if (path) return JSON.parse(readFileSync(path, 'utf8')) as OutlineList;
    const style = JSON.parse(readFileSync(new URL('../../src/basemap-style.json', import.meta.url), 'utf8'));
    const url: string | undefined = style.metadata?.['salishsea:places']?.outlines;
    if (!url) return null;
    const res = await cachedFetch(url);
    if (!res.ok) throw new Error(`outlines: ${res.status}`);
    return await res.json() as OutlineList;
}
