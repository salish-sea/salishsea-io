/**
 * What the forecast scoring reads from the published site, kept under node_modules/.cache so
 * that a rerun fetches nothing: the day files and the basemap's water mask (the whole Salish
 * Sea, as the build fetches it). A day with no file is remembered as missing.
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

/** One day's file, from the cache or the site; null for a day the site has no file for. */
async function fetchDay(date: string): Promise<void> {
    const file = path.join(DAYS, `${date}.json`), missing = path.join(DAYS, `${date}.missing`);
    if (existsSync(file) || existsSync(missing)) return;
    const response = await fetch(`${SITE}/${date}.json`);
    if (response.status === 404 || response.status === 403) { save(missing, `${response.status}\n`); return; }
    if (!response.ok) throw new Error(`${date}: the site answered ${response.status}`);
    const body = await response.text();
    JSON.parse(body);
    save(file, body);
}

/** Fetches the days not yet cached, three at a time. */
export async function fetchDays(dates: readonly string[]): Promise<void> {
    mkdirSync(DAYS, {recursive: true});
    const queue = [...dates];
    await Promise.all([1, 2, 3].map(async () => {
        for (let date = queue.shift(); date !== undefined; date = queue.shift()) await fetchDay(date);
    }));
}

/** A cached day's reports, or null for a day with no file. `fetchDays` comes first. */
export function readDay(date: string): Record<string, unknown>[] | null {
    const file = path.join(DAYS, `${date}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

export async function wholeWaterGrid(): Promise<WaterGrid> {
    mkdirSync(CACHE, {recursive: true});
    const png = path.join(CACHE, 'water-mask.png'), json = path.join(CACHE, 'water-mask.json');
    if (!existsSync(png) || !existsSync(json)) {
        if (await fetchWaterMask(path.join(root, 'src/basemap-style.json'), png, json) === 'absent')
            throw new Error("the basemap style names no water mask");
    }
    return loadWaterGrid(png, json);
}
