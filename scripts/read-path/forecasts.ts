/**
 * Where each group reported or heard lately may be (decision 149), as one file the browser
 * draws (src/forecast.ts reads it). The model is src/forecast-model.ts, which the scoring scores.
 *
 *   EXPORT_DIR=… node scripts/read-path/forecasts.ts <snapshot.duckdb> --water-mask <png> <json>
 *
 * Reads the day files and stretch files of the days snapshot.day_clock names (today in Pacific
 * time, and yesterday until 01:00) and writes $EXPORT_DIR/forecasts.json:
 *
 *  - a forecast for each head of a track (`headBranches`, src/forecast-head.ts), of the kinds of
 *    animal the "Now" list is for, made from that branch's reports;
 *  - a forecast for each hydrophone and species with a detection, from the last one, keyed as
 *    the list keys that hydrophone's line.
 *
 * The clock's moment chooses what the file holds. A report or detection dated after it is
 * ignored, as the list ignores one after its own moment, and a group is written only if its
 * latest report ended no more than the last horizon before it, which is as long as the browser
 * can shade it. No time of the build or of the run is written, so while those groups and their
 * reports stay the same the file's bytes do too, and it is not rewritten. The species' names and
 * the water mask's picture are read only where there is a group to forecast; the mask's JSON
 * gives the file its grid either way.
 *
 * Then, last and on every run, it writes $EXPORT_DIR/forecasts-built.json, saying when the run
 * finished. forecasts.json can stay unchanged for hours, and the manifest does not wait for this
 * task, so that marker is what shows that the task has stopped succeeding.
 */
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

import { headBranches, forecastSpeedKmph, isPosition, speciesOf, type Head } from '../../src/forecast-head.ts';
import { forecastsFileText, LAST_HORIZON_MIN, latestEndOf, makeForecast, toWater } from '../../src/forecast-model.ts';
import type { Forecast } from '../../src/forecast.ts';
import { detectionsBySpecies, heardKey } from '../../src/now-list.ts';
import type { WaterGrid, LonLat } from '../../src/sea-distance.ts';
import { daySegments } from '../../src/segments.ts';
import type { Occurrence, StretchDay } from '../../src/types.ts';
import { withSnapshot } from './duckdb-budget.ts';
import { loadWaterGrid } from './water-mask.ts';
import { writeFileIfChanged, writeMarker } from './write-changed.ts';

export const FORECASTS_FILE = 'forecasts.json';

/**
 * The marker written on every run. The stretches' and the brief's are `built.json` inside their
 * own directories; the forecasts are one file at the top of the export, so theirs sits beside it.
 * Nothing in the build reads it.
 */
export const FORECASTS_BUILT_FILE = 'forecasts-built.json';

/** One current day's files, as the build wrote them. */
export type CurrentDay = {reports: Record<string, unknown>[], stretches: StretchDay};

/** A species' scientific name, by its register entity, where the snapshot has one. */
export type ScientificNames = ReadonlyMap<string, string>;

/** What one forecast is to be made from. */
export type Group = {
    /** The group's reports, oldest first; a hydrophone's is one bout, at its last detection. */
    earlier: Occurrence[],
    /** A hydrophone's line: its key, and the species heard, by its register entity. */
    heard?: {key: string, species: string},
};

function trackGroups(rows: Record<string, unknown>[], nowMs: number): Group[] {
    const reports = rows.map(row => ({...row, observed_at_ms: Date.parse(row['observed_at'] as string)}) as unknown as Occurrence);
    // Grouped and linked as the whole day is, and cut to the moment after, as the "Now" list
    // does. A report yet to come may hold the only `follows` of its track, and without it the
    // track's other reports would be linked in time order (`dayLinks` in src/track-links.ts).
    return daySegments(reports).flatMap(segment => {
        const occurrences = segment.occurrences.filter(o => o.observed_at_ms <= nowMs);
        return occurrences.length ? headBranches({...segment, occurrences}, isPosition) : [];
    }).map(earlier => ({earlier}));
}

/**
 * A hydrophone's detections of each species, to be forecast from the last: as a track whose
 * only report is a bout at the hydrophone, ending then, within its hearing range. The scoring of
 * hydrophones' forecasts (scripts/forecast/hydrophone-cases.ts) calls this too.
 */
export function hydrophoneGroups(days: readonly CurrentDay[], nowMs: number): Group[] {
    const last = new Map<string, {at: number, species: string, hydrophone: StretchDay['hydrophones'][number]}>();
    for (const {stretches} of days) {
        for (const hydrophone of stretches.hydrophones) {
            for (const [species, ticks] of detectionsBySpecies(hydrophone, stretches, nowMs)) {
                const key = heardKey(hydrophone.id, species);
                const at = Math.max(...ticks.map(([seconds]) => seconds));
                if (at > (last.get(key)?.at ?? -Infinity)) last.set(key, {at, species, hydrophone});
            }
        }
    }
    return [...last].map(([key, {at, species, hydrophone}]) => ({
        earlier: [{
            id: key, location: hydrophone.location, accuracy: hydrophone.hearing_range_m, area_m: hydrophone.hearing_range_m,
            observed_at_ms: at * 1000, observed_until: null,
        } as unknown as Occurrence],
        heard: {key, species},
    }));
}

