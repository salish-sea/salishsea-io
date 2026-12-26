/**
 * Replays a day's forecasts as the build would have made them, every five minutes of its clock,
 * and prints what the runbook says of them: how many the file held, its size, and what a run of
 * scripts/read-path/forecasts.ts took.
 *
 *     node scripts/forecast/replay.ts [--without-hydrophones] <date>…
 *
 * For each date (Pacific) it takes the day file and the stretch file of that date and the day
 * before, which the run after midnight reads, the animals' names, and the basemap's water mask,
 * from the published site, and keeps them under node_modules/.cache. A day or stretch file is as
 * the site serves it now, so reports that came in late are in the replay from their own time on.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { DuckDBInstance } from '@duckdb/node-api';

import { CACHE, datesBetween, fetchDays, wholeWaterGrid } from './fetch.ts';

const SITE = 'https://salishsea.io/read-path';
const REPLAY = path.join(CACHE, 'replay');
const STEP_MIN = 5;

const args = process.argv.slice(2);
const hydrophones = !args.includes('--without-hydrophones');
const dates = args.filter(a => !a.startsWith('--'));
if (dates.length === 0) {
    console.error('usage: replay.ts [--without-hydrophones] <date>…');
    process.exit(2);
}

/** Fetches a file of the site's once; null where the site has none. */
async function cached(name: string): Promise<string | null> {
    const file = path.join(REPLAY, name);
    if (existsSync(file)) return file;
    const response = await fetch(`${SITE}/${name}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`the site answered ${response.status} for ${name}`);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, await response.text());
    return file;
}

/** The milliseconds of Pacific midnight at the start of a date. */
function midnight(date: string): number {
    const noon = new Date(`${date}T20:00:00Z`);
    const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23'}).format(noon));
    return Date.parse(`${date}T00:00:00Z`) + (20 - hour) * 3_600_000;
}

const before = (date: string) => datesBetween(new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), date)[0]!;
const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const median = (values: number[]) => sorted(values)[Math.floor(values.length / 2)]!;
const most = (values: number[]) => sorted(values).at(-1)!;

await wholeWaterGrid();
const mask = [path.join(CACHE, 'water-mask.png'), path.join(CACHE, 'water-mask.json')] as const;
const failed = await fetchDays(dates.flatMap(d => [before(d), d]));
if (failed.size) throw new Error(`could not fetch ${[...failed.keys()].join(', ')}`);
const names = await cached('animal-names.json');
if (!names) throw new Error('the site has no animals’ names');

const work = mkdtempSync(path.join(REPLAY, 'run-'));
try {
    const exportDir = path.join(work, 'export'), snapshot = path.join(work, 'snapshot.duckdb');
    for (const kind of ['days', 'stretches']) mkdirSync(path.join(exportDir, kind), {recursive: true});
    for (const date of dates.flatMap(d => [before(d), d])) {
        const day = path.join(CACHE, 'days', `${date}.json`);
        if (existsSync(day)) copyFileSync(day, path.join(exportDir, 'days', `${date}.json`));
        const stretches = hydrophones ? await cached(`stretches/${date}.json`) : null;
        if (stretches) copyFileSync(stretches, path.join(exportDir, 'stretches', `${date}.json`));
    }

    const db = await DuckDBInstance.create(':memory:');
    const conn = await db.connect();
    await conn.run(`ATTACH '${snapshot}' AS store`);
    await conn.run('CREATE SCHEMA store.snapshot');
    await conn.run('CREATE TABLE store.snapshot.animal_names (doc VARCHAR)');
    const docs = JSON.parse(readFileSync(names, 'utf8')) as Record<string, unknown>;
    for (const doc of (Array.isArray(docs) ? docs : Object.values(docs).find(Array.isArray) as unknown[]))
        await conn.run('INSERT INTO store.snapshot.animal_names VALUES ($1)', [JSON.stringify(doc)]);
    conn.closeSync();
    db.closeSync();

    for (const date of dates) {
        const counts: number[] = [], raw: number[] = [], packed: number[] = [], seconds: number[] = [], peakMb: number[] = [];
        let fetched = 0, last = '';
        for (let step = 0; step < 24 * 60 / STEP_MIN; step++) {
            const now = new Date(midnight(date) + step * STEP_MIN * 60_000).toISOString();
            // Until 01:00 the build reads yesterday's groups too.
            const days = step * STEP_MIN < 60 ? [before(date), date] : [date];
            const clock = await DuckDBInstance.create(':memory:');
            const to = await clock.connect();
            await to.run(`ATTACH '${snapshot}' AS store`);
            await to.run(`CREATE OR REPLACE TABLE store.snapshot.day_clock AS SELECT day, TIMESTAMPTZ '${now}' AS now
                FROM (VALUES ${days.map(d => `('${d}')`).join(', ')}) AS d(day)`);
            to.closeSync();
            clock.closeSync();
            const began = performance.now();
            const run = spawnSync('/usr/bin/time', ['-f', '%M', process.execPath, path.join(import.meta.dirname, '../read-path/forecasts.ts'),
                snapshot, '--water-mask', ...mask], {env: {...process.env, EXPORT_DIR: exportDir}, encoding: 'utf8'});
            seconds.push((performance.now() - began) / 1000);
            if (run.status !== 0) throw new Error(`${now}: ${run.stderr}`);
            peakMb.push(Number(run.stderr.trim().split('\n').at(-1)) / 1024);
            const text = readFileSync(path.join(exportDir, 'forecasts.json'), 'utf8');
            const size = zstdCompressSync(text).length;
            counts.push((JSON.parse(text) as {forecasts: unknown[]}).forecasts.length);
            raw.push(Buffer.byteLength(text) / 1000);
            packed.push(size / 1000);
            if (text !== last) fetched += size;
            last = text;
        }
        console.log(`${date}${hydrophones ? '' : ', without hydrophones'}: forecasts at most ${most(counts)}, median ${median(counts)}; `
            + `zstd KB at most ${most(packed).toFixed(1)}, median ${median(packed).toFixed(1)}; raw KB at most ${most(raw).toFixed(0)}, median ${median(raw).toFixed(0)}; `
            + `seconds at most ${most(seconds).toFixed(2)}, median ${median(seconds).toFixed(2)}; peak ${most(peakMb).toFixed(0)} MB; `
            + `${(fetched / 1e6).toFixed(2)} MB to fetch every change`);
    }
} finally {
    rmSync(work, {recursive: true, force: true});
}
