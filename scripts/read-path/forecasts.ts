/**
 * Where each group reported in the current days may be (decision 149), as one file the browser
 * draws (src/forecast.ts reads it). The model is src/forecast-model.ts, which the scoring scores.
 *
 *   EXPORT_DIR=… node scripts/read-path/forecasts.ts <snapshot.duckdb> --water-mask <png> <json>
 *
 * Reads the day files and stretch files of the days snapshot.current_days names (today in
 * Pacific time, and yesterday until 01:00), the species' names from the snapshot, and the water
 * mask, and writes $EXPORT_DIR/forecasts.json:
 *
 *  - a forecast for each head of a track (`headBranches`, src/forecast-head.ts), of the kinds of
 *    animal the "Now" list is for, made from that branch's reports;
 *  - a forecast for each hydrophone and species with a detection, from the last one, keyed as
 *    the list keys that hydrophone's line.
 *
 * The current days choose what is read and nothing else: no time of the build or of the run is
 * written, so the same reports give the same bytes, and the file is rewritten only when they
 * differ.
 */
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

import { headBranches, forecastSpeedKmph } from '../../src/forecast-head.ts';
import { forecastsFileText, makeForecast, toWater } from '../../src/forecast-model.ts';
import type { Forecast } from '../../src/forecast.ts';
import { detectionsBySpecies, heardKey, isListed } from '../../src/now-list.ts';
import type { WaterGrid, LonLat } from '../../src/sea-distance.ts';
import { daySegments } from '../../src/segments.ts';
import type { Occurrence, StretchDay } from '../../src/types.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { loadWaterGrid } from './water-mask.ts';
import { writeFileIfChanged } from './write-changed.ts';

export const FORECASTS_FILE = 'forecasts.json';

/** One current day's files, as the build wrote them. */
export type CurrentDay = {reports: Record<string, unknown>[], stretches: StretchDay};

/** A species' scientific name, by its register entity, where the snapshot has one. */
export type ScientificNames = ReadonlyMap<string, string>;

/** The point a forecast starts from, or null for one off the mask or with no water near it. */
function startOf(grid: WaterGrid, {location: {lon, lat}}: Occurrence): LonLat | null {
    return grid.contains(lon!, lat!) ? toWater(grid, [lon!, lat!]) : null;
}

const isPosition = (o: Occurrence) => isListed(o) && o.location?.lon != null && o.location.lat != null;

function trackForecasts(grid: WaterGrid, rows: Record<string, unknown>[]): Forecast[] {
    const reports = rows.map(row => ({...row, observed_at_ms: Date.parse(row['observed_at'] as string)}) as unknown as Occurrence);
    return daySegments(reports).flatMap(segment => headBranches(segment, isPosition)).flatMap(earlier => {
        const lastPoint = startOf(grid, earlier[earlier.length - 1]!);
        if (!lastPoint) return [];
        const speedKmph = forecastSpeedKmph(earlier[0]!.taxon.scientific_name);
        return [makeForecast(grid, {earlier, speedKmph, lastPoint})];
    });
}

/**
 * A hydrophone's detections of each species, forecast from the last: as a track whose only
 * report is a bout at the hydrophone, ending then, within its hearing range.
 */
function hydrophoneForecasts(grid: WaterGrid, days: readonly CurrentDay[], names: ScientificNames): Forecast[] {
    const last = new Map<string, {at: number, species: string, hydrophone: StretchDay['hydrophones'][number]}>();
    for (const {stretches} of days) {
        for (const hydrophone of stretches.hydrophones) {
            for (const [species, ticks] of detectionsBySpecies(hydrophone, stretches, Infinity)) {
                const key = heardKey(hydrophone.id, species);
                const at = Math.max(...ticks.map(([seconds]) => seconds));
                if (at > (last.get(key)?.at ?? -Infinity)) last.set(key, {at, species, hydrophone});
            }
        }
    }
    return [...last].flatMap(([key, {at, species, hydrophone}]) => {
        const bout = {
            id: key, location: hydrophone.location, accuracy: hydrophone.hearing_range_m,
            observed_at_ms: at * 1000, observed_until: null,
        } as unknown as Occurrence;
        const lastPoint = startOf(grid, bout);
        if (!lastPoint) return [];
        const speedKmph = forecastSpeedKmph(names.get(species) ?? null);
        const {segment: _, ...forecast} = makeForecast(grid, {earlier: [bout], speedKmph, lastPoint});
        return [{...forecast, key}];
    });
}

/** Every forecast for the current days, in order of key. */
export function forecastsOfDays(grid: WaterGrid, days: readonly CurrentDay[], names: ScientificNames): Forecast[] {
    return [...days.flatMap(day => trackForecasts(grid, day.reports)), ...hydrophoneForecasts(grid, days, names)]
        .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** A day's file, parsed, or `none` where the day has no file. */
async function readDayFile<T>(file: string, none: T): Promise<T> {
    try {
        return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return none;
        throw error;
    }
}

export async function writeForecastsFile(
    snapshot: string, exportDir: string, grid: WaterGrid,
): Promise<{forecasts: number, hydrophones: number, days: string[], written: boolean}> {
    const {current, names} = await withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        const current = (await conn.runAndReadAll('SELECT day FROM store.snapshot.current_days ORDER BY day')).getRows() as [string][];
        const names = (await conn.runAndReadAll(`
            SELECT json_extract_string(doc, '$.entity_id'), json_extract_string(doc, '$.inaturalist_scientific_name')
            FROM store.snapshot.animal_names`)).getRows() as [string | null, string | null][];
        return {
            current: current.map(([day]) => day),
            names: new Map(names.flatMap(([id, name]) => id && name ? [[id, name] as const] : [])),
        };
    });
    const days = await Promise.all(current.map(async (day): Promise<CurrentDay> => ({
        reports: await readDayFile(path.join(exportDir, 'days', `${day}.json`), []),
        stretches: await readDayFile(path.join(exportDir, 'stretches', `${day}.json`), {hydrophones: [], stretches: [], species: {}}),
    })));
    const forecasts = forecastsOfDays(grid, days, names);
    const written = await writeFileIfChanged(path.join(exportDir, FORECASTS_FILE), forecastsFileText(grid, forecasts));
    return {forecasts: forecasts.length, hydrophones: forecasts.filter(f => f.segment === undefined).length, days: current, written};
}

export async function main(): Promise<void> {
    const [snapshot, flag, png, json, ...extra] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || flag !== '--water-mask' || !png || !json || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… forecasts.ts <snapshot.duckdb> --water-mask <png> <json>');
        process.exit(2);
    }
    const c = await writeForecastsFile(snapshot, exportDir, loadWaterGrid(png, json));
    console.log(`forecasts.json: ${c.forecasts} forecasts (${c.hydrophones} of hydrophones) for ${c.days.join(' and ')}, `
        + (c.written ? 'written' : 'unchanged'));
}

if (import.meta.main) {
    await main();
}
