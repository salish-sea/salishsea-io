/**
 * Ingest heartbeat/freshness check (salishsea-io-89d.4 / decisions 011, 012).
 *
 * Reads the read-path build's ingest run log, which the Fly app serves at
 * /status/ingest-runs.json (scripts/read-path/ingest-runs.ts), and exits non-zero
 * when a silent-failure mode is live. Until salish-xv35.9 it read ingest.runs, which
 * Postgres's pg_cron ingest wrote; the checks are unchanged:
 *   - STALE:  the newest successful non-dry-run run for a source is older than
 *             FRESHNESS_MINUTES (or the source has no successful run at all).
 *             Catches a cron that stopped firing — the gap Sentry can't see,
 *             because a job that never runs throws no exception.
 *   - STUCK:  a run has started_at but no finished_at for longer than
 *             STUCK_MINUTES (decision 011's started-orphan pattern: the audit
 *             row is written outside the data txn, so a crashed/hung run leaves
 *             a visible orphan).
 *   - GAP:    within the last LOOKBACK_MINUTES, two consecutive runs for a
 *             source that were either successful or failed transiently were
 *             more than FRESHNESS_MINUTES apart. STALE only
 *             sees an outage that is still going on when the check happens to
 *             run, and this observer's schedule is best-effort: over 2026-08-23
 *             → 09-10 the median interval between checks was 68 minutes and the
 *             longest 12.5 hours, against a nominal 30. A 60-minute outage on
 *             2026-08-28 healed between two checks and was never seen
 *             (salish-oyf). ingest.runs keeps the history, so the check reads
 *             the worst gap since, not just the age now — detection no longer
 *             depends on when the observer runs.
 *   - UPSTREAM_OUTAGE: no successful run for UPSTREAM_MINUTES, while our side
 *             kept running and every failure was transient (decision 042's
 *             classifier, recorded on the row). The source is down, not us —
 *             iNaturalist's maintenance returns 503 for half an hour or more,
 *             which is not news until it has lasted long enough for the map to
 *             look stale (decision 060). Reported ongoing or healed, like the
 *             stale/gap pair above.
 *   - DEFECT: within the last LOOKBACK_MINUTES, a scheduled run failed for a
 *             reason of ours: not marked transient, and not killed by a restart.
 *             A defect that fails some runs while others succeed trips none of
 *             the checks above, and those are the failures decision 042 keeps
 *             reported (salish-849s).
 *
 * STALE and GAP measure OUR pipeline, so a transient failure counts as a sign
 * of life there: the cron fired, the function ran, it recorded an outcome, and
 * the fault was upstream. A failure that is not transient does not count — a
 * defect that keeps every run failing is ours, and trips at FRESHNESS_MINUTES.
 *
 * Invoked by .github/workflows/ingest-heartbeat.yml on a schedule, reading
 * RUNS_URL. Ages are measured against this checker's clock, not the file's
 * written_at: a build that stopped entirely stops rewriting the file, and must read
 * as stale rather than as fresh at the moment it stopped.
 *
 * On trip: writes a human-readable report to dist/ingest/heartbeat-report.txt
 * (the workflow files it as a GitHub issue) and exits 1.
 */

import { mkdirSync, writeFileSync } from 'node:fs';

import { INTERRUPTED, type RunsFile } from '../read-path/ingest-runs.ts';

// ---------------------------------------------------------------------------
// Constants (env-overridable; the workflow sets both explicitly)
// ---------------------------------------------------------------------------

const REPORT_PATH = 'dist/ingest/heartbeat-report.txt';

/** Where the build publishes its run log. */
const RUNS_URL = process.env['RUNS_URL'] ?? 'https://salishsea.io/status/ingest-runs.json';
/** Present, with `since`, only while the machine is in maintenance mode (fly/start.sh). */
const MAINTENANCE_URL = process.env['MAINTENANCE_URL'] ?? 'https://salishsea.io/status/maintenance.json';
/** How long a maintenance window may run before it is a finding of its own. */
const MAINTENANCE_MINUTES = Number(process.env['MAINTENANCE_MINUTES'] ?? 24 * 60);

/** What the build last published, written after every other file. */
const MANIFEST_URL = process.env['MANIFEST_URL'] ?? 'https://salishsea.io/read-path/manifest.json';

