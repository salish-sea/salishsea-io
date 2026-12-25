/**
 * What the forecast scoring reads from the published site, kept under node_modules/.cache so
 * that a rerun fetches only what failed: the day files and the basemap's water mask (the whole Salish
 * Sea, as the build fetches it). A day the site has no file for (404) is remembered as missing.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { fetchWaterMask } from '../read-path/fetch-water-mask.ts';
import { loadWaterGrid } from '../read-path/water-mask.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';

const root = path.join(import.meta.dirname, '../..');
export const CACHE = path.join(root, 'node_modules/.cache/forecast');
const DAYS = path.join(CACHE, 'days');
const SITE = 'https://salishsea.io/read-path/days';

/** Every date from `first` to `last`, both ISO and both included. */
export function datesBetween(first: string, last: string): string[] {
    const out: string[] = [];
    for (let at = Date.parse(`${first}T00:00:00Z`); at <= Date.parse(`${last}T00:00:00Z`); at += 86_400_000)
        out.push(new Date(at).toISOString().slice(0, 10));
    return out;
}

/** Writes beside and renames, so a run cut off never leaves half a file that a rerun would trust. */
function save(file: string, body: string) {
    writeFileSync(`${file}.part`, body);
    renameSync(`${file}.part`, file);
}

/**
 * Brings one day's file into the cache. A day the site says it has no file for (404) is remembered
 * as missing; any other failure is thrown, and the day is asked for again on the next run.
 */
async function fetchDay(date: string): Promise<void> {
    const file = path.join(DAYS, `${date}.json`), missing = path.join(DAYS, `${date}.missing`);
    if (existsSync(file) || existsSync(missing)) return;
    const response = await fetch(`${SITE}/${date}.json`);
    if (response.status === 404) { save(missing, `${response.status}\n`); return; }
    if (!response.ok) throw new Error(`the site answered ${response.status}`);
    const body = await response.text();
    JSON.parse(body);
    save(file, body);
}

/** Fetches the days not yet cached, three at a time, and answers the ones that could not be fetched, with why. */
export async function fetchDays(dates: readonly string[]): Promise<Map<string, string>> {
    mkdirSync(DAYS, {recursive: true});
    const queue = [...dates], failed = new Map<string, string>();
    await Promise.all([1, 2, 3].map(async () => {
        for (let date = queue.shift(); date !== undefined; date = queue.shift()) {
            try {
                await fetchDay(date);
            } catch (error) {
                failed.set(date, error instanceof Error ? error.message : String(error));
                console.error(`${date}: ${failed.get(date)}`);
            }
        }
    }));
    return failed;
}

/** A cached day's reports, or null for a day not fetched. `fetchDays` comes first. */
export function readDay(date: string): Record<string, unknown>[] | null {
    const file = path.join(DAYS, `${date}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/**
 * The whole mask the site's style names now. The cached files are kept only while they hold what
 * the style's URLs are named for, so a new mask is fetched and nothing else is.
 */
export async function wholeWaterGrid(style = path.join(root, 'src/basemap-style.json'), cache = CACHE): Promise<WaterGrid> {
    mkdirSync(cache, {recursive: true});
    const png = path.join(cache, 'water-mask.png'), json = path.join(cache, 'water-mask.json');
    if (await fetchWaterMask(style, png, json) === 'absent') throw new Error("the basemap style names no water mask");
    return loadWaterGrid(png, json);
}
