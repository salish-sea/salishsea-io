/**
 * The map's viewing locations (Orca Network's list, src/fetch-viewing-locations.ts) by name:
 * the sighting form finds one as its name is typed, and names the one the observer is at
 * (decision 157). Pure apart from `loadViewingLocations`, which reads the file the map's own
 * layer reads, so the page fetches it once for both.
 */

import type { FeatureCollection, Point } from 'geojson';
import { fold } from './fold.ts';
import { search } from './search.ts';
import type { LonLat } from './sighting-drafts.ts';

export type ViewingLocation = {
  kind: 'place';
  /** Its name: "Lime Kiln Point State Park". */
  label: string;
  /** Where that is, as the list says it: "west side San Juan Island"; for one of several at a place, which one. */
  area: string;
  /** The names it is found by, as `comparable` writes them. */
  keys: string[];
  lonLat: LonLat;
};

/** Words the list and the people typing shorten differently: the list has "Ft Worden Park" and "Fort Casey State Park". */
const SHORT_WORDS: Readonly<Record<string, string>> = {
  ft: 'fort', pt: 'point', rd: 'road', ave: 'avenue', blvd: 'boulevard', ln: 'lane',
};

/** A name as names are compared here: folded (src/fold.ts), with punctuation as spaces and short words written out. */
function comparable(name: string): string {
  return fold(name.replaceAll('.', '').replace(/[^\p{L}\p{N}'’]+/gu, ' '))
    .split(' ').map(word => SHORT_WORDS[word] ?? word).join(' ');
}

const ID_PREFIX = 'orcanetworkviewinglocation:';

export function readViewingLocations(collection: FeatureCollection): ViewingLocation[] {
  return collection.features.map(({id, geometry}) => {
    // The id keeps the list's whole name; the `name` property leaves out the place in
    // parentheses, which is all that tells the three Westside Preserve pullouts apart.
    const whole = String(id).slice(ID_PREFIX.length);
    const [, label = whole, area = ''] = /^(.+) \(([^()]+)\)$/.exec(whole) ?? [];
    const [lon, lat] = (geometry as Point).coordinates;
    return {kind: 'place', label, area, keys: [comparable(label), comparable(whole)], lonLat: [lon!, lat!]};
  });
}

export async function loadViewingLocations(): Promise<ViewingLocation[]> {
  const {default: text} = await import('./assets/orcanetwork-viewing-locations.geojson?raw');
  return readViewingLocations(JSON.parse(text) as FeatureCollection);
}

/** The viewing locations a typed name finds, best first; none for text without a letter, such as coordinates. */
export function findViewingLocations(locations: readonly ViewingLocation[], text: string): ViewingLocation[] {
  return /\p{L}/u.test(text) ? search(locations, comparable(text)) : [];
}

/** The one viewing location whose whole name was typed, or null when there is none, or more than one. */
export function viewingLocationNamed(locations: readonly ViewingLocation[], text: string): ViewingLocation | null {
  const name = comparable(text);
  const [found, another] = locations.filter(({keys}) => keys.includes(name));
  return found && !another ? found : null;
}

/** A point as the form's fields write it, to four decimals (about 10 m). */
export function lonLatText([lon, lat]: LonLat): string {
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

/** The viewing location a point is at, as closely as the form's fields can say it. */
export function viewingLocationAt(locations: readonly ViewingLocation[], point: LonLat | null): ViewingLocation | null {
  const text = point && lonLatText(point);
  return locations.find(({lonLat}) => lonLatText(lonLat) === text) ?? null;
}
