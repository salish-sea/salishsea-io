/**
 * The lists the place finder (src/place-finder.ts) reads, from the repository's data files and
 * the basemap's place lists: the places the site's search knows (src/places.ts), the small
 * communities and shore parks reporters name (data/reference/landmarks.tsv, decision 119), the
 * place abbreviations a person has confirmed (data/abbreviations.tsv) and the ferry routes
 * reporters name by a terminal (data/ferry-routes.tsv). The parsing is pure; loadFinderLists
 * reads the files and fetches the lists.
 *
 * Moved here from the Facebook demo's loader (tools/facebook-demo/places.mjs), so that the
 * scoring, the demo and later the build read the lists one way, landmarks.tsv through the
 * build's own parser (parseLandmarks).
 */

import { readFileSync } from 'node:fs';

import type { Abbreviation, FerryRoute, FinderPlace } from '../../src/place-finder.ts';
import { PLACE_LISTS, readPlaces, type PlaceList } from '../../src/places.ts';
import { parseTsv } from '../register/edition.ts';
import { parseLandmarks, type LandmarkRow } from './landmarks.ts';

/** A name made only of a compass word and a word for a kind of place, which GNIS gives communities too often. */
const COMPASS_AND_KIND = /^(?:north|south|east|west)\s+(?:beach|point|bay|cove|harbor|harbour|spit|head|shore|side|end)$/i;

/**
 * The places reporters name that the lists lack, from landmarks.tsv's GNIS rows, at their own
 * positions, found by name or by what reporters call them (`says`): mostly small communities, and
 * a few islands and bays the basemap's lists don't name (Frost Island, Andrews Bay). A row the
 * review struck out (no `says`) was a misreading, such as Waldron for Waldron Island, and is left
 * out. So is a name made only of a compass word and a word for a kind of place: "South Beach" in a
 * report is San Juan Island's beach more often than the community on Bainbridge that GNIS lists.
 * The finder reads a community only after a word that places something, since its name is often a
 * person's; an island or a bay it reads anywhere, as it does the lists' own.
 */
export function finderCommunities(rows: readonly LandmarkRow[]): FinderPlace[] {
    return rows.filter(r => r.source === 'gnis' && r.says && !COMPASS_AND_KIND.test(r.name)).map(r => ({
        ...(r.kind === 'community' ? {community: true} : {}),
        name: r.name, kind: r.kind, lon: r.lon!, lat: r.lat!, zoom: 14,
        otherNames: r.says !== r.name ? [r.says!] : [],
    }));
}

/**
 * A basemap list's places for the finder. A community or a neighbourhood in a list (Vaughn, Magnolia:
 * salish-sea/basemap#62) is read only where a word places it, as the communities from landmarks.tsv
 * are, since such a name is often a person's ("Vaughn" is a surname as well as a place on Case Inlet).
 */
export function finderListed(list: PlaceList): FinderPlace[] {
    return readPlaces(list).map(p => p.kind === 'community' || p.kind === 'neighbourhood' ? {...p, community: true} : p);
}

// A park's name without its generic words, as scripts/propose-landmarks.ts reads it: "Stamm"
// and "Stamm Overlook" for Stamm Overlook Park, "Carkeek" for Carkeek Park.
const PARK_GENERIC = /^(.+?) (?:(?:State|County|Beach|Waterfront|Marine|Overlook|Memorial|Regional|City) )?(?:Park|Preserve|Viewpoint|Overlook|Natural Area|Reserve)$/;
const PARK_LAST = /^(.+) (?:Park|Preserve|Viewpoint|Overlook|Natural Area|Reserve)$/;

/**
 * The shore parks reporters name (landmarks.tsv's `parks` rows), placed by name and kind from the
 * basemap's list of them, at each park of that name. What reporters call a park (`says`, such as
 * Constellation Park for Charles Richey Senior Viewpoint) is another of its names, and its short
 * forms are found when capitalised, after a word that places something: "from Stamm".
 */
