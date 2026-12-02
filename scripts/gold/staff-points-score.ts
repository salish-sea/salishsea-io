/**
 * Scores the place finder against the points Orca Network's staff placed their reports at
 * (scripts/read-path/fixtures/staff-points/, salish-quqf.8 step 1b). For each report the finder
 * places, the straight-line distance from the staff's point to the place it read: to the edge of
 * a water the basemap's water regions outline (0 inside it), and to the listed point of any
 * other place, since islands, headlands and towns have no outline yet (step 3 of the issue).
 *
 *   node scripts/gold/staff-points-score.ts     # the summary, then every report more than 20 km off
 *   PLACE_OUTLINES=<places-outlines.json> node scripts/gold/staff-points-score.ts   # with an outlines file not yet published
 *
 * The staff's point is another reading of the same text, by people with context we don't hold,
 * so the scores show gross misreadings and which of several places the staff took; a median by
 * kind is mostly the staff's offset from the place, not the finder's error.
 */

import { readFileSync } from 'node:fs';
import { waterRegions, type RegionList, type WaterRegions } from '../read-path/water-regions.ts';
import type { Role } from '../../src/place-finder.ts';

export type StaffRow = {
    maplify_source: string, maplify_id: number, created_at: string, lon: number, lat: number,
    comment: string, text: string, matched: boolean, drawn: boolean, places?: string[] | null,
};

export type Read = {name: string, kind?: string, lon?: number, lat?: number, unknown?: boolean, spans?: [number, number][], roles?: Role[]};

export const STAFF_POINTS = new URL('../read-path/fixtures/staff-points/reports.json', import.meta.url);

export function loadStaffPoints(): StaffRow[] {
    return JSON.parse(readFileSync(STAFF_POINTS, 'utf8')) as StaffRow[];
}

/** Great-circle distance in km. */
export function km(lon1: number, lat1: number, lon2: number, lat2: number): number {
    const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/**
 * Outlines of places other than waters, as the basemap publishes them (salish-sea/basemap#58): a
 * GeoJSON FeatureCollection whose features carry a name, a kind and the government's point.
 */
export type OutlineList = {features: {properties: {name: string, kind: string, lon: number, lat: number}, geometry: RegionList['features'][number]['geometry']}[]};

/** How far an outline's own point may be from the place the finder read for the two to be taken as one. */
const SAME_PLACE_KM = 5;
/** How far the place's point may lie off an outline of the same name. */
const BESIDE_KM = 2;

/**
 * The outlines, found by a place the finder read: the outline of its kind that its own point lies
 * in, whatever the outline's name (OpenStreetMap's Hat Island off Everett is GNIS's Gedney Island,
 * and a large island's two points can be 17 km apart, as Whidbey's are); else one of the same kind
 * and name (as words() reads it) that its point lies within 2 km of, or whose own point is within
 * 5 km of it. Otherwise the place keeps its point.
 */
/** How far a point is from an outline's edge, in km; 0 inside it. */
export type ToEdge = (lon: number, lat: number) => number;

export function outlines(list: OutlineList): (place: Read) => ToEdge | null {
    const norm = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const byName = new Map<string, {lon: number, lat: number, shape: WaterRegions, name: string}[]>();
    for (const f of list.features) {
        const key = `${f.properties.kind}\t${norm(f.properties.name)}`;
        (byName.get(key) ?? byName.set(key, []).get(key)!).push({lon: f.properties.lon, lat: f.properties.lat, name: f.properties.name, shape: waterRegions({features: [f]})});
    }
    const all = [...byName].flatMap(([key, os]) => os.map(o => ({kind: key.split('\t')[0]!, ...o})));
    return place => {
        if (place.lon === undefined || place.lat === undefined) return null;
        const inside = all.find(o => o.kind === place.kind && o.shape.distanceKm(o.name, place.lon!, place.lat!) === 0);
        const toEdge = (o: {name: string, shape: WaterRegions}): ToEdge => (lo, la) => o.shape.distanceKm(o.name, lo, la)!;
        if (inside) return toEdge(inside);
        // a large island's middle can fall in water: Whidbey's lies about 1 km off its land, in Holmes Harbor
        const sameName = byName.get(`${place.kind}\t${norm(place.name)}`) ?? [];
        const beside = sameName.map(o => ({o, d: toEdge(o)(place.lon!, place.lat!)})).filter(x => x.d <= BESIDE_KM).sort((a, b) => a.d - b.d)[0];
        if (beside) return toEdge(beside.o);
        const near = (byName.get(`${place.kind}\t${norm(place.name)}`) ?? [])
            .map(o => ({o, d: km(place.lon!, place.lat!, o.lon, o.lat)})).filter(x => x.d <= SAME_PLACE_KM).sort((a, b) => a.d - b.d);
        return near[0] ? toEdge(near[0].o) : null;
    };
}

/** The distance from the staff's point to a place read, and whether it was to an outline's edge. */
export function distance(regions: WaterRegions, place: Read, lon: number, lat: number, outlineOf?: (place: Read) => ToEdge | null): {km: number, edge: boolean} {
    // a water by the region it is, though the regions name it differently ("The Narrows" is Tacoma Narrows)
    const region = place.kind === 'water' && place.lon !== undefined && place.lat !== undefined ? regions.regionOf(place.name, place.lon, place.lat) ?? place.name : place.name;
    const toRegion = regions.distanceKm(region, lon, lat);
    if (toRegion !== null) return {km: toRegion, edge: true};
    const toEdge = outlineOf?.(place);
    if (toEdge) return {km: toEdge(lon, lat), edge: true};
    return {km: km(lon, lat, place.lon!, place.lat!), edge: false};
}

/** A report's reading: the place taken for where the animals were, its role there, and how far it is from the staff's point. */
export type Scored = {row: StaffRow, place: Read, role: Role, km: number, edge: boolean, nearestKm: number};

/**
 * Each report the finder places: the first place it read where the animals were (salish-i1a.3.13),
 * or failing that the first place it read, in whatever role; and the nearest of all it read.
 */
export function scoreRows(find: (text: string) => Read[], regions: WaterRegions, rows: readonly StaffRow[], outlineOf?: (place: Read) => ToEdge | null): Scored[] {
    return rows.flatMap(row => {
        const placed = find(row.text).filter(p => !p.unknown && p.lon !== undefined);
        if (!placed.length) return [];
        const ds = placed.map(p => distance(regions, p, row.lon, row.lat, outlineOf));
        // the place with the earliest mention where the animals were, not the first place with any such mention
        const where = placed.flatMap((p, i) => (p.spans ?? []).filter((_, j) => p.roles?.[j] === 'animals').map(([a]) => ({i, a})));
        const at = where.length ? where.reduce((x, y) => (y.a < x.a ? y : x)).i : 0;
        const role = where.length ? 'animals' : placed[0]!.roles?.[0] ?? 'animals';
        return [{row, place: placed[at]!, role, ...ds[at]!, nearestKm: Math.min(...ds.map(d => d.km))}];
    });
}

const median = (xs: number[]) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? (a.length % 2 ? a[(a.length - 1) / 2]! : (a[a.length / 2 - 1]! + a[a.length / 2]!) / 2) : NaN;
};
const share = (xs: number[], within: number) => xs.filter(x => x <= within).length / xs.length;

