/**
 * The research note's "smoother with persisting velocity"
 * (docs/research/joining-and-drawing-tracks-when-reports-are-areas.md, appendix A.3), run
 * forward only, as a Kalman filter over a case's earlier reports, and then ahead to the time
 * asked about. A group's velocity wanders about zero and is forgotten over the persistence
 * time; each report is its position, read with an error that its radius gives.
 *
 * East and north are filtered apart, in metres on a flat map about the last report's point.
 * The two have the same errors, so one covariance serves both.
 */
import { endsAt } from '../../src/segments.ts';
import type { LonLat } from '../../src/sea-distance.ts';
import { coordOf, radiusOf, type Case } from './cases.ts';
import { METRES_PER_DEGREE_LAT, METRES_PER_DEGREE_LON_AT_EQUATOR } from './grid.ts';

export type FilterSettings = {
    /** How fast the velocity wanders, as a multiple of the travel speed's square. */
    wander: number,
    /** The persistence time of the velocity, in minutes. */
    persistMin: number,
    /** A multiple of the radius of the forecast's circle; 1 where not said. The filter itself does not use it. */
    widen?: number,
};

/** The standard deviations within which a bell curve in two dimensions holds nine tenths of its chance. */
export const NINE_IN_TEN = 2.146;
/** A report that spans at least this long is a bout, measured at its start and at its end. */
const BOUT_SPAN_MS = 60_000;

/** East and north, in metres, and in metres a second. */
type Pair = [number, number];
type State = {
    position: Pair,
    velocity: Pair,
    /** The variances and covariance of position and velocity, the same for both axes. */
    pp: number, pv: number, vv: number,
};

/** The state `seconds` later, with no new report. */
export function ahead({position, velocity, pp, pv, vv}: State, seconds: number, persistS: number, sigma2: number): State {
    const x = seconds / persistS, f = Math.exp(-x), g = persistS * (1 - f);
    return {
        position: [position[0] + g * velocity[0], position[1] + g * velocity[1]],
        velocity: [f * velocity[0], f * velocity[1]],
        pp: pp + 2 * g * pv + g * g * vv + sigma2 * persistS ** 2 * (2 * x - 3 + 4 * f - f * f),
        pv: f * (pv + g * vv) + sigma2 * persistS * (1 - f) ** 2,
        vv: f * f * vv + sigma2 * (1 - f * f),
    };
}

/** The state after a report at `at` whose position's variance along each axis is `error`. */
function read({position, velocity, pp, pv, vv}: State, at: Pair, error: number): State {
    const total = pp + error, kp = pp / total, kv = pv / total;
    const off: Pair = [at[0] - position[0], at[1] - position[1]];
    return {
        position: [position[0] + kp * off[0], position[1] + kp * off[1]],
        velocity: [velocity[0] + kv * off[0], velocity[1] + kv * off[1]],
        pp: pp - kp * pp, pv: pv - kp * pv, vv: vv - kv * pv,
    };
}

export type Filtered = {
    /** The state at the latest of the earlier reports' times. */
    state: State,
    atMs: number,
    persistS: number,
    /** The variance of a velocity about which nothing is known. */
    sigma2: number,
    toLonLat: (position: Pair) => LonLat,
};

/**
 * The filter run over the earlier reports. A bout is read at its start and at its end, and
 * nothing later than the time asked about is used: an end past it is read as that time.
 */
export function filtered(c: Case, {wander, persistMin}: FilterSettings): Filtered {
    const [lon0, lat0] = c.lastPoint;
    const kx = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(lat0 * Math.PI / 180), ky = METRES_PER_DEGREE_LAT;
    const nodes = c.earlier.flatMap(report => {
        const [lon, lat] = coordOf(report);
        const node = {at: [(lon - lon0) * kx, (lat - lat0) * ky] as Pair, error: (radiusOf(report) / NINE_IN_TEN) ** 2};
        const times = endsAt(report) - report.observed_at_ms >= BOUT_SPAN_MS ? [report.observed_at_ms, endsAt(report)] : [report.observed_at_ms];
        return times.map(t => ({...node, atMs: Math.min(t, c.next.observed_at_ms)}));
    }).sort((a, b) => a.atMs - b.atMs);
    const persistS = persistMin * 60, sigma2 = wander * (c.speedKmph / 3.6) ** 2 / 2;
    const first = nodes[0]!;
    let state: State = {position: first.at, velocity: [0, 0], pp: first.error, pv: 0, vv: sigma2};
    let atMs = first.atMs;
    for (const node of nodes.slice(1)) {
        state = read(ahead(state, (node.atMs - atMs) / 1000, persistS, sigma2), node.at, node.error);
        atMs = node.atMs;
    }
    return {state, atMs, persistS, sigma2, toLonLat: ([x, y]) => [lon0 + x / kx, lat0 + y / ky]};
}

/** Where the group is predicted to be at the time of the next report, and how sure the filter is. */
export function predicted(c: Case, settings: FilterSettings): {centre: LonLat, deviationM: number} {
    const {state, atMs, persistS, sigma2, toLonLat} = filtered(c, settings);
    const then = ahead(state, Math.max(0, (c.next.observed_at_ms - atMs) / 1000), persistS, sigma2);
    return {centre: toLonLat(then.position), deviationM: Math.sqrt(Math.max(then.pp, 0))};
}
