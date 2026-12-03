import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { finderCommunities, finderParks, parseAbbreviations, parseFerryRoutes } from './finder-lists.ts';
import { parseLandmarks } from './landmarks.ts';

const data = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const rows = parseLandmarks(data('data/reference/landmarks.tsv'));

describe('the place finder\'s lists', () => {
    test('the small communities: GNIS rows reporters use, without a compass-word name', () => {
        const communities = finderCommunities(rows);
        expect(['Richmond Beach', 'West Seattle'].every(n => communities.some(r => r.name === n))).toBe(true);
        expect(communities.filter(r => r.kind === 'community').every(r => r.community)).toBe(true);
        // An island or a bay from GNIS is read anywhere, as the lists' own are.
        expect(communities.filter(r => ['Frost Island', 'Andrews Bay'].includes(r.name)).map(r => [r.name, !!r.community]))
            .toEqual([['Andrews Bay', false], ['Frost Island', false]]);
        expect(communities.filter(r => ['South Beach', 'West Beach', 'Waldron', 'Birchwood'].includes(r.name))).toEqual([]);
    });

    test('a shore park takes what reporters call it, and short forms of its name', () => {
        const list = {columns: ['name', 'kind', 'lon', 'lat', 'zoom', 'other_names'], places: [
            ['Stamm Overlook Park', 'park', -122.359, 47.834, 16, []],
            ['Charles Richey Senior Viewpoint', 'park', -122.417, 47.574, 15, []],
        ]};
        const parks = finderParks(rows, list);
        const richey = parks.find(p => p.name === 'Charles Richey Senior Viewpoint')!;
        expect(richey.otherNames).toContain('Constellation Park');
        expect(richey.shortNames).toContain('Constellation');
        expect(parks.find(p => p.name === 'Stamm Overlook Park')!.shortNames).toEqual(['Stamm', 'Stamm Overlook']);
    });

    test('confirmed abbreviations: places and placing words, and a terminal code is marked so', () => {
        const confirmed = parseAbbreviations(data('data/abbreviations.tsv'));
        expect(confirmed).toContainEqual({abbreviation: 'PNP', place: 'Point No Point', terminal: false});
        expect(confirmed).toContainEqual({abbreviation: 'PT', place: 'Port Townsend', terminal: false});
        expect(confirmed.some(a => a.abbreviation === 'HB')).toBe(false);
        expect(confirmed.find(a => a.abbreviation === 'FAU')).toMatchObject({terminal: true});
        expect(confirmed).toContainEqual({abbreviation: 'IVO', placing: true});
    });

    test('the ferry routes reporters name by a terminal', () => {
        expect(parseFerryRoutes(data('data/ferry-routes.tsv'))).toContainEqual({name: 'Clinton', route: 'Mukilteo–Clinton', terminals: ['Mukilteo Ferry Terminal', 'Clinton']});
    });
});
