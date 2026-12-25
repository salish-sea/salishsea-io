/**
 * The candidate forecasts. A model is given a case's earlier reports and the time asked about,
 * and answers with a chance for each 500 m cell around the last report. All but the bell curve
 * put an even chance within one or more distances of a point, by water or in a straight line.
 * Chance in a straight line falls on land as well as water and is left there, not moved.
 */
import { ringAgeHours, ringAnchor, ringRadiusKm, isArea, endsAt, type RingAnchor } from '../../src/segments.ts';
import type { LonLat } from '../../src/sea-distance.ts';
import { coordOf, metresBetween, radiusOf, type Case } from './cases.ts';
import { CELL_KM2, lineDistances, type Cells, type WaterDistances } from './grid.ts';
import { distancesAt, type DistanceTable } from './measured.ts';

/** The shares a forecast says which water holds the group, in percent; a ring has only its inside. */
export const SHARES = [50, 80, 90, 95] as const;
export type Level = typeof SHARES[number] | 'ring';

export type Situation = {
    cells: Cells,
    /** Distances by water from a point, out to `radiusM`. */
    water: (from: LonLat, radiusM: number) => WaterDistances,
};

export type Forecast = {
    /** For each cell; what is missing from a total of one found no cell to sit on. */
    chance: Float64Array,
    /** The point the forecast is drawn round, its likeliest place. */
    centre: LonLat,
    /** For each level the model states: whether that water holds a point, and how many km² of water it covers. */
    held: Partial<Record<Level, {holds: (point: LonLat) => boolean, waterKm2: number}>>,
    /** For the bell curve, the share of its chance within the radius it calls nine in ten. */
    nominalShare?: number,
};

export type Planned = {
    /** How far from the centre the forecast reaches, so the cells cover it. */
    reachM: number,
    centre: LonLat,
    forecast: (s: Situation) => Forecast,
};

export type Model = {name: string, label: string, plan: (c: Case, table: DistanceTable) => Planned};

/**
 * Cumulative shares of the chance within growing distances: `[50, 1200, 0.5]` says half the
 * chance is within 1,200 m, and that is the water said to hold the group 50 times in 100.
 * A level of null is not reported.
 */
type Shell = {level: Level | null, radiusM: number, upTo: number};

/** The chance that is left after the outermost distance is spread as far as this, by water or in a line. */
type Within = {centre: LonLat, metric: 'water' | 'line', shells: Shell[], outerM?: number};

export function fromDistances({centre, metric, shells, outerM}: Within): Planned {
    const radiusM = Math.max(...shells.map(s => s.radiusM), outerM ?? 0);
    const all: Shell[] = outerM === undefined ? shells : [...shells, {level: null, radiusM, upTo: 1}];
    return {
        reachM: radiusM,
        centre,
        forecast: ({cells, water}) => {
            const field = metric === 'water' ? water(centre, radiusM) : null;
            const metres = field ? field.cells(cells) : lineDistances(cells, centre);
            // Which cells the forecast may sit on: by water, the water reached; in a line, every cell.
            const open = (k: number) => !field || (cells.water[k] === 1 && metres[k]! < Infinity);
            let nearest = -1;
            for (let k = 0; k < metres.length; k++) if (open(k) && (nearest < 0 || metres[k]! < metres[nearest]!)) nearest = k;
            const shellOf = new Int8Array(metres.length).fill(-1);
            const count = all.map(() => 0);
            for (let k = 0; k < metres.length; k++) {
                if (!open(k)) continue;
                // The cell nearest the centre is inside even a distance smaller than a cell.
                const i = k === nearest ? 0 : all.findIndex(s => metres[k]! <= s.radiusM);
                if (i < 0) continue;
                shellOf[k] = i;
                count[i]!++;
            }
            // A shell no cell's centre falls in gives its share to the one inside it.
            const share = all.map((s, i) => s.upTo - (i > 0 ? all[i - 1]!.upTo : 0));
            for (let i = share.length - 1; i > 0; i--) if (count[i] === 0) { share[i - 1]! += share[i]!; share[i] = 0; }
            const chance = new Float64Array(metres.length);
            for (let k = 0; k < metres.length; k++) if (shellOf[k]! >= 0) chance[k] = share[shellOf[k]!]! / count[shellOf[k]!]!;
            const distanceTo = field ? field.at : (point: LonLat) => metresBetween(centre, point);
            const held: Forecast['held'] = {};
            for (const {level, radiusM: within} of shells) {
                if (level === null) continue;
                let wet = 0;
                for (let k = 0; k < metres.length; k++) if (cells.water[k] === 1 && (k === nearest || metres[k]! <= within)) wet++;
                held[level] = {holds: point => distanceTo(point) <= within, waterKm2: wet * CELL_KM2};
            }
            return {chance, centre, held};
        },
    };
}

/** The anchor the map's ring is drawn from; where the map would draw none, the last report. */
export function anchorOf({earlier, notEnd}: Case): RingAnchor {
    const last = earlier[earlier.length - 1]!;
    return ringAnchor(earlier, notEnd) ?? {
        report: last, bout: isArea(last), centre: coordOf(last),
        baseKm: isArea(last) ? (last.area_m ?? 0) / 1000 : 0, fromMs: isArea(last) ? endsAt(last) : last.observed_at_ms,
    };
}