export function finderParks(rows: readonly LandmarkRow[], parks: PlaceList): FinderPlace[] {
    const listed = readPlaces(parks);
    return rows.filter(r => r.source === 'parks' && r.says).flatMap(r => {
        const says = r.says!;
        const shortNames = [...new Set([r.name, says].flatMap(n => [PARK_GENERIC.exec(n)?.[1], PARK_LAST.exec(n)?.[1]])
            .filter((n): n is string => !!n))];
        return listed.filter(p => p.name === r.name && p.kind === r.kind)
            .map(p => ({...p, park: true, otherNames: [...p.otherNames, ...(says !== r.name ? [says] : [])], shortNames}));
    });
}

const ABBREVIATION_COLUMNS = ['abbreviation', 'means', 'kind', 'place', 'confirmed_by', 'confirmed_on', 'evidence'] as const;

/**
 * The place abbreviations of data/abbreviations.tsv; a `ferry terminal` row means the terminal of
 * that name, and a `placing word` row is a word that places what follows it, as "near" does ("IVO").
 */
export function parseAbbreviations(tsv: string): Abbreviation[] {
    return parseTsv(tsv, ABBREVIATION_COLUMNS)
        .filter(([, , kind]) => kind === 'place' || kind === 'ferry terminal' || kind === 'placing word')
        .map(([abbreviation, , kind, place]): Abbreviation => {
            if (kind === 'placing word') {
                if (place) throw new Error(`abbreviations.tsv: ${abbreviation}: a placing word names no place`);
                return {abbreviation: abbreviation!, placing: true};
            }
            return {abbreviation: abbreviation!, place: place!, terminal: kind === 'ferry terminal'};
        });
}

const FERRY_ROUTE_COLUMNS = ['name', 'route', 'terminals', 'source'] as const;

/** The ferry routes of data/ferry-routes.tsv: a name reporters use ("Kingston ferry") and the route's terminals. */
export function parseFerryRoutes(tsv: string): FerryRoute[] {
    return parseTsv(tsv, FERRY_ROUTE_COLUMNS).map(([name, route, terminals]) => ({name: name!, route: route!, terminals: terminals!.split('|')}));
}

/** The basemap's list of ferry routes (places-ferries.json): each route's landings and the names people call it by. */
type FerryList = {features: {properties: {name: string, terminals: [string, string] | null, other_names?: string[]}}[]};

/**
 * The names a route in the basemap's list is called by besides its terminals' ("Coho" and "Black
 * Ball" for Port Angeles to Victoria), as names of the route of data/ferry-routes.tsv with the same
 * terminals. They are the boat's own, so they name the route without "ferry" after them.
 */
export function ferryOtherNames(list: FerryList, routes: readonly FerryRoute[]): FerryRoute[] {
    return list.features.flatMap(f => {
        const ends = f.properties.terminals;
        const ours = ends && routes.find(r => ends.every(t => r.terminals.includes(t)));
        return ours ? (f.properties.other_names ?? []).map(name => ({name, route: ours.route, terminals: ours.terminals, boat: true})) : [];
    });
}

const data = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

type Fetch = (url: string) => Promise<{ok: boolean, status: number, json(): Promise<unknown>}>;

/** Reads the data files and fetches the basemap's lists: the finder's places, abbreviations and ferry routes. */
export async function loadFinderLists(fetchImpl: Fetch = fetch): Promise<[FinderPlace[], Abbreviation[], FerryRoute[]]> {
    const get = async (url: string) => {
        const res = await fetchImpl(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        return res.json() as Promise<PlaceList>;
    };
    const lists = await Promise.all(PLACE_LISTS.map(get));
    // The shore parks' list, which the site's search doesn't load, from the style the site uses.
    const style = JSON.parse(data('src/basemap-style.json'));
    const parksUrl: string | undefined = style.metadata?.['salishsea:places']?.parks;
    const rows = parseLandmarks(data('data/reference/landmarks.tsv'));
    const parks = parksUrl ? finderParks(rows, await get(parksUrl)) : [];
    const routes = parseFerryRoutes(data('data/ferry-routes.tsv'));
    const ferriesUrl: string | undefined = style.metadata?.['salishsea:places']?.ferries;
    const boats = ferriesUrl ? ferryOtherNames(await get(ferriesUrl) as unknown as FerryList, routes) : [];
    return [[...lists.flatMap(finderListed), ...finderCommunities(rows), ...parks],
        parseAbbreviations(data('data/abbreviations.tsv')), [...routes, ...boats]];
}
