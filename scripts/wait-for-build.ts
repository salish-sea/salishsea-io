/**
 * Wait until production's machine has finished a full build of one commit (salish-lwus).
 *
 *   WAIT_FOR_COMMIT=<sha> node scripts/wait-for-build.ts
 *
 * The smoke workflow runs it between a deploy and its tests. A deploy switches the machine
 * before its first build of the new code has finished, and until then a page that moved
 * answers 404, a map link gets the generic preview, and the machine is too busy to answer
 * the card renderer in time. That build ends by writing /status/last-full-build.json
 * (scripts/read-path/record-full-build.ts), and this polls it until it names the commit.
 *
 * It never fails the job. When the limit passes, because the build is slow or broken or a
 * newer deploy has replaced the commit, it prints a warning and exits 0, and the tests
 * that follow decide the result.
 *
 * STATUS_URL, WAIT_LIMIT_SECONDS and WAIT_INTERVAL_SECONDS override the defaults, for
 * trying it against a local server.
 */

import type { FullBuild } from './read-path/record-full-build.ts';

const STATUS_URL = 'https://salishsea.io/status/last-full-build.json';
// The smoke job's timeout-minutes (.github/workflows/smoke.yml) has to hold this and the tests.
const LIMIT_SECONDS = 600;
const INTERVAL_SECONDS = 10;
const REQUEST_TIMEOUT_MS = 10_000;

/** One look at the status file: the build of this commit, or why it is not there yet. */
export type Look = {done: FullBuild} | {notYet: string};

export async function look(url: string, commit: string, get: typeof fetch = fetch): Promise<Look> {
    try {
        const response = await get(url, {cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
        if (!response.ok) return {notYet: `HTTP ${response.status}`};
        const body = await response.json() as Partial<FullBuild> | null;
        if (body?.release === commit) return {done: body as FullBuild};
        // Quoted, so that nothing the server sends can start a line of the log, where
        // GitHub reads `::` commands.
        return {notYet: `it names ${JSON.stringify(body?.release) ?? 'no commit'}`};
    } catch (error) {
        return {notYet: JSON.stringify(error instanceof Error ? error.message : String(error))};
    }
}

export type Clock = {now: () => number, sleep: (ms: number) => Promise<unknown>};
const realClock: Clock = {now: Date.now, sleep: ms => new Promise(resolve => setTimeout(resolve, ms))};

export async function waitForBuild(
    {url, commit, limitSeconds, intervalSeconds}: {url: string, commit: string, limitSeconds: number, intervalSeconds: number},
    get: typeof fetch = fetch,
    clock: Clock = realClock,
): Promise<Look> {
    const deadline = clock.now() + limitSeconds * 1000;
    while (true) {
        const seen = await look(url, commit, get);
        if ('done' in seen || clock.now() >= deadline) return seen;
        console.log(`not yet: ${seen.notYet}`);
        await clock.sleep(intervalSeconds * 1000);
    }
}

if (import.meta.main) {
    const commit = process.env['WAIT_FOR_COMMIT'];
    if (!commit) {
        console.error('WAIT_FOR_COMMIT must name the commit to wait for');
        process.exit(2);
    }
    const url = process.env['STATUS_URL'] || STATUS_URL;
    const limitSeconds = Number(process.env['WAIT_LIMIT_SECONDS'] || LIMIT_SECONDS);
    const intervalSeconds = Number(process.env['WAIT_INTERVAL_SECONDS'] || INTERVAL_SECONDS);
    console.log(`waiting up to ${limitSeconds}s for ${url} to name ${commit}`);
    const seen = await waitForBuild({url, commit, limitSeconds, intervalSeconds});
    if ('done' in seen) {
        const {finished_at, exit_status} = seen.done;
        console.log(`the build of ${commit} finished at ${JSON.stringify(finished_at)} with exit status ${JSON.stringify(exit_status)}`);
    } else {
        console.log(`::warning::No finished build of ${commit} after ${limitSeconds}s (${seen.notYet}). Running the tests anyway.`);
    }
}