/** Builds run every five minutes; half an hour of nothing published is six missed. */
const PUBLISHED_MINUTES = Number(process.env['PUBLISHED_MINUTES'] ?? 30);

/**
 * The archive's checksum, rewritten with the archive (scripts/read-path/dwca.ts), at the
 * address GBIF reads — served by the Fly app since 2026-10-04 (salish-xv35.9).
 */
const ARCHIVE_URL = process.env['ARCHIVE_URL'] ?? 'https://salishsea.io/dwca/salishsea-occurrences-v1.zip.sha256';

/** Rebuilt at least daily; a little over a day allows for the build that crosses midnight UTC. */
const ARCHIVE_MINUTES = Number(process.env['ARCHIVE_MINUTES'] ?? 26 * 60);

/**
 * The file the stretches task writes on every run (scripts/read-path/stretches.ts, decision
 * 125), at the address the site serves it from. The task runs at least daily and is not a
 * manifest input, so nothing else would say it had been failing for a week.
 */
const STRETCHES_URL = process.env['STRETCHES_URL'] ?? 'https://salishsea.io/read-path/stretches/built.json';

/** As the archive's: written at least daily, with the build that crosses midnight UTC allowed for. */
const STRETCHES_MINUTES = Number(process.env['STRETCHES_MINUTES'] ?? 26 * 60);

/** The day in brief's marker (scripts/read-path/brief.ts, decision 138), for the stretches' reason. */
const BRIEF_URL = process.env['BRIEF_URL'] ?? 'https://salishsea.io/read-path/brief/built.json';

/** As the stretches'. */
const BRIEF_MINUTES = Number(process.env['BRIEF_MINUTES'] ?? 26 * 60);

/**
 * The marker the forecasts task writes on every run (scripts/read-path/forecasts.ts, decision 149).
 * The task is not a manifest input, so the build goes on publishing while it fails.
 */
const FORECASTS_URL = process.env['FORECASTS_URL'] ?? 'https://salishsea.io/read-path/forecasts-built.json';

/** As the manifest's: the task runs in every build, so half an hour is six missed. */
const FORECASTS_MINUTES = Number(process.env['FORECASTS_MINUTES'] ?? 30);

/**
 * Sources the ingest pipeline must keep fresh. The register too (decision 064): the build
 * asks for its newest release every run, and a run that fails without being transient —
 * an edition refused because it would un-name Maplify sightings — is a curator's to fix.
 */
export const SOURCES = ['maplify', 'inaturalist', 'orcasound', 'orcasound-detections', 'orcahello', 'register'] as const;

/** Cron fires every 5 min; 30 min of no success = 6 consecutive missed/failed runs. */
const FRESHNESS_MINUTES = Number(process.env['FRESHNESS_MINUTES'] ?? 30);

/**
 * An ingest run takes seconds to minutes; one still unfinished after this, with no
 * later run to close it (ingest-runs.ts), means the build has stopped mid-run.
 */
const STUCK_MINUTES = Number(process.env['STUCK_MINUTES'] ?? 15);

/**
 * How far back the gap check looks. Must exceed the longest interval between two
 * checks, or a gap can fall between them unseen — 12.5 hours observed, so a day.
 * The price is that a healed gap keeps tripping until it ages out of the window;
 * the workflow closes the issue again once a check passes.
 */
const LOOKBACK_MINUTES = Number(process.env['LOOKBACK_MINUTES'] ?? 24 * 60);

/**
 * How long a source may be down — every run failing transiently — before it is
 * news (decision 060). The ten-day window re-covers any outage shorter than
 * that, so this is not about data loss; it is about a person noticing the map
 * has gone stale before a visitor does.
 */
const UPSTREAM_MINUTES = Number(process.env['UPSTREAM_MINUTES'] ?? 6 * 60);

// ---------------------------------------------------------------------------
// Functional core — pure evaluation over already-fetched rows
// ---------------------------------------------------------------------------

export type Thresholds = {
    readonly freshnessMinutes: number;
    readonly stuckMinutes: number;
    readonly upstreamMinutes: number;
    /** How old the published files may be; unchecked when absent. */
    readonly publishedMinutes?: number;
    /** How old the Darwin Core archive may be; unchecked when absent. */
    readonly archiveMinutes?: number;
    /** How old the stretches' marker file may be; unchecked when absent. */
    readonly stretchesMinutes?: number;
    /** How old the day in brief's marker file may be; unchecked when absent. */
    readonly briefMinutes?: number;
    /** How long ago the forecasts task may have last finished; unchecked when absent. */
    readonly forecastsMinutes?: number;
};

