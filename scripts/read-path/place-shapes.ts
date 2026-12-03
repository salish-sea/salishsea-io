/**
 * The shape of a place a reading names (salish-i1a.3.18): a water's region from the basemap's
 * water regions, found by regionOf, or an island's outline from the basemap's outlines
 * (salish-sea/basemap#58). Other places have only their point. The scoring of the place finder
 * (scripts/gold/staff-points-score.ts) and the area a reading claims (reading-area.ts) both find
 * shapes here, so they agree on which shape a place has.
 */

import { waterRegions, type RegionList, type WaterRegions } from './water-regions.ts';

type Geometry = RegionList['features'][number]['geometry'];

/**
 * Outlines of places other than waters, as the basemap publishes them (salish-sea/basemap#58): a
 * GeoJSON FeatureCollection whose features carry a name, a kind and the government's point.
 */
export type OutlineList = {features: {properties: {name: string, kind: string, lon: number, lat: number}, geometry: Geometry}[]};

/** A place as a reading gives it. */
export type ShapedPlace = {name: string, kind?: string, lon?: number, lat?: number};

/** A shape: its name in the list it came from, its geometry, and a WaterRegions over it alone, to measure to its edge. */
export type Shape = {name: string, geometry: Geometry, edge: WaterRegions, kind?: string};

/**
 * The kinds of place that have a waterfront in place of an outline (decision 131): the stretch of
 * shore a report means by the town's name, which the basemap keeps by hand as two ends on the shore
 * and publishes as a band about 100 m wide across the shore, kind `waterfront` (salish-sea/basemap#58).
 */
export const WATERFRONT_KINDS: ReadonlySet<string> = new Set(['town', 'city', 'village', 'hamlet', 'neighbourhood']);

/** How far an outline's own point may be from the place the finder read for the two to be taken as one. */
const SAME_PLACE_KM = 5;
/** How far the place's point may lie off an outline of the same name. */
const BESIDE_KM = 2;

const norm = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function km(lon1: number, lat1: number, lon2: number, lat2: number): number {
    const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
}

const shapeOf = (name: string, geometry: Geometry): Shape => ({name, geometry, edge: waterRegions({features: [{properties: {name}, geometry}]})});

/**
 * The outline of a place the finder read: the outline of its kind that its own point lies in,
 * whatever the outline's name (OpenStreetMap's Hat Island off Everett is GNIS's Gedney Island, and
 * a large island's two points can be 17 km apart, as Whidbey's are); else one of the same kind and
 * name (as words() reads it) that its point lies within 2 km of, or whose own point is within 5 km
 * of it. Otherwise null, and the place keeps its point.
 *
 * A town (any of WATERFRONT_KINDS) has its waterfront: the one of its name whose own point, the
 * town's, is within 5 km of the place's. Never the waterfront its point lies in or beside, since
 * the town's point is inland and a neighbour's on the shore can lie in another town's band (Ruston,
 * on Tacoma's waterfront).
 */
export function outlineFinder(list: OutlineList): (place: ShapedPlace) => Shape | null {
    const byName = new Map<string, (Shape & {lon: number, lat: number, kind: string})[]>();
    for (const f of list.features) {
        const key = `${f.properties.kind}\t${norm(f.properties.name)}`;
        (byName.get(key) ?? byName.set(key, []).get(key)!).push({...shapeOf(f.properties.name, f.geometry), lon: f.properties.lon, lat: f.properties.lat, kind: f.properties.kind});
    }
    const all = [...byName.values()].flat();
    return place => {
        if (place.lon === undefined || place.lat === undefined) return null;
        const near = (kind: string) => (byName.get(`${kind}\t${norm(place.name)}`) ?? [])
            .map(o => ({o, d: km(place.lon!, place.lat!, o.lon, o.lat)})).filter(x => x.d <= SAME_PLACE_KM).sort((a, b) => a.d - b.d)[0]?.o ?? null;
        if (place.kind && WATERFRONT_KINDS.has(place.kind)) return near('waterfront');
        const toEdge = (o: Shape) => o.edge.distanceKm(o.name, place.lon!, place.lat!)!;
        const inside = all.find(o => o.kind === place.kind && toEdge(o) === 0);
        if (inside) return inside;
        // a large island's middle can fall in water: Whidbey's lies about 1 km off its land, in Holmes Harbor
        const sameName = byName.get(`${place.kind}\t${norm(place.name)}`) ?? [];
        const beside = sameName.map(o => ({o, d: toEdge(o)})).filter(x => x.d <= BESIDE_KM).sort((a, b) => a.d - b.d)[0];
        if (beside) return beside.o;
        return near(place.kind!);
    };
}

/**
 * The shape of a place: a water's region (by regionOf, so "The Narrows" is Tacoma Narrows), or an
 * island's outline or a town's waterfront when the outlines are given; null for any other place, or
 * one with no shape.
 * The islands an outline is joined to are reading-area.ts's to add, since it needs the other outlines.
 */
export function placeShapes(regionList: RegionList, outlineList: OutlineList | null): (place: ShapedPlace) => Shape | null {
    const regions = waterRegions(regionList);
    const geometryOf = new Map(regionList.features.map(f => [f.properties.name, f.geometry]));
    const outline = outlineList ? outlineFinder(outlineList) : null;
    return place => {
        if (place.lon === undefined || place.lat === undefined) return null;
        if (place.kind === 'water') {
            const name = regions.regionOf(place.name, place.lon, place.lat);
            return name ? shapeOf(name, geometryOf.get(name)!) : null;
        }
        if ((place.kind === 'island' || WATERFRONT_KINDS.has(place.kind ?? '')) && outline) return outline(place);
        return null;
    };
}