/** The radius of the map's ring at the time of the next report, in metres. */
function ringM(c: Case): {centre: LonLat, radiusM: number} {
    const anchor = anchorOf(c);
    const radiusKm = ringRadiusKm(anchor, ringAgeHours(anchor, c.next.observed_at_ms), c.speedKmph);
    return {centre: anchor.centre, radiusM: Math.max(radiusKm, 0.001) * 1000};
}

const ring = (centre: LonLat, radiusM: number, metric: 'water' | 'line' = 'line') =>
    fromDistances({centre, metric, shells: [{level: 'ring', radiusM, upTo: 1}]});

/** The share of the chance beyond the outermost measured distance, spread over the rest of the water within reach. */
const MEASURED_UP_TO: readonly [Level | null, number][] = [[50, 0.5], [80, 0.8], [90, 0.9], [95, 0.95], [null, 0.99]];

/** The last report's own radius, and how far the group travels in the time since that report. */
function sinceLastM(c: Case): number {
    const last = c.earlier[c.earlier.length - 1]!;
    const hours = (c.next.observed_at_ms - last.observed_at_ms) / 3_600_000;
    return c.speedKmph * 1000 * Math.max(hours, 0) + radiusOf(last);
}

/** The standard deviations within which a bell curve in two dimensions holds nine tenths of its chance. */
const NINE_IN_TEN = 2.146;
/** How far the bell curve is taken, in nine-in-ten radii; what lies beyond is under a millionth. */
const BELL_RADII = 2.5;
/** The least standard deviation, in metres: a report said to be exact, asked about at its own moment, has none. */
const LEAST_DEVIATION_M = 50;

/**
 * The shading mockup's model: a bell curve over the distance by water from the last report,
 * whose nine-in-ten radius is that of the ring from the last report's radius. The chance is
 * made to total one over the water cells, which are all of one size.
 */
function bell(c: Case): Planned {
    const centre = c.lastPoint, s = Math.max(sinceLastM(c) / NINE_IN_TEN, LEAST_DEVIATION_M);
    const radiusM = s * NINE_IN_TEN, reachM = BELL_RADII * radiusM;
    return {
        reachM,
        centre,
        forecast: ({cells, water}) => {
            const field = water(centre, reachM);
            const metres = field.cells(cells);
            const inside: number[] = [];
            for (let k = 0; k < metres.length; k++) if (cells.water[k] === 1 && metres[k]! <= reachM) inside.push(k);
            inside.sort((a, b) => metres[a]! - metres[b]!);
            // Measured from the nearest cell, so that a curve narrower than a cell still sits on one.
            const least = inside.length ? metres[inside[0]!]! : 0;
            const weights = inside.map(k => Math.exp((least ** 2 - metres[k]! ** 2) / (2 * s * s)));
            const total = weights.reduce((a, b) => a + b, 0);
            const chance = new Float64Array(metres.length);
            const held: Forecast['held'] = {};
            let sum = 0, level = 0;
            inside.forEach((k, i) => {
                chance[k] = weights[i]! / total;
                sum += chance[k]!;
                // The likeliest water comes first, being the nearest: each level ends where its share is reached.
                while (level < SHARES.length && (sum >= SHARES[level]! / 100 - 1e-9 || i === inside.length - 1)) {
                    const within = metres[k]!;
                    let count = i + 1;
                    while (count < inside.length && metres[inside[count]!]! <= within) count++;
                    held[SHARES[level]!] = {holds: point => field.at(point) <= within, waterKm2: count * CELL_KM2};
                    level++;
                }
            });
            // With no water within reach there is nothing to hold.
            for (; level < SHARES.length; level++) held[SHARES[level]!] = {holds: () => false, waterKm2: 0};
            let nominalShare = 0;
            for (const k of inside) if (metres[k]! <= radiusM) nominalShare += chance[k]!;
            return {chance, centre, held, nominalShare};
        },
    };
}

/** How far the group could be by water at the time of the next report: the join's fastest, and a margin. */
export const withinReachM = (c: Case): number =>
    3 * c.speedKmph * 1000 * Math.max(c.horizonH, 0) + radiusOf(c.earlier[c.earlier.length - 1]!) + 3000;

function measured(metric: 'water' | 'line'): Model['plan'] {
    return (c, table) => {
        const distances = distancesAt(table, metric, c.species, c.horizonH);
        const shells = MEASURED_UP_TO.map(([level, upTo], i) => ({level, radiusM: distances[i]!, upTo}));
        return fromDistances({centre: c.lastPoint, metric, shells, outerM: Math.max(withinReachM(c), distances[distances.length - 1]!)});
    };
}

export const MODELS: readonly Model[] = [
    {name: 'ring', label: "The map's ring", plan: c => {
        const {centre, radiusM} = ringM(c);
        return ring(centre, radiusM);
    }},
    {name: 'stay', label: "Ring from the last report's radius", plan: c => ring(c.lastPoint, sinceLastM(c))},
    {name: 'waterRing', label: 'Ring along water', plan: c => {
        const {centre, radiusM} = ringM(c);
        return ring(centre, radiusM, 'water');
    }},
    {name: 'mockup', label: "The mockup's circles", plan: c => ring(c.lastPoint, c.horizonH < 0.5 ? 6000 : 8500)},
    {name: 'bell', label: "The shading mockup's bell curve", plan: bell},
    {name: 'measuredWater', label: 'Measured distances, by water', plan: measured('water')},
    {name: 'measuredLine', label: 'Measured distances, straight line', plan: measured('line')},
];
