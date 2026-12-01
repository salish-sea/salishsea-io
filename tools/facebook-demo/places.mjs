// Loads the lists the place finder reads (src/place-finder.ts), so the demo can show whether a
// sighting could be put on the map: the gazetteers the site's search uses (src/places.ts), the
// small communities and shore parks, confirmed abbreviations and ferry routes.
import { readFileSync } from 'node:fs';
import { PLACE_LISTS, readPlaces } from '../../src/places.ts';
import { placeFinder, withinOneEdit } from '../../src/place-finder.ts';

export { placeFinder, withinOneEdit };

/** The ferry routes reporters name by one of their terminals (data/ferry-routes.tsv): {name, route, terminals}. */
export function readFerryRoutes(path = new URL('../../data/ferry-routes.tsv', import.meta.url)) {
  const [head, ...rows] = readFileSync(path, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const at = (c) => head.indexOf(c);
  return rows.map((r) => ({ name: r[at('name')], route: r[at('route')], terminals: r[at('terminals')].split('|') }));
}

/**
 * The small communities reporters name that the lists lack (data/reference/landmarks.tsv,
 * decision 119): its GNIS rows, at their own positions, found by name or by what reporters
 * call them (`says`). A row the review struck out (empty `says`) was a misreading, such as
 * Waldron for Waldron Island, and is left out. So is a name made only of a compass word and
 * a word for a kind of place: "South Beach" in a report is San Juan Island's beach more often
 * than the community on Bainbridge that GNIS lists. A community is found only after a word
 * that places something (placeFinder).
 */
export function readCommunities(path = new URL('../../data/reference/landmarks.tsv', import.meta.url)) {
  const [head, ...rows] = readFileSync(path, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const at = (c) => head.indexOf(c);
  const generic = /^(?:north|south|east|west)\s+(?:beach|point|bay|cove|harbor|harbour|spit|head|shore|side|end)$/i;
  return rows.filter((r) => r[at('source')] === 'gnis' && r[at('says')] && !generic.test(r[at('name')])).map((r) => ({
    community: true,
    name: r[at('name')], kind: r[at('kind')], lon: Number(r[at('lon')]), lat: Number(r[at('lat')]), zoom: 14,
    otherNames: r[at('says')] && r[at('says')] !== r[at('name')] ? [r[at('says')]] : [],
  }));
}

// A park's name without its generic words, as scripts/propose-landmarks.ts reads it: "Stamm"
// and "Stamm Overlook" for Stamm Overlook Park, "Carkeek" for Carkeek Park.
const PARK_GENERIC = /^(.+?) (?:(?:State|County|Beach|Waterfront|Marine|Overlook|Memorial|Regional|City) )?(?:Park|Preserve|Viewpoint|Overlook|Natural Area|Reserve)$/;
const PARK_LAST = /^(.+) (?:Park|Preserve|Viewpoint|Overlook|Natural Area|Reserve)$/;

/**
 * The shore parks reporters name (data/reference/landmarks.tsv's `parks` rows, decision 119),
 * placed by name and kind from the basemap's list of them (`parks`, a list as the basemap
 * publishes it), at each park of that name. What reporters call a park (`says`, such as
 * Constellation Park for Charles Richey Senior Viewpoint) is another of its names, and its
 * short forms are found when capitalised, after a word that places something: "from Stamm".
 * In lower case they misfire ("in Washington", "from the seawall", "photo by Lincoln"); a
 * lower-case form reporters use ("from stamm") belongs in data/abbreviations.tsv, confirmed.
 */
export function readParks(parks, path = new URL('../../data/reference/landmarks.tsv', import.meta.url)) {
  const [head, ...rows] = readFileSync(path, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const at = (c) => head.indexOf(c);
  const listed = readPlaces(parks);
  return rows.filter((r) => r[at('source')] === 'parks' && r[at('says')]).flatMap((r) => {
    const [name, kind, says] = [r[at('name')], r[at('kind')], r[at('says')]];
    const shortNames = [...new Set([name, says].flatMap((n) => [PARK_GENERIC.exec(n)?.[1], PARK_LAST.exec(n)?.[1]]).filter(Boolean))];
    return listed.filter((p) => p.name === name && p.kind === kind)
      .map((p) => ({ ...p, park: true, otherNames: [...p.otherNames, ...(says !== name ? [says] : [])], shortNames }));
  });
}

/** The place abbreviations a person has confirmed (data/abbreviations.tsv): {abbreviation, place, terminal}. */
export function readAbbreviations(path = new URL('../../data/abbreviations.tsv', import.meta.url)) {
  const [head, ...rows] = readFileSync(path, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const at = (c) => head.indexOf(c);
  return rows.filter((r) => ['place', 'ferry terminal'].includes(r[at('kind')]))
    .map((r) => ({ abbreviation: r[at('abbreviation')], place: r[at('place')], terminal: r[at('kind')] === 'ferry terminal' }));
}

/** Loads the demo's place finder: a function from a text to the places it names, as the demo stores them. */
export async function loadPlaces(fetchImpl = fetch) {
  const find = placeFinder(...await loadLists(fetchImpl));
  return (text) => asBefore(find(text));
}

/** Loads the lists the finder reads: the places, the confirmed abbreviations and the ferry routes. */
export async function loadLists(fetchImpl = fetch) {
  const get = async (url) => {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
  };
  const lists = await Promise.all(PLACE_LISTS.map(get));
  // The shore parks' list, which the site's search doesn't load, from the style the site uses.
  const style = JSON.parse(readFileSync(new URL('../../src/basemap-style.json', import.meta.url), 'utf8'));
  const parksUrl = style.metadata?.['salishsea:places']?.parks;
  const parks = parksUrl ? readParks(await get(parksUrl)) : [];
  return [[...lists.flatMap(readPlaces), ...readCommunities(), ...parks], readAbbreviations(), readFerryRoutes()];
}

/**
 * The finder's places with the fields the demo has always stored: known names first, then
 * unknown ones, without where they are in the text or the other places of their name. Known names
 * used to come in the order the finder happened to find them and now come in text order, so where
 * a row names two known places, a server started with this code reads that row as changed and
 * clears the marks on it (rereadAll in store.mjs). So does every row whose credits were read as
 * places and no longer are.
 */
export function asBefore(found) {
  return found.sort((a, b) => !!a.unknown - !!b.unknown).map(({ spans, places, ...rest }) => rest);
}
