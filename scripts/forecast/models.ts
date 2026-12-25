/**
 * The candidate forecasts. A model is given a case's earlier reports and the time asked about,
 * and answers with a chance for each 500 m cell around the last report. The rings and the
 * measured distances put an even chance within one or more distances of a point, by water or in
 * a straight line; chance in a straight line falls on land as well as water and is left there,
 * not moved. The bell curves put it by distance from a point, on water alone, and the last two
 * move and spread it over the water cells (spread.ts). What the tuning year gives a model, its
 * distances or its settings, is handed to it as `Tuned`.
 */
import { ringAgeHours, ringAnchor, ringRadiusKm, isArea, endsAt, type RingAnchor } from '../../src/segments.ts';
import type { LonLat } from '../../src/sea-distance.ts';
import { filtered, NINE_IN_TEN, predicted, type FilterSettings } from '../../src/forecast-filter.ts';
import { coordOf, radiusOf } from '../../src/forecast-head.ts';
import { bellChances, bellDeviationM, LEAST_DEVIATION_M, reachAfterM } from '../../src/forecast-model.ts';
import { metresBetween, type Case } from './cases.ts';
import { CELL_KM2, CELL_M, cellAt, lineDistances, pointOf, type Cells, type WaterDistances } from './grid.ts';
import { COARSE, distancesAt, QUANTILES, type DistanceTable } from './measured.ts';
import { spread, type Spreading } from './spread.ts';

/** The shares a forecast says which water holds the group, in percent; a ring has only its inside. */
export const SHARES = [50, 80, 90, 95] as const;
export type Level = typeof SHARES[number] | 'ring';

export type Situation = {
    cells: Cells,
    /** Distances by water from a point, out to `radiusM`. */
    water: (from: LonLat, radiusM: number) => WaterDistances,
    /** Which of the `open` cells are joined by water to which (spread.ts); the same cells every time it is asked. */
    links: (open: readonly number[]) => Int32Array,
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
    /** For the filter, the share of its bell curve that lay on no cell the forecast may sit on. */
    foundNoCell?: number,
};

export type Planned = {
    /** How far from the centre the forecast reaches, so the cells cover it. */
    reachM: number,
    centre: LonLat,
    forecast: (s: Situation) => Forecast,
};

export type SpreadSettings = {
    /** How fast the chance spreads, as a multiple of the travel speed's square. */
    wander: number,
    /** How much of the filter's velocity the chance drifts with: 0 for none, 1 for all of it. */
    trust: number,
    /** The time over which that velocity fades, in minutes. */
    persistMin: number,
};

/** What the tuning year gives the models. */
export type Tuned = {
    distances: DistanceTable,
    /** Read only from cases whose next report is from another source than the last. */
    otherSource: DistanceTable,
    filter: FilterSettings,
    spread: SpreadSettings,
    noDrift: SpreadSettings,
    /** Chosen among the settings whose nine-in-ten water held what it says on the tuning year. */
    filterHeld: FilterSettings,
    spreadHeld: SpreadSettings,
    /** The filter tuned to hold on the cases of one and of two earlier reports alone (short.ts). */
    filterShort?: {one: FilterSettings, two: FilterSettings},
};

export type Model = {name: string, label: string, plan: (c: Case, tuned: Tuned) => Planned};

/**
 * Cumulative shares of the chance within growing distances: `[50, 1200, 0.5]` says half the
 * chance is within 1,200 m, and that is the water said to hold the group 50 times in 100.
 * A level of null is not reported.
 */
export type Shell = {level: Level | null, radiusM: number, upTo: number};

/** The chance that is left after the outermost distance is spread as far as this, by water or in a line. */
type Within = {centre: LonLat, metric: 'water' | 'line', shells: Shell[], outerM?: number};

/**
 * The chance on each open cell: each shell's share even over the cells in it, by area. Also
 * gives the open cell nearest the centre, which is inside even a distance smaller than a cell.
 */
