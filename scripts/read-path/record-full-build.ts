/**
 * Say that a full build has finished, for the smoke test that follows a deploy (salish-lwus).
 *
 *   node scripts/read-path/record-full-build.ts <release.json> <last-full-build.json> <exit status>
 *
 * fly/build.sh runs it at the end of a scheduled or boot build, never a save's, and Caddy
 * serves the file as /status/last-full-build.json. It names the commit the image was built
 * from, which the site build wrote into its release.json (vite.config.js), so that
 * scripts/wait-for-build.ts can tell the new machine's build from the old one's. It is
 * written whether the build passed or failed: it says only that the machine has finished,
 * and the smoke tests judge the site.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type FullBuild = {release: string, finished_at: string, exit_status: number};

export function recordFullBuild(releaseFile: string, out: string, exitStatus: number, now = new Date()): void {
    const {release} = JSON.parse(readFileSync(releaseFile, 'utf8')) as {release: string};
    const record: FullBuild = {release, finished_at: now.toISOString(), exit_status: exitStatus};
    mkdirSync(dirname(out), {recursive: true});
    // Renamed into place, so a reader never sees half a file. Full builds run one at a
    // time (fly/build.sh's ingest lock), so one temporary name is enough.
    writeFileSync(`${out}.tmp`, `${JSON.stringify(record)}\n`);
    renameSync(`${out}.tmp`, out);
}

if (import.meta.main) {
    const [releaseFile, out, status] = process.argv.slice(2);
    if (releaseFile === undefined || out === undefined || !/^\d+$/.test(status ?? '')) {
        console.error('usage: record-full-build.ts <release.json> <out.json> <exit status>');
        process.exit(2);
    }
    recordFullBuild(releaseFile, out, Number(status));
}