export type SuccessAt = {
    readonly source: string;
    readonly finishedAt: Date;
};

/** A failed run the fetch layer classified as transient (decision 042). */
export type TransientFailureAt = SuccessAt;

/** A scheduled run that failed for a reason of ours, with what it said. */
export type DefectAt = SuccessAt & {readonly id: number, readonly error: string};

export type LastSuccess = {
    readonly source: string;
    readonly finishedAt: Date;
};

export type OrphanRun = {
    readonly id: number;
    readonly source: string;
    readonly trigger: string;
    readonly dryRun: boolean;
    readonly startedAt: Date;
};

export type HeartbeatInput = {
    /** DB server clock at query time — the reference for all age math. */
    readonly now: Date;
    /** Newest successful non-dry-run finished_at per source (absent = never succeeded). */
    readonly lastSuccesses: readonly LastSuccess[];
    /** All runs with no finished_at, oldest first. */
    readonly orphans: readonly OrphanRun[];
    /**
     * Every successful non-dry-run finish inside the lookback window, plus the
     * newest one before it per source so a gap straddling the window's start
     * is measured whole. Any order; the predicate sorts.
     */
    readonly recentSuccesses: readonly SuccessAt[];
    /**
     * Every transient non-dry-run failure since the earliest success in
     * recentSuccesses for its source, or, for a source with no success before
     * the window, inside the window plus the newest one before it. Together the
     * two lists hold every sign of life from one point on, without holes.
     */
    readonly recentTransientFailures: readonly TransientFailureAt[];
    /**
     * Every scheduled run inside the lookback window that failed for a reason of ours:
     * not marked transient, and not the marker a restart leaves on a run it killed. These
     * are the failures decision 042 keeps reported, which come between successes and so
     * trip no other check. Absent when not checked.
     */
    readonly recentDefects?: readonly DefectAt[];
    /**
     * When the build last published: the manifest's snapshot time, which the build
     * writes after the files the manifest waits for (stelis/salishsea.rkt). Null when
     * nothing is published; absent when not checked.
     */
    readonly publishedAt?: Date | null;
    /** When the build last wrote the Darwin Core archive; null when there is none. */
    readonly archivedAt?: Date | null;
    /** When the build last ran the stretches task (the marker file's Last-Modified); null when there is none. */
    readonly stretchesAt?: Date | null;
    /** When the build last ran the brief task (the marker file's Last-Modified); null when there is none. */
    readonly briefAt?: Date | null;
    /** When the forecasts task last finished (the marker's built_at); null when there is none. */
    readonly forecastsAt?: Date | null;
};

export type Finding = {
    readonly kind: 'never_succeeded' | 'stale' | 'stuck' | 'gap' | 'upstream_outage' | 'unpublished' | 'archive_stale' | 'stretches_stale' | 'brief_stale'
        | 'forecasts_stale'
        | 'maintenance_overrun' | 'defect';
    readonly source: string;
    readonly message: string;
};

const minutesBetween = (from: Date, to: Date): number =>
    Math.round((to.getTime() - from.getTime()) / 60_000);

/**
 * Maintenance mode (salish-xv35.24): the machine is serving its last published files
 * with the builds paused on purpose, since `since`. Every other check would trip, and
 * none of them is news, so the heartbeat reports the window instead — unless it has
 * run past `limitMinutes`, which is the one thing worth an issue: a window someone
 * forgot to close.
 */
export function maintenanceFinding(since: Date, now: Date, limitMinutes: number): Finding | null {
    const minutes = minutesBetween(since, now);
    if (minutes <= limitMinutes) return null;
    return {
        kind: 'maintenance_overrun', source: 'build',
        message: `the machine has been in maintenance mode for ${minutes}m (since ${since.toISOString()}), `
            + `longer than ${limitMinutes}m: builds are paused and the published files are ageing`,
    };
}

/**
 * The heartbeat predicate. Healthy = empty array. An orphan younger than
 * stuckMinutes is a run legitimately in flight and produces no finding; ages
 * exactly at a threshold do not trip (strictly-older-than semantics).
 */