export function shellChances(metres: ArrayLike<number>, open: (k: number) => boolean, all: readonly Shell[], areaOf: (k: number) => number = () => 1) {
    let nearest = -1;
    for (let k = 0; k < metres.length; k++) if (open(k) && (nearest < 0 || metres[k]! < metres[nearest]!)) nearest = k;
    const shellOf = new Int8Array(metres.length).fill(-1);
    const area = all.map(() => 0);
    for (let k = 0; k < metres.length; k++) {
        if (!open(k)) continue;
        const i = k === nearest ? 0 : all.findIndex(s => metres[k]! <= s.radiusM);
        if (i < 0) continue;
        shellOf[k] = i;
        area[i]! += areaOf(k);
    }
    // A shell no cell's centre falls in gives its share to the one inside it.
    const share = all.map((s, i) => s.upTo - (i > 0 ? all[i - 1]!.upTo : 0));
    for (let i = share.length - 1; i > 0; i--) if (area[i] === 0) { share[i - 1]! += share[i]!; share[i] = 0; }
    const chance = new Float64Array(metres.length);
    for (let k = 0; k < metres.length; k++) if (shellOf[k]! >= 0) chance[k] = share[shellOf[k]!]! * areaOf(k) / area[shellOf[k]!]!;
    return {chance, nearest};
}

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
            const {chance, nearest} = shellChances(metres, open, all);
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


/** The last report's own radius, and how far the group travels in the time since that report. */
function sinceLastM(c: Case): number {
    const last = c.earlier[c.earlier.length - 1]!;
    const hours = (c.next.observed_at_ms - last.observed_at_ms) / 3_600_000;
    return c.speedKmph * 1000 * Math.max(hours, 0) + radiusOf(last);
}

/** How far the bell curve is taken, in nine-in-ten radii; what lies beyond is under a millionth. */
const BELL_RADII = 2.5;

/**
 * The levels of a forecast whose water cells are given likeliest first, as `keyOf` orders them,
 * least first: each level is the water up to the key where its share is reached. A point is
 * held where its own key is no greater.
 */
function heldBy(likeliest: readonly number[], chance: Float64Array, keyOf: (k: number) => number, keyAt: (point: LonLat) => number): Forecast['held'] {
    const held: Forecast['held'] = {};
    let sum = 0, level = 0;
    likeliest.forEach((k, i) => {
        sum += chance[k]!;
        while (level < SHARES.length && (sum >= SHARES[level]! / 100 - 1e-9 || i === likeliest.length - 1)) {
            const within = keyOf(k);
            let count = i + 1;
            while (count < likeliest.length && keyOf(likeliest[count]!) <= within) count++;
            held[SHARES[level]!] = {holds: point => keyAt(point) <= within, waterKm2: count * CELL_KM2};
            level++;
        }
    });
    // With no water within reach there is nothing to hold.
    for (; level < SHARES.length; level++) held[SHARES[level]!] = {holds: () => false, waterKm2: 0};
    return held;
}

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
            inside.forEach((k, i) => { chance[k] = weights[i]! / total; });
            // The likeliest water comes first, being the nearest.
            const held = heldBy(inside, chance, k => metres[k]!, field.at);
            let nominalShare = 0;
            for (const k of inside) if (metres[k]! <= radiusM) nominalShare += chance[k]!;
            return {chance, centre, held, nominalShare};
        },
    };
}

/** How far the group could be by water at the time of the next report (forecast-model.ts). */
export const withinReachM = (c: Case): number => reachAfterM(c, c.horizonH);

/**
 * The water within the measured distances of the last report: the share of the chance beyond
 * the outermost is spread over the rest of the water within reach. `shares` says which of the
 * distances shape it.
 */
function measured(metric: 'water' | 'line', shares: readonly number[], from: 'distances' | 'otherSource' = 'distances'): Model['plan'] {
    return (c, tuned) => {
        const {shells, outerM} = measuredShells(c, tuned[from], metric, shares);
        return fromDistances({centre: c.lastPoint, metric, shells, outerM});
    };
}

/** The measured distances that shape a case's forecast, and how far the chance beyond them is spread. */
export function measuredShells(c: Case, table: DistanceTable, metric: 'water' | 'line', shares: readonly number[]) {
    const distances = distancesAt(table, metric, c.species, c.horizonH);
    const shells: Shell[] = shares.map(upTo => ({
        level: SHARES.find(level => level === Math.round(upTo * 100)) ?? null,
        radiusM: distances[QUANTILES.indexOf(upTo as typeof QUANTILES[number])]!,
        upTo,
    }));
    return {shells, outerM: Math.max(withinReachM(c), distances[distances.length - 1]!)};
}