/**
 * The groups of the current days that can still be shaded at `nowMs`: no report or detection
 * dated after it is forecast from, and a group whose latest report ended more than the last horizon before it is left out.
 */
export function groupsAt(days: readonly CurrentDay[], nowMs: number): Group[] {
    return [...days.flatMap(day => trackGroups(day.reports, nowMs)), ...hydrophoneGroups(days, nowMs)]
        .filter(group => latestEndOf(group) >= nowMs - LAST_HORIZON_MIN * 60_000);
}

/** What a group's forecast is made from, or null where it starts off the mask or with no water near. */
export function headOf(grid: WaterGrid, {earlier, heard}: Group, names: ScientificNames): Head | null {
    const {lon, lat} = earlier[earlier.length - 1]!.location;
    const lastPoint: LonLat | null = grid.contains(lon!, lat!) ? toWater(grid, [lon!, lat!]) : null;
    if (!lastPoint) return null;
    // A track's species is its first report's, as its travel speed is in the map's tracks and as the
    // scoring's cases have it, so that the measured distances are read by the species they were
    // read from. A later report may name the animals only loosely.
    const scientificName = heard ? names.get(heard.species) ?? null : earlier[0]!.taxon.scientific_name;
    return {earlier, species: speciesOf(scientificName), speedKmph: forecastSpeedKmph(scientificName), lastPoint};
}

/** A group's forecast, or none where it has no head. */
function forecastOf(grid: WaterGrid, group: Group, names: ScientificNames): Forecast[] {
    const head = headOf(grid, group, names);
    if (!head) return [];
    const forecast = makeForecast(grid, head);
    if (!group.heard) return [forecast];
    const {segment: _, ...rest} = forecast;
    return [{...rest, key: group.heard.key}];
}

/** The forecasts of these groups, in order of key. */
export function forecastsOfGroups(grid: WaterGrid, groups: readonly Group[], names: ScientificNames): Forecast[] {
    return groups.flatMap(group => forecastOf(grid, group, names))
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

/** Where the water mask is, and its picture's JSON, which alone says what grid the file is on. */
export type MaskFiles = {png: string, json: string};

export async function writeForecastsFile(
    snapshot: string, exportDir: string, mask: MaskFiles, now?: Date,
): Promise<{forecasts: number, hydrophones: number, days: string[], written: boolean}> {
    const clock = await withSnapshot(snapshot, {memory: '64MB'}, async conn =>
        (await conn.runAndReadAll('SELECT day, epoch_ms(now) FROM store.snapshot.day_clock ORDER BY day')).getRows() as [string, bigint][]);
    const current = clock.map(([day]) => day);
    const days = await Promise.all(current.map(async (day): Promise<CurrentDay> => ({
        reports: await readDayFile(path.join(exportDir, 'days', `${day}.json`), []),
        stretches: await readDayFile(path.join(exportDir, 'stretches', `${day}.json`), {hydrophones: [], stretches: [], species: {}}),
    })));
    // Every row of the clock holds the one moment.
    const groups = clock.length ? groupsAt(days, Number(clock[0]![1])) : [];
    let forecasts: Forecast[] = [];
    let grid: Pick<WaterGrid, 'spec'>;
    if (groups.length) {
        const names = await scientificNames(snapshot);
        const water = loadWaterGrid(mask.png, mask.json);
        forecasts = forecastsOfGroups(water, groups, names);
        grid = water;
    } else {
        grid = {spec: JSON.parse(await readFile(mask.json, 'utf8'))};
    }
    const written = await writeFileIfChanged(path.join(exportDir, FORECASTS_FILE), forecastsFileText(grid, forecasts));
    // Last, so that a run which fails leaves the marker as old as the last run that finished.
    await writeMarker(path.join(exportDir, FORECASTS_BUILT_FILE), now ?? new Date());
    return {forecasts: forecasts.length, hydrophones: forecasts.filter(f => f.segment === undefined).length, days: current, written};
}

async function scientificNames(snapshot: string): Promise<ScientificNames> {
    return withSnapshot(snapshot, {memory: '64MB'}, async conn => {
        const rows = (await conn.runAndReadAll(`
            SELECT json_extract_string(doc, '$.entity_id'), json_extract_string(doc, '$.inaturalist_scientific_name')
            FROM store.snapshot.animal_names`)).getRows() as [string | null, string | null][];
        return new Map(rows.flatMap(([id, name]) => id && name ? [[id, name] as const] : []));
    });
}

export async function main(): Promise<void> {
    const [snapshot, flag, png, json, ...extra] = process.argv.slice(2);
    const exportDir = process.env['EXPORT_DIR'];
    if (!snapshot || flag !== '--water-mask' || !png || !json || extra.length || !exportDir) {
        console.error('usage: EXPORT_DIR=… forecasts.ts <snapshot.duckdb> --water-mask <png> <json>');
        process.exit(2);
    }
    const c = await writeForecastsFile(snapshot, exportDir, {png, json});
    console.log(`forecasts.json: ${c.forecasts} forecasts (${c.hydrophones} of hydrophones) for ${c.days.join(' and ')}, `
        + (c.written ? 'written' : 'unchanged'));
}

if (import.meta.main) {
    await main();
}