/** By the kind of the first place read: how many, the median distance, and the share within 1 km and 5 km. */
export function summarise(scored: readonly Scored[]) {
    const byKind = new Map<string, Scored[]>();
    for (const s of scored) { const k = s.place.kind ?? 'none'; (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(s); }
    return [...byKind].map(([kind, ss]) => {
        const d = ss.map(s => s.km);
        return {kind, reports: ss.length, medianKm: +median(d).toFixed(1), within1: +share(d, 1).toFixed(2), within5: +share(d, 5).toFixed(2)};
    }).sort((a, b) => b.reports - a.reports);
}

/**
 * By the role of the place taken: how many, the median distance, and the share within 2.5 km and
 * 5 km. A report whose places are all destinations, origins and the like has no place where the
 * animals were, and its reading is the first of them.
 */
export function byRole(scored: readonly Scored[]) {
    const roles = new Map<string, number[]>();
    for (const s of scored) (roles.get(s.role) ?? roles.set(s.role, []).get(s.role)!).push(s.km);
    return [...roles].map(([role, d]) => ({role, reports: d.length, medianKm: +median(d).toFixed(1), within2_5: +share(d, 2.5).toFixed(2), within5: +share(d, 5).toFixed(2)}))
        .sort((a, b) => b.reports - a.reports);
}

/**
 * The margin a reading of each kind of place claims around it (salish-quqf.8, step 4): the
 * distance from the place within which nine in ten of the staff's points of that kind fall,
 * chosen on the reports of even years and reported on those of odd years, so that the nine in
 * ten is not met by construction. Rounded up to the next half kilometre. An island measured to its
 * listed point is left out, since a margin around that point would mostly measure the island's
 * size; one measured to its outline counts. Only readings of where the animals were count
 * (salish-i1a.3.13): the area a destination or an observer's spot would claim is another question.
 */
export function margins(scored: readonly Scored[]) {
    const training = (s: Scored) => Number(s.row.created_at.slice(0, 4)) % 2 === 0;
    const byKind = new Map<string, Scored[]>();
    for (const s of scored) {
        const k = s.place.kind ?? 'none';
        if (s.role === 'animals' && (k !== 'island' || s.edge)) (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(s);
    }
    return [...byKind].map(([kind, ss]) => {
        const train = ss.filter(training).map(s => s.km).sort((a, b) => a - b);
        const test = ss.filter(s => !training(s)).map(s => s.km);
        const ninth = train[Math.ceil(train.length * 0.9) - 1] ?? NaN;
        const marginKm = Math.ceil(ninth * 2) / 2;
        return {kind, chosenOn: train.length, marginKm, testedOn: test.length, within: test.length && train.length ? +share(test, marginKm).toFixed(2) : NaN,
            within2_5: test.length ? +share(test, 2.5).toFixed(2) : NaN, over20: test.filter(d => d > 20).length};
    }).sort((a, b) => b.chosenOn + b.testedOn - a.chosenOn - a.testedOn);
}

if (import.meta.main) {
    const {loadFinder, loadOutlines, loadRegions} = await import('./place-lists.ts');
    const list = await loadOutlines();
    const scored = scoreRows(await loadFinder(), await loadRegions(), loadStaffPoints(), list ? outlines(list) : undefined);
    if (list) console.log(`${list.features.length} outlines; ${scored.filter(s => s.place.kind === 'island' && s.edge).length} of ${scored.filter(s => s.place.kind === 'island').length} island readings measured to one`);
    console.table(summarise(scored));
    console.table(byRole(scored));
    console.table(margins(scored));
    const far = scored.filter(s => s.km > 20).sort((a, b) => b.km - a.km);
    console.log(`${scored.length} reports placed; ${far.length} more than 20 km off`);
    for (const s of far) console.log(`${s.row.maplify_id}\t${s.km.toFixed(0)} km\t${s.place.name} <${s.place.kind}>\tnearest ${s.nearestKm.toFixed(0)}\t${s.row.text.slice(0, 120)}`);
}
