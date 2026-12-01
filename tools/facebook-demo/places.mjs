// The place finder (src/place-finder.ts) as the demo uses it, with the lists
// scripts/read-path/finder-lists.ts loads, so the demo can show whether a sighting could be put
// on the map.
import { placeFinder, withinOneEdit } from '../../src/place-finder.ts';
import { loadFinderLists } from '../../scripts/read-path/finder-lists.ts';

export { placeFinder, withinOneEdit };

/** Loads the demo's place finder: a function from a text to the places it names, as the demo stores them. */
export async function loadPlaces(fetchImpl = fetch) {
  const find = placeFinder(...await loadFinderLists(fetchImpl));
  return (text) => asBefore(find(text));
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