export function evaluateHeartbeat(input: HeartbeatInput, thresholds: Thresholds): Finding[] {
    const findings: Finding[] = [];
    const bySource = new Map(input.lastSuccesses.map((s) => [s.source, s.finishedAt]));
    const finishesOf = (rows: readonly SuccessAt[], source: string): Date[] =>
        rows
            .filter((r) => r.source === source)
            .map((r) => r.finishedAt)
            .sort((a, b) => a.getTime() - b.getTime());

    for (const source of SOURCES) {
        const lastSuccess = bySource.get(source);
        if (lastSuccess === undefined) {
            findings.push({
                kind: 'never_succeeded',
                source,
                message: `no successful (non-dry-run) ${source} run recorded at all`,
            });
            continue;
        }

        const successes = finishesOf(input.recentSuccesses, source);
        // Signs that our side ran: a success, or a failure that was upstream's.
        const alive = [...successes, ...finishesOf(input.recentTransientFailures, source)]
            .sort((a, b) => a.getTime() - b.getTime());

        // Holes on our side, healed. The interval from the newest sign of life
        // to now is the stale check below, not a gap: a gap is over by
        // definition, so it is reported as healed, with when.
        const ourGaps: [Date, Date][] = [];
        for (let i = 1; i < alive.length; i++) {
            const from = alive[i - 1]!;
            const to = alive[i]!;
            const gapMinutes = minutesBetween(from, to);
            if (gapMinutes > thresholds.freshnessMinutes) {
                ourGaps.push([from, to]);
                findings.push({
                    kind: 'gap',
                    source,
                    message:
                        `no ${source} run succeeded, or failed for an upstream reason, for ` +
                        `${gapMinutes}m, between ${from.toISOString()} and ${to.toISOString()} ` +
                        `(threshold ${thresholds.freshnessMinutes}m); healed ` +
                        `${minutesBetween(to, input.now)}m ago`,
                });
            }
        }
        // A hole of our own inside an interval without success makes the
        // interval ours, and it is already reported; the source is not to blame.
        const oursWithin = (from: Date, to: Date) =>
            ourGaps.some(([f, t]) => f >= from && t <= to);

        // Our pipeline, now. If it has stopped, that is the finding, and how
        // long ago the source last succeeded adds nothing.
        const newest = alive.at(-1);
        const lastAlive = newest !== undefined && newest > lastSuccess ? newest : lastSuccess;
        const aliveAge = minutesBetween(lastAlive, input.now);
        const successAge = minutesBetween(lastSuccess, input.now);
        if (aliveAge > thresholds.freshnessMinutes) {
            findings.push({
                kind: 'stale',
                source,
                message:
                    lastAlive === lastSuccess
                        ? `newest successful ${source} run finished ${successAge}m ago ` +
                          `(threshold ${thresholds.freshnessMinutes}m)`
                        : `newest successful ${source} run finished ${successAge}m ago, and no run ` +
                          `has failed for an upstream reason in the last ${aliveAge}m either ` +
                          `(threshold ${thresholds.freshnessMinutes}m)`,
            });
        } else if (successAge > thresholds.upstreamMinutes && !oursWithin(lastSuccess, input.now)) {
            findings.push({
                kind: 'upstream_outage',
                source,
                message:
                    `${source} has been unavailable for ${successAge}m: every run since ` +
                    `${lastSuccess.toISOString()} failed transiently (threshold ${thresholds.upstreamMinutes}m)`,
            });
        }

        // The source, healed.
        for (let i = 1; i < successes.length; i++) {
            const from = successes[i - 1]!;
            const to = successes[i]!;
            const gapMinutes = minutesBetween(from, to);
            if (gapMinutes > thresholds.upstreamMinutes && !oursWithin(from, to)) {
                findings.push({
                    kind: 'upstream_outage',
                    source,
                    message:
                        `${source} was unavailable for ${gapMinutes}m, between ` +
                        `${from.toISOString()} and ${to.toISOString()}, every run failing ` +
                        `transiently (threshold ${thresholds.upstreamMinutes}m); healed ` +
                        `${minutesBetween(to, input.now)}m ago`,
                });
            }
        }
    }

    // A defect fails some runs while others succeed, as the pagination bug did 32 times
    // in five days without ever failing twice in a row (decision 042), so nothing above
    // sees it. One finding per source, naming the newest; the run log has the rest.
    for (const source of SOURCES) {
        const defects = (input.recentDefects ?? []).filter((d) => d.source === source)
            .sort((a, b) => a.finishedAt.getTime() - b.finishedAt.getTime());
        const newest = defects.at(-1);
        if (newest === undefined) continue;
        findings.push({
            kind: 'defect',
            source,
            message:
                `${defects.length} scheduled ${source} run${defects.length === 1 ? '' : 's'} failed for a reason ` +
                `of ours in the lookback window; the newest, #${newest.id}, ` +
                `${minutesBetween(newest.finishedAt, input.now)}m ago: ${newest.error.slice(0, 300)}`,
        });
    }

    for (const orphan of input.orphans) {
        const ageMinutes = minutesBetween(orphan.startedAt, input.now);
        if (ageMinutes > thresholds.stuckMinutes) {
            findings.push({
                kind: 'stuck',
                source: orphan.source,
                message:
                    `run #${orphan.id} (${orphan.source}, trigger=${orphan.trigger}` +
                    `${orphan.dryRun ? ', dry-run' : ''}) started ${ageMinutes}m ago ` +
                    `and never finished (threshold ${thresholds.stuckMinutes}m)`,
            });
        }
    }

    // The day files wait on the ingests and the derivation; a task that fails
    // after the ingests (a gate refusing a register edition, a derivation running out
    // of memory) leaves the ingests fresh and the map frozen. The manifest is written
    // after the day files and the rest of what it waits for, so its age is how long
    // those have stood still, whatever the reason.
    if (input.publishedAt !== undefined && thresholds.publishedMinutes !== undefined) {
        const age = input.publishedAt === null ? null : minutesBetween(input.publishedAt, input.now);
        if (age === null || age > thresholds.publishedMinutes) {
            findings.push({
                kind: 'unpublished',
                source: 'read-path',
                message: age === null
                    ? 'the read-path build has published nothing'
                    : `the read-path build last published ${age}m ago (threshold ${thresholds.publishedMinutes}m)`,
            });
        }
    }
    // The archive is rebuilt whenever its data or the date moves, so it is never more
    // than a day old while the build works; it is not a published file the manifest
    // waits on, so its age is checked on its own.
    if (input.archivedAt !== undefined && thresholds.archiveMinutes !== undefined) {
        const age = input.archivedAt === null ? null : minutesBetween(input.archivedAt, input.now);
        if (age === null || age > thresholds.archiveMinutes) {
            findings.push({
                kind: 'archive_stale',
                source: 'dwca',
                message: age === null
                    ? 'the Darwin Core archive has not been written'
                    : `the Darwin Core archive was last written ${age}m ago (threshold ${thresholds.archiveMinutes}m)`,
            });
        }
    }
    // The stretches of Orcasound detections and the day in brief are not published files the
    // manifest waits on either, and their tasks run at least daily, so a marker older than that
    // means the task fails.
    const markers = [
        {at: input.stretchesAt, minutes: thresholds.stretchesMinutes, kind: 'stretches_stale', source: 'stretches',
         what: 'the stretches of Orcasound detections'},
        {at: input.briefAt, minutes: thresholds.briefMinutes, kind: 'brief_stale', source: 'brief',
         what: "the day in brief's files"},
    ] as const;
    for (const {at, minutes, kind, source, what} of markers) {
        if (at === undefined || minutes === undefined) continue;
        const age = at === null ? null : minutesBetween(at, input.now);
        if (age === null || age > minutes) {
            findings.push({
                kind, source,
                message: age === null
                    ? `${what} have not been written`
                    : `${what} were last written ${age}m ago (threshold ${minutes}m)`,
            });
        }
    }
    // The forecasts are not waited on either, but their task runs in every build, so their
    // marker is held to a threshold like the manifest's.
    if (input.forecastsAt !== undefined && thresholds.forecastsMinutes !== undefined) {
        const age = input.forecastsAt === null ? null : minutesBetween(input.forecastsAt, input.now);
        if (age === null || age > thresholds.forecastsMinutes) {
            findings.push({
                kind: 'forecasts_stale',
                source: 'forecasts',
                message: age === null
                    ? 'the forecasts task has not recorded a finished run'
                    : `the forecasts task last finished ${age}m ago (threshold ${thresholds.forecastsMinutes}m)`,
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// Shell — fetch, evaluate, report
// ---------------------------------------------------------------------------

/**
 * The checks' input from the build's run log, as of `now`: each source's last success,
 * the runs still unfinished, and the successes and transient failures inside the
 * lookback window plus the newest of each before it per source, so the first
 * in-window interval is measured from a real event rather than from the window's edge.
 */
export function heartbeatInput(file: RunsFile, now: Date, lookbackMinutes = LOOKBACK_MINUTES): HeartbeatInput {
    const windowStart = now.getTime() - lookbackMinutes * 60_000;
    const finishes = (keep: (r: RunsFile['runs'][number]) => boolean): SuccessAt[] => {
        const rows = file.runs.filter(r => r.finished_at !== null && keep(r))
            .map(r => ({source: r.source, finishedAt: new Date(r.finished_at!)}));
        const inside = rows.filter(r => r.finishedAt.getTime() > windowStart);
        const before = new Map<string, SuccessAt>();
        for (const r of rows.filter(r => r.finishedAt.getTime() <= windowStart)) {
            const seen = before.get(r.source);
            if (!seen || seen.finishedAt < r.finishedAt) before.set(r.source, r);
        }
        return [...inside, ...before.values()];
    };
    const successes = finishes(r => r.outcome === 'success');
    // Signs of life are measured from the newest success before the window, so every
    // transient failure since it is kept, not just the newest. With only the newest, an
    // older failure sat beside that success with the successes between them dropped,
    // which read as a gap (#764); and failures straddling the window's start left a hole
    // between the success and the newest of them.
    const anchor = new Map(successes
        .filter(s => s.finishedAt.getTime() <= windowStart)
        .map(s => [s.source, s.finishedAt.getTime()]));
    const transientFailures = file.runs
        .filter(r => r.finished_at !== null && r.outcome === 'failed' && r.transient === true)
        .map(r => ({source: r.source, finishedAt: new Date(r.finished_at!)}));
    const newestFailureBefore = new Map<string, SuccessAt>();
    for (const r of transientFailures.filter(r => r.finishedAt.getTime() <= windowStart && !anchor.has(r.source))) {
        const seen = newestFailureBefore.get(r.source);
        if (!seen || seen.finishedAt < r.finishedAt) newestFailureBefore.set(r.source, r);
    }
    const recentTransientFailures = [
        ...transientFailures.filter(r => r.finishedAt.getTime() > (anchor.get(r.source) ?? windowStart)),
        ...newestFailureBefore.values(),
    ];
    return {
        now,
        lastSuccesses: Object.entries(file.last_success)
            .map(([source, at]) => ({source, finishedAt: new Date(at!)})),
        orphans: file.runs.filter(r => r.finished_at === null).map(r => ({
            id: r.id, source: r.source, trigger: r.trigger, dryRun: false, startedAt: new Date(r.started_at),
        })),
        recentSuccesses: successes,
        recentTransientFailures,
        // A manual run fails loudly at the person running it, so only the schedule's count.
        recentDefects: file.runs
            .filter(r => r.trigger === 'cron' && r.outcome === 'failed' && r.transient === false
                && r.finished_at !== null && new Date(r.finished_at).getTime() > windowStart
                && !(r.error ?? '').startsWith(INTERRUPTED))
            .map(r => ({source: r.source, finishedAt: new Date(r.finished_at!), id: r.id, error: r.error ?? ''})),
    };
}

/** When the build last published, or null when it has published nothing. */
export async function fetchPublishedAt(url = MANIFEST_URL): Promise<Date | null> {
    return fetchTimeIn(url, 'snapshot_taken_at');
}

/** When the forecasts task last finished, or null when it never has. */
export async function fetchForecastsAt(url = FORECASTS_URL): Promise<Date | null> {
    return fetchTimeIn(url, 'built_at');
}

/**
 * The time a published JSON file states in `field`, or null when there is no file. Read from the
 * body rather than from Last-Modified, for the checks held to half an hour.
 */
async function fetchTimeIn(url: string, field: string): Promise<Date | null> {
    const response = await fetch(url, {signal: AbortSignal.timeout(30_000)});
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const stated = (await response.json() as Record<string, unknown>)[field];
    const at = typeof stated === 'string' ? new Date(stated) : new Date(NaN);
    // An unreadable time would make every age NaN and quietly pass the check.
    if (Number.isNaN(at.getTime())) throw new Error(`${url}: no readable ${field}`);
    return at;
}

/** When the archive was last written (its Last-Modified), or null when there is none. */
export async function fetchArchivedAt(url = ARCHIVE_URL): Promise<Date | null> {
    const response = await fetch(url, {method: 'HEAD', signal: AbortSignal.timeout(30_000)});
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const at = new Date(response.headers.get('last-modified') ?? NaN);
    if (Number.isNaN(at.getTime())) throw new Error(`${url}: no readable Last-Modified`);
    return at;
}

/**
 * When a task that writes a marker last ran (the marker's Last-Modified), or null when there is
 * none: a 404, as before the task's first run, or a response with no Last-Modified.
 */
export async function fetchMarkerAt(url: string): Promise<Date | null> {
    const response = await fetch(url, {method: 'HEAD', signal: AbortSignal.timeout(30_000)});
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const modified = response.headers.get('last-modified');
    if (modified === null) return null;
    const at = new Date(modified);
    if (Number.isNaN(at.getTime())) throw new Error(`${url}: no readable Last-Modified`);
    return at;
}

/** The run log, or an error naming what went wrong: the build unreachable is itself an alarm. */
export async function fetchRuns(url = RUNS_URL): Promise<RunsFile> {
    const response = await fetch(url, {signal: AbortSignal.timeout(30_000)});
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const file = await response.json() as RunsFile;
    if (file.version !== 1) throw new Error(`${url}: unknown version ${String(file.version)}`);
    return file;
}

function reportBody(findings: readonly Finding[], input: HeartbeatInput): string {
    const lines = findings.map((f) => `- [${f.kind}] ${f.message}`).join('\n');
    return (
        `Ingest heartbeat tripped at ${input.now.toISOString()}\n\n` +
        `${lines}\n\n` +
        `stale / never_succeeded: the read-path build on the Fly app has stopped\n` +
        `producing successful runs for that source. stuck: a run started and nothing has\n` +
        `run since to close it; the build has stopped mid-run. gap: it stopped and started\n` +
        `again between two checks; the outage is over, but it happened, and this is the\n` +
        `only place it will be reported. A gap keeps tripping until it is older than the\n` +
        `lookback window; the issue closes itself once a check passes.\n` +
        `upstream_outage: our side kept running, but every run failed because the source\n` +
        `was unavailable, for longer than we tolerate (decision 060). Check the source's\n` +
        `status before ours. While a source is down the map keeps everything else current\n` +
        `and that source's last good copy.\n` +
        `unpublished: the ingests may be fine, but nothing after them finished: a gate\n` +
        `refused (maplify-names: the register stopped naming sightings it used to; fix the\n` +
        `register) or a task failed. The map is frozen at the last published build until it\n` +
        `passes; \`fly logs -a salishsea-io\` names the task.\n` +
        `archive_stale: the Darwin Core archive (the dwca task) has not been rebuilt in over\n` +
        `a day, though it is at least daily; \`fly logs -a salishsea-io\` names why.\n` +
        `stretches_stale: the stretches of Orcasound detections (the stretches task) have not\n` +
        `been written in over a day, though the task runs at least daily and holds nothing else\n` +
        `back; \`fly logs -a salishsea-io\` names the failure. The cards for those detections are\n` +
        `frozen at the last good files until it passes.\n` +
        `brief_stale: the day in brief's files (the brief task) have not been written in over a\n` +
        `day, for the same reasons; the brief gives stale reasons, or none for new months, until\n` +
        `it passes.\n` +
        `forecasts_stale: the forecasts task has not finished a run in over half an hour, though it\n` +
        `runs in every build and holds nothing else back, so the map goes on receiving reports while\n` +
        `the shade on the water disappears. A failure of the stretches task skips this one too, so\n` +
        `this may be a stretches failure seen early (stretches_stale follows only after a day).\n` +
        `\`fly logs -a salishsea-io\` names the failing task.\n` +
        `defect: a scheduled run failed for a reason of ours, not the source's: a bug, a\n` +
        `response we can't parse, or the register refusing an edition. Runs either side of it\n` +
        `may have succeeded, which is why nothing else reports it (decision 042). It keeps\n` +
        `tripping until it is older than the lookback window.\n\n` +
        `Diagnose: ${RUNS_URL} lists the runs, with each failure's error;\n` +
        `\`fly logs -a salishsea-io\` shows the builds. Each source's next successful run\n` +
        `re-fetches its whole window, so nothing is lost once the cause is fixed.\n`
    );
}

/** When maintenance mode began, or null when the machine is building as usual (404). */
export async function fetchMaintenanceSince(url = MAINTENANCE_URL): Promise<Date | null> {
    const response = await fetch(url, {signal: AbortSignal.timeout(30_000)});
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const {since} = await response.json() as {since?: unknown};
    if (typeof since !== 'string' || Number.isNaN(Date.parse(since))) throw new Error(`${url}: no usable "since"`);
    return new Date(since);
}

export async function main(): Promise<void> {
    // A planned pause is not a stale build (salish-xv35.24): say so and stop, unless
    // the window has outlived its welcome.
    const maintenanceSince = await fetchMaintenanceSince();
    if (maintenanceSince !== null) {
        const now = new Date();
        const overrun = maintenanceFinding(maintenanceSince, now, MAINTENANCE_MINUTES);
        if (overrun === null) {
            console.log(`heartbeat: maintenance mode since ${maintenanceSince.toISOString()} `
                + `(${minutesBetween(maintenanceSince, now)}m); builds are paused on purpose, nothing else checked`);
            return;
        }
        mkdirSync('dist/ingest', { recursive: true });
        writeFileSync(REPORT_PATH, `- [${overrun.kind}] ${overrun.message}\n\n`
            + `Leave maintenance mode with \`fly machine update <machine> -a salishsea-io --env READ_PATH_MAINTENANCE=0 -y\` `
            + `(docs/runbook/read-path-build.md).\n`);
        console.error(`heartbeat tripped: [${overrun.kind}] ${overrun.message}`);
        process.exit(1);
    }

    const input = {
        ...heartbeatInput(await fetchRuns(), new Date()),
        publishedAt: await fetchPublishedAt(),
        archivedAt: await fetchArchivedAt(),
        stretchesAt: await fetchMarkerAt(STRETCHES_URL),
        briefAt: await fetchMarkerAt(BRIEF_URL),
        forecastsAt: await fetchForecastsAt(),
    };

    const thresholds: Thresholds = {
        freshnessMinutes: FRESHNESS_MINUTES,
        stuckMinutes: STUCK_MINUTES,
        upstreamMinutes: UPSTREAM_MINUTES,
        publishedMinutes: PUBLISHED_MINUTES,
        archiveMinutes: ARCHIVE_MINUTES,
        stretchesMinutes: STRETCHES_MINUTES,
        briefMinutes: BRIEF_MINUTES,
        forecastsMinutes: FORECASTS_MINUTES,
    };
    const findings = evaluateHeartbeat(input, thresholds);

    if (findings.length === 0) {
        const ages = SOURCES.map((source) => {
            const hit = input.lastSuccesses.find((s) => s.source === source);
            return `${source} last success ${minutesBetween(hit!.finishedAt, input.now)}m ago`;
        }).join('; ');
        console.log(
            `heartbeat ok: ${ages}; published ${minutesBetween(input.publishedAt!, input.now)}m ago; ` +
                `${input.orphans.length} run(s) in flight; no gap in the ` +
                `last ${LOOKBACK_MINUTES}m (freshness<=${thresholds.freshnessMinutes}m, ` +
                `stuck<=${thresholds.stuckMinutes}m, upstream<=${thresholds.upstreamMinutes}m)`,
        );
        return;
    }

    mkdirSync('dist/ingest', { recursive: true });
    writeFileSync(REPORT_PATH, reportBody(findings, input));
    for (const f of findings) console.error(`heartbeat tripped: [${f.kind}] ${f.message}`);
    process.exit(1);
}

// ---------------------------------------------------------------------------
// CLI entry point — only runs when invoked as a script, not when imported.
// ---------------------------------------------------------------------------

if (import.meta.main) {
    main().catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[heartbeat] FAILED:', msg);
        process.exit(1);
    });
}
