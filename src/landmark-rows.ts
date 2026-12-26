/**
 * The rows of data/reference/landmarks.tsv (decision 100), which the build's landmarks
 * (scripts/read-path/landmarks.ts) and the place finder's lists (src/finder-lists.ts) read.
 * Pure, so the browser can read them too.
 */

import { parseTsv } from './tsv.ts';

export const LANDMARK_COLUMNS = ['name', 'kind', 'source', 'lon', 'lat', 'reports', 'says'] as const;

/** A row of landmarks.tsv. `says` is what a card writes; an empty one is never a landmark. */
export type LandmarkRow = {
    name: string, kind: string, source: 'gazetteers' | 'osm' | 'gnis' | 'parks',
    lon: number | null, lat: number | null, reports: number, says: string | null,
};

export function parseLandmarks(tsv: string): LandmarkRow[] {
    return parseTsv(tsv, LANDMARK_COLUMNS).map(([name, kind, source, lon, lat, reports, says]) => {
        if (!name || !kind || !['gazetteers', 'gnis', 'osm', 'parks'].includes(source ?? ''))
            throw new Error(`landmarks.tsv: a row needs a name, a kind and a source of gazetteers, gnis, osm or parks: ${name}`);
        // A row placed by a list of OpenStreetMap's (osm, or the shore parks') carries no position, to keep the file out of the ODbL.
        const placed = source === 'gazetteers' || source === 'gnis';
        if (placed ? lon === null || lat === null : lon !== null || lat !== null)
            throw new Error(`landmarks.tsv: ${name}: a gazetteer or GNIS row has a position and an OpenStreetMap or park row has none`);
        return {name, kind, source: source as LandmarkRow['source'], lon: lon === null ? null : Number(lon), lat: lat === null ? null : Number(lat),
            reports: Number(reports ?? 0), says: says ?? null};
    });
}