/** Each case's cells within reach, which every model that asks shares. */
const reached = new WeakMap<Cells, readonly number[]>();

/** The water cells that can be reached from the last report within the reach the scoring uses. */
function withinReach(c: Case, {cells, water}: Situation): readonly number[] {
    let open = reached.get(cells);
    if (!open) {
        const reachM = withinReachM(c), metres = water(c.lastPoint, reachM).cells(cells);
        const found: number[] = [];
        for (let k = 0; k < metres.length; k++) if (cells.water[k] === 1 && metres[k]! <= reachM) found.push(k);
        reached.set(cells, open = found);
    }
    return open;
}

/**
 * The sum of a bell curve's height over every cell of an endless square grid, which is the
 * product of the sums along each axis. `at` is the curve's centre and `s` its standard
 * deviation, both in cells.
 */
function sumOverAllCells(at: readonly [number, number], s: number): number {
    const along = (centre: number) => {
        let sum = 0;
        for (let i = Math.floor(centre - 8 * s) - 1; i <= Math.ceil(centre + 8 * s) + 1; i++) sum += Math.exp(-((i - centre) ** 2) / (2 * s * s));
        return sum;
    };
    return along(at[0]) * along(at[1]);
}

/**
 * The filter's forecast (filter.ts): a bell curve round the predicted centre, by straight line,
 * on the water within reach of the last report and nowhere else.
 */
export function filterModel(settingsOf: (tuned: Tuned) => FilterSettings): Model['plan'] {
    return (c, tuned) => {
        const settings = settingsOf(tuned);
        const {centre, deviationM} = predicted(c, c.next.observed_at_ms, settings);
        const s = bellDeviationM(deviationM, settings);
        return {
            reachM: 0,
            centre,
            forecast: situation => {
                const {cells} = situation;
                const metres = lineDistances(cells, centre);
                const open = withinReach(c, situation).toSorted((a, b) => metres[a]! - metres[b]!);
                const shares = bellChances(open.map(k => metres[k]!), s);
                const chance = new Float64Array(metres.length);
                open.forEach((k, i) => { chance[k] = shares[i]!; });
                // What the whole curve would put on those cells, out of what it puts on all cells.
                const at: [number, number] = [(centre[0] - cells.centre[0]) / cells.step[0], (centre[1] - cells.centre[1]) / cells.step[1]];
                let found = 0;
                for (const k of open) {
                    const x = k % cells.size - cells.half - at[0], y = Math.floor(k / cells.size) - cells.half - at[1];
                    found += Math.exp(-(x * x + y * y) / (2 * (s / CELL_M) ** 2));
                }
                const field = situation.water(c.lastPoint, withinReachM(c));
                const held = heldBy(open, chance, k => metres[k]!,
                    point => field.at(point) <= withinReachM(c) ? metresBetween(centre, point) : Infinity);
                return {chance, centre, held, foundNoCell: Math.max(0, 1 - found / sumOverAllCells(at, s / CELL_M))};
            },
        };
    };
}

/** How far beyond a bout's hearing range its starting chance falls off: the standard deviation, in metres. */
const BEYOND_RANGE_M = 1500 / NINE_IN_TEN;

/**
 * The chance at the moment of the last report, from which it is moved and spread: for a bout,
 * even over the water in hearing range and falling off beyond it; for any other report, the
 * finer measured shape at a horizon of zero. Only the cells within reach keep any, and what
 * they keep is made to total one: the measured shape can go farther than the reach.
 */
function atLastReport(c: Case, situation: Situation, open: readonly number[], tuned: Tuned): Float64Array {
    const last = c.earlier[c.earlier.length - 1]!;
    let shape: (k: number) => number;
    if (isArea(last)) {
        const metres = situation.water(c.lastPoint, withinReachM(c)).cells(situation.cells);
        const range = radiusOf(last);
        shape = k => Math.exp(-(Math.max(0, metres[k]! - range) ** 2) / (2 * BEYOND_RANGE_M ** 2));
    } else {
        const measuredShape = measured('water', QUANTILES)({...c, horizonH: 0}, tuned).forecast(situation).chance;
        shape = k => measuredShape[k]!;
    }
    const chance = new Float64Array(situation.cells.water.length);
    for (const k of open) chance[k] = shape(k);
    const total = chance.reduce((a, b) => a + b, 0);
    return chance.map(x => x / total);
}

