/**
 * The place finder's lists (src/finder-lists.ts) as the browser loads them: the data files
 * built into the page, and the basemap's lists fetched as the search fetches them
 * (src/places.ts).
 */

import abbreviations from '../data/abbreviations.tsv?raw';
import ferryRoutes from '../data/ferry-routes.tsv?raw';
import landmarks from '../data/reference/landmarks.tsv?raw';
import basemapStyle from './basemap-style.json' with { type: 'json' };
import { combineFinderLists, type FinderLists } from './finder-lists.ts';
import type { PlaceList } from './places.ts';
import { requireJson } from './read-path.ts';

export function loadFinderListsInBrowser(): Promise<FinderLists> {
    return combineFinderLists(url => requireJson<PlaceList>(url), {
        metadata: (basemapStyle as {metadata?: Record<string, unknown>}).metadata,
        landmarks, abbreviations, ferryRoutes,
    });
}
