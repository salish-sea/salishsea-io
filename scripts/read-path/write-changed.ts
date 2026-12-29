/**
 * Writing read-path files that are computed whole each run but rewritten only where they differ:
 * one file (the forecasts, decision 149), or a directory (the stretches, decision 125; the day
 * in brief, decision 138), and the marker each of those tasks writes so that the heartbeat
 * (scripts/ingest/heartbeat.ts) can tell when the task last ran.
 * A module of its own so a task that uses it doesn't take another task's code as its own.
 */
import * as path from 'node:path';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { recoverDir } from './replace-dir.ts';

/** The marker `writeMarked` writes in its directory on every run: the heartbeat reads its age. */
export const BUILT_FILE = 'built.json';

/** Write a marker saying a task finished at `now`, beside itself and renamed into place. */
export async function writeMarker(file: string, now: Date): Promise<void> {
    await writeFile(`${file}.partial`, JSON.stringify({built_at: now.toISOString()}));
    await rename(`${file}.partial`, file);
}

/**
 * Write one file only where its bytes differ, beside itself and renamed into place, so a reader
 * sees the old file or the new one and an unchanged file keeps its modification time (and a
 * browser's cached copy). Returns whether it wrote.
 */
export async function writeFileIfChanged(file: string, body: string): Promise<boolean> {
    const had = await readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
    });
    if (had === body) return false;
    const partial = `${file}.partial`;
    await writeFile(partial, body);
    await rename(partial, file);
    return true;
}

/**
 * Make `dir` hold exactly `files` (name to contents), touching only what differs: a file whose
 * bytes are already there is left alone, so its modification time (and a browser's cached
 * copy) stays, a changed one is written beside itself and renamed into place, and one that is
 * no longer wanted is removed. Returns how many were written and removed.
 */
export async function writeChanged(
    dir: string, files: ReadonlyMap<string, string>, keep: ReadonlySet<string> = new Set(),
): Promise<{written: number, removed: number}> {
    await recoverDir(dir);
    // what an earlier whole-directory swap or a killed run left beside it
    for (const beside of ['staging', 'previous']) await rm(`${dir}.${beside}`, {recursive: true, force: true});
    await mkdir(dir, {recursive: true});
    const existing = await readdir(dir);
    for (const name of existing) if (name.endsWith('.partial')) await rm(path.join(dir, name), {force: true});
    const had = new Set(existing.filter(name => !name.endsWith('.partial')));
    let written = 0, removed = 0;
    for (const [name, body] of files) if (await writeFileIfChanged(path.join(dir, name), body)) written++;
    for (const name of had) if (!files.has(name) && !keep.has(name)) { await rm(path.join(dir, name), {force: true}); removed++; }
    return {written, removed};
}

/**
 * `writeChanged`, then the marker, written last on every run once every file is written and
 * every gone one removed, so a run that fails partway leaves it as old as the last run that
 * finished: the heartbeat's signal. The marker counts among the files written.
 */
export async function writeMarked(
    dir: string, files: ReadonlyMap<string, string>, now: Date,
): Promise<{written: number, removed: number}> {
    const {written, removed} = await writeChanged(dir, files, new Set([BUILT_FILE]));
    await writeMarker(path.join(dir, BUILT_FILE), now);
    return {written: written + 1, removed};
}
