import { afterEach, describe, expect, test, vi } from 'vitest';
import { loadFinderLists } from '../scripts/read-path/finder-lists.ts';
import { loadFinderListsInBrowser } from './finder-lists-browser.ts';
import { PLACE_LISTS } from './places.ts';

const columns = ['name', 'kind', 'lon', 'lat', 'zoom', 'other_names'];
/** Made-up lists, one place each, under the addresses both loaders ask for. */
const answer = (url: string): unknown => {
    if (url.includes('ferries')) return {features: [{properties: {name: 'Example route', terminals: ['Edmonds', 'Kingston'], other_names: ['Example Boat']}}]};
    if (url.includes('parks')) return {columns, places: [['Charles Richey Senior Viewpoint', 'park', -122.4, 47.5, 14, []]]};
    return {columns, places: [[`Example ${PLACE_LISTS.indexOf(url)}`, 'point', -122.5, 48, 11, ['Another name']]]};
};
const fake = async (url: string | URL | Request) => ({ok: true, status: 200, json: async () => answer(String(url))}) as Response;

afterEach(() => vi.unstubAllGlobals());

describe('the place finder\'s lists', () => {
    test('Node and the browser read the same lists', async () => {
        const node = await loadFinderLists(fake);
        vi.stubGlobal('fetch', fake);
        const browser = await loadFinderListsInBrowser();
        expect(browser).toEqual(node);
        const [places, abbreviations, routes] = browser;
        expect(places.map(p => p.name)).toContain('Example 0');
        expect(abbreviations.length).toBeGreaterThan(0);
        expect(places.find(p => p.name === 'Charles Richey Senior Viewpoint')).toMatchObject({park: true});
        expect(routes.find(r => r.name === 'Example Boat')).toMatchObject({route: 'Edmonds–Kingston', boat: true});
    });
});