/** The start of a case's spreading, which every setting tried on it shares. */
const starts = new WeakMap<Cells, {open: readonly number[], chance: Float64Array}>();

/**
 * How the chance spreads and drifts in a case: for the time since the last report ended, at a
 * rate that the travel speed and the wander multiple give (as the research note's random walk
 * does), with the filter's velocity at the last report, as far as it is trusted, fading.
 */
export function spreading(c: Case, {wander, trust, persistMin}: SpreadSettings, filter: FilterSettings): Spreading {
    const last = c.earlier[c.earlier.length - 1]!;
    const since = isArea(last) ? endsAt(last) : last.observed_at_ms;
    const persistS = persistMin * 60;
    const [vx, vy] = trust === 0 ? [0, 0] : filtered(c, c.next.observed_at_ms, filter).state.velocity;
    return {
        seconds: Math.max(0, (c.next.observed_at_ms - since) / 1000),
        rate: wander * (c.speedKmph / 3.6) ** 2 * 1800,
        drift: (from, to) => {
            const reached = trust * persistS * (Math.exp(-from / persistS) - Math.exp(-to / persistS));
            return [reached * vx, reached * vy];
        },
    };
}

/** Chance moved and spread over the water cells within reach (spread.ts). */
export function spreadModel(settingsOf: (tuned: Tuned) => SpreadSettings): Model['plan'] {
    return (c, tuned) => ({
        reachM: withinReachM(c),
        centre: c.lastPoint,
        forecast: situation => {
            const {cells} = situation;
            let start = starts.get(cells);
            if (!start) {
                const open = withinReach(c, situation);
                start = {open, chance: atLastReport(c, situation, open, tuned)};
                starts.set(cells, start);
            }
            const {open} = start;
            const chance = spread(start.chance, situation.links(open), open, spreading(c, settingsOf(tuned), tuned.filter));
            const metres = lineDistances(cells, c.lastPoint);
            // The likeliest cell first, and of cells as likely the one nearest the last report.
            const likeliest = open.filter(k => chance[k]! > 0).sort((a, b) => chance[b]! - chance[a]! || metres[a]! - metres[b]!);
            const centre = likeliest.length ? pointOf(cells, likeliest[0]!) : c.lastPoint;
            const held = heldBy(likeliest, chance, k => -chance[k]!, point => -chance[waterCellAt(cells, point)]!);
            return {chance, centre, held};
        },
    });
}

/**
 * The cell holding a point in water, or, where that cell's middle is on land, the nearest of
 * the eight round it whose middle is in water.
 */
function waterCellAt(cells: Cells, point: LonLat): number {
    const own = cellAt(cells, point);
    if (own < 0 || cells.water[own] === 1) return own;
    let best = own, bestM = Infinity;
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
        const k = own + dy * cells.size + dx;
        if (k < 0 || k >= cells.water.length || cells.water[k] !== 1) continue;
        const metres = metresBetween(pointOf(cells, k), point);
        if (metres < bestM) { best = k; bestM = metres; }
    }
    return best;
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
    {name: 'measuredWater', label: 'Measured distances, by water', plan: measured('water', COARSE)},
    {name: 'measuredLine', label: 'Measured distances, straight line', plan: measured('line', COARSE)},
    {name: 'measuredFine', label: 'Measured distances, finer shape', plan: measured('water', QUANTILES)},
    {name: 'measuredOther', label: 'Measured distances, from other-source reports', plan: measured('water', COARSE, 'otherSource')},
    {name: 'filter', label: 'Filter moved ahead, cut to water', plan: filterModel(t => t.filter)},
    {name: 'spread', label: 'Spread over water cells, with drift', plan: spreadModel(t => t.spread)},
    {name: 'spreadNoDrift', label: 'Spread over water cells, no drift', plan: spreadModel(t => t.noDrift)},
    {name: 'filterHeld', label: 'Filter, tuned to hold', plan: filterModel(t => t.filterHeld)},
    {name: 'spreadHeld', label: 'Spread with drift, tuned to hold', plan: spreadModel(t => t.spreadHeld)},
];
