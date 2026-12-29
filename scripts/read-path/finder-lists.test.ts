import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { ferryOtherNames, finderCommunities, finderListed, finderParks, parseAbbreviations, parseFerryRoutes } from './finder-lists.ts';
import { placeFinder } from '../../src/place-finder.ts';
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

    test("a list's community or neighbourhood is read only where a word places it", () => {
        const list = {columns: ['name', 'kind', 'lon', 'lat', 'zoom', 'other_names'], places: [
            ['Vaughn', 'community', -122.77, 47.34, 13, []], ['Magnolia', 'neighbourhood', -122.40, 47.64, 13, ['Magnolia Bluff']], ['Case Inlet', 'water', -122.80, 47.30, 11, []]]};
        const places = finderListed(list);
        expect(places.map(p => [p.name, !!p.community])).toEqual([['Vaughn', true], ['Magnolia', true], ['Case Inlet', false]]);
        const find = placeFinder(places);
        expect(find('Thanks Vaughn for the call').map(p => p.name)).toEqual([]);
        expect(find('orcas off Vaughn in Case Inlet').map(p => p.name)).toEqual(['Vaughn', 'Case Inlet']);
        expect(find('Magnolia reported them').map(p => p.name)).toEqual([]);
        expect(find('southbound off Magnolia').map(p => p.name)).toEqual(['Magnolia']);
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

    test("the names a route in the basemap's list is called by are a boat's, for our route with its terminals", () => {
        const routes = parseFerryRoutes(data('data/ferry-routes.tsv'));
        const list = {features: [
            {properties: {name: 'Port Angeles ↔ Victoria', terminals: ['Victoria', 'Port Angeles'] as [string, string], other_names: ['Coho', 'Black Ball']}},
            {properties: {name: 'Edmonds - Kingston Ferry', terminals: ['Kingston', 'Edmonds'] as [string, string], other_names: []}},
            {properties: {name: 'Somewhere Ferry', terminals: ['Nowhere', 'Elsewhere'] as [string, string], other_names: ['Ghost']}},
            {properties: {name: 'Herron Island Ferry', terminals: null}},
        ]};
        expect(ferryOtherNames(list, routes)).toEqual([
            {name: 'Coho', route: 'Port Angeles–Victoria', terminals: ['Port Angeles', 'Victoria'], boat: true},
            {name: 'Black Ball', route: 'Port Angeles–Victoria', terminals: ['Port Angeles', 'Victoria'], boat: true},
        ]);
    });

    test('the ferry routes reporters name by a terminal', () => {
        expect(parseFerryRoutes(data('data/ferry-routes.tsv'))).toContainEqual({name: 'Clinton', route: 'Mukilteo–Clinton', terminals: ['Mukilteo Ferry Terminal', 'Clinton']});
    });
});
