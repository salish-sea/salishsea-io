// Copies one published version of the basemap's light and dark styles into src/basemap-style.json
// and src/basemap-style-dark.json, which the map is drawn from with our own sources and layers on
// top (src/style.ts):
//   node scripts/update-basemap.ts 2026.10.3
// A published version never changes (salish-sea/basemap's decision 007), so the copy
// can't drift from what tiles.salishsea.io serves; moving to a new version is a run of
// this and a reviewed diff. The version is kept in the style's own metadata. It also
// writes the version's image tiles into the two places that stitch pictures from them,
// and its lists of place names into the search (src/places.ts). Last, it names the
// landmarks (data/reference/landmarks.tsv, decision 100) that the version's lists no longer
// have a place for, so the same pull request fixes their rows.

import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { parseLandmarks, placesOf, resolveLandmarks, type PlaceList } from './read-path/landmarks.ts';

const version = process.argv[2];
if (!version || !/^\d{4}\.(0[1-9]|1[0-2])\.[1-9]\d*$/.test(version)) {
  console.error('usage: node scripts/update-basemap.ts YYYY.MM.N');
  process.exit(2);
}
const url = `https://tiles.salishsea.io/${version}/style.json`;
const response = await fetch(url);
if (!response.ok) {
  console.error(`${url} answered ${response.status}`);
  process.exit(1);
}
const style = await response.json();
// The dark map (decision 155) is the same map in other colours, and the site switches between the
// two in place, so a version whose dark style differs in more than colour is refused. The order in
// which a layer's shapes are drawn goes with their colours, where two overlap.
const darkUrl = `https://tiles.salishsea.io/${version}/style-dark.json`;
const darkResponse = await fetch(darkUrl);
if (!darkResponse.ok) {
  console.error(`${darkUrl} answered ${darkResponse.status}`);
  process.exit(1);
}
const dark = await darkResponse.json();
const drawn = ({sources, layers}: {sources: unknown, layers: Record<string, unknown>[]}) =>
  ({sources, layers: layers.map(({paint, layout, ...layer}) => ({...layer, layout: {...layout as object, 'fill-sort-key': null}}))});
if (!isDeepStrictEqual(drawn(style), drawn(dark))) {
  console.error(`version ${version}'s dark style draws other tiles or layers than its light one, or lays them out otherwise`);
  process.exit(1);
}
// The pictures stitched from tiles use the version's image tiles (its decision 014): the
// profile maps and small maps, and the preview cards, each of which names them once. A
// version without them is refused before anything is written.
const images: unknown = style.metadata?.['salishsea:images'];
if (typeof images !== 'string' || !/^https:\/\/tiles\.salishsea\.io\/images\/[0-9a-f]{16}\/\{z\}\/\{x\}\/\{y\}\.webp$/.test(images)) {
  console.error(`version ${version} names no image tiles`);
  process.exit(1);
}
// The search finds the places the map labels, from the version's lists (its decision 018).
// They are named by what they hold; the search reads both.
const named: unknown = style.metadata?.['salishsea:places'];
const PLACE_LIST = /^https:\/\/tiles\.salishsea\.io\/places\/places-[a-z]+-[0-9a-f]{16}\.json$/;
// The search reads these two lists, by name, and no others: a version also names its water
// regions' list there (the basemap's decision 027), for naming a sighting's water, and may name
// its shore parks' (decision 119), for reading reports. Either in the search would make it heavier.
const SEARCHED = ['gazetteers', 'osm'];
const places = named && typeof named === 'object'
  ? SEARCHED.map((list) => (named as Record<string, unknown>)[list])
  : [];
if (places.length !== SEARCHED.length || !places.every((url) => typeof url === 'string' && PLACE_LIST.test(url))) {
  console.error(`version ${version} names no lists of places`);
  process.exit(1);
}
// The build fetches the shore parks' list (decision 119) and fails without it, so a version that
// names none is refused before anything is written: roll back the park rows first.
if (!('parks' in (named as object))) {
  console.error(`version ${version} names no list of shore parks, which the build needs to place the park rows of data/reference/landmarks.tsv`);
  process.exit(1);
}
for (const each of [style, dark]) each.metadata = { ...each.metadata, 'salishsea:basemap-version': version };
/** A file with its one `export const <name>…= <value>;` line set to the value, or an exit if it has none. */
const rewrite = (file: string, name: string, value: string) => {
  const source = readFileSync(file, 'utf8');
  const line = new RegExp(`^(export const ${name}(?::[^=]*)?) = .*;$`, 'm');
  if (!line.test(source)) {
    console.error(`${file} has no ${name} line to update`);
    process.exit(1);
  }
  return [file, source.replace(line, (_, start: string) => `${start} = ${value};`)] as const;
};
const updates = [
  ...['src/profile-map.ts', 'infra/lib/card-renderer/basemap.ts'].map((file) => rewrite(file, 'IMAGE_TILES', `'${images}'`)),
  rewrite('src/places.ts', 'PLACE_LISTS', JSON.stringify(places).replaceAll('"', "'").replaceAll(',', ', ')),
];
writeFileSync('src/basemap-style.json', JSON.stringify(style) + '\n');
writeFileSync('src/basemap-style-dark.json', JSON.stringify(dark) + '\n');
for (const [file, updated] of updates) writeFileSync(file, updated);
console.log(`src/basemap-style.json and its dark twin are now version ${version}; the pictures use ${images}; the search, ${places.length} lists of places`);

// A landmark row the version's lists have no place for: an OpenStreetMap row by its name
// and kind, a gazetteer row by its name, kind and position. The build skips such a row.
const list = async (key: string): Promise<PlaceList> => {
  const at = (named as Record<string, string>)[key]!;
  const answer = await fetch(at);
  if (!answer.ok) {
    console.error(`${at} answered ${answer.status}`);
    process.exit(1);
  }
  return await answer.json() as PlaceList;
};
const rows = parseLandmarks(readFileSync('data/reference/landmarks.tsv', 'utf8'));
const gazetteers = new Set(placesOf(await list('gazetteers')).map((p) => `${p.kind}\t${p.name}\t${p.lon}\t${p.lat}`));
const lost = [
  // Park rows are placed from the version's shore parks' list (decision 119).
  ...resolveLandmarks(rows, await list('osm'), await list('parks')).unmatched,
  ...rows.filter((r) => r.source === 'gazetteers' && !gazetteers.has(`${r.kind}\t${r.name}\t${r.lon}\t${r.lat}`)),
];
if (lost.length) {
  console.warn(`data/reference/landmarks.tsv: version ${version} has no place for ${lost.length} row(s), which the build will skip; fix them here:`);
  for (const r of lost) console.warn(`  ${r.name} (${r.kind}, ${r.source}${r.lon === null ? '' : ` at ${r.lon}, ${r.lat}`})`);
}
