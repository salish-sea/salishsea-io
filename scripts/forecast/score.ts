/** Scores every model on a case, and sets two models' scores side by side. */
import { straightLineInWater, type WaterGrid } from '../../src/sea-distance.ts';
import { coordOf, radiusOf } from '../../src/forecast-head.ts';
import { metresBetween, sameSource, type Case, type Report } from './cases.ts';
import { CELL_M, cellAt, cellsAround, lineDistances, waterDistances, type WaterDistances } from './grid.ts';
import { minutesOf } from './measured.ts';
import { MODELS, SHARES, withinReachM, type Level, type Model, type Situation, type Tuned } from './models.ts';
import { linksOf } from './spread.ts';

/** The part of every forecast that is even chance over the water within reach. */
export const EVEN = 0.01;

export type ModelScore = {
    /** The natural logarithm of the chance within the next report's radius of its point. */
    score: number,
    held: Partial<Record<Level, boolean>>,
    /** km² of water in the nine-in-ten area, or in the ring. */
    waterKm2: number,
    noWater: number,
    /** From the forecast's centre to the next report, in a straight line, in metres. */
    fromCentreM: number,
    /** Whether the forecast gave the next report no chance at all, even with the even part. */
    floored: boolean,
    /** Whether the forecast alone, without the even part, gave the next report no chance (fixed.ts). */
    missed?: boolean,
    nominalShare?: number,
    foundNoCell?: number,
};

export const KINDS = ['a bout', 'a point near shore, taken to be the observer\'s', 'the rest'] as const;
export type Kind = typeof KINDS[number];

/**
 * Decision 124, third amendment: a point from a phone near shore is the observer's. The day file
 * then has it as `observed_from`, with the animals placed seaward, or, where they could not be
 * placed, keeps 6,000 m. A native sighting's `observed_from` is the observer's own entry and is
 * not of this class.
 */
export function kindOf(report: Report): Kind {
    if (report.provider_slug === 'orcasound') return 'a bout';
    const phone = report.provider_slug === 'maplify' || report.provider_slug === 'inaturalist';
    return phone && (report.observed_from || report.accuracy === 6000) ? KINDS[1] : 'the rest';
}

export type Scored = {
    track: string,
    species: string,
    horizonH: number,
    area: string,
    kind: Kind,
    crossesLand: boolean,
    /** Whether the next report is from the last one's provider and collection. */
    sameSource: boolean,
    models: Record<string, ModelScore>,
};

/**
 * The boxes of the AIS work (~/data/salishsea-io/ais-noaa/sql/rep2025.sql), with Admiralty Inlet's
 * asked first, and Hood Canal and the south Sound's inlets, west of its line, counted as Puget Sound.
 */
export function areaOf([lon, lat]: readonly [number, number]): string {
    if (lat >= 47.9 && lat <= 48.4 && lon >= -122.8 && lon <= -122.3) return 'Admiralty Inlet and Whidbey';
    if (lat >= 48.4 && lat <= 48.8 && lon >= -123.3 && lon <= -122.75) return 'San Juans and Haro Strait';
    if ((lat < 48.2 && lon > -122.75) || (lat < 47.9 && lon > -123.2)) return 'Puget Sound';
    return 'elsewhere';
}

export function scoreCase(grid: WaterGrid, tuned: Tuned, c: Case, models: readonly Model[] = MODELS): Scored {
    const last = c.earlier[c.earlier.length - 1]!;
    const reachM = withinReachM(c);
    const planned = models.map(model => ({model, planned: model.plan(c, tuned)}));
    // The cells cover everything any model reaches, from wherever it is centred.
    const radiusM = Math.max(reachM, ...planned.map(p => p.planned.reachM + metresBetween(c.lastPoint, p.planned.centre)));
    const cells = cellsAround(grid, c.lastPoint, radiusM + CELL_M);
    // One search from each centre, as far as any asks of it.
    const fields = new Map<string, {radiusM: number, field: WaterDistances}>();
    const far = new Map<string, number>([[c.lastPoint.join(), reachM]]);
    for (const {planned: p} of planned) far.set(p.centre.join(), Math.max(far.get(p.centre.join()) ?? 0, p.reachM));
    const water: Situation['water'] = (from, asked) => {
        const key = from.join(), known = fields.get(key);
        if (known && known.radiusM >= asked) return known.field;
        const searched = Math.max(asked, far.get(key) ?? 0);
        const field = waterDistances(grid, from, searched);
        fields.set(key, {radiusM: searched, field});
        return field;
    };

    let joined: Int32Array | undefined;
    const links: Situation['links'] = open => joined ??= linksOf(grid, cells, open);

    const fromLast = water(c.lastPoint, reachM).cells(cells);
    const reach: number[] = [];
    for (let k = 0; k < fromLast.length; k++) if (cells.water[k] === 1 && fromLast[k]! <= reachM) reach.push(k);
    const even = new Float64Array(fromLast.length);
    for (const k of reach) even[k] = 1 / reach.length;
    // The water cells within the next report's radius of its point, and the cell that holds it.
    const near = lineDistances(cells, c.nextPoint);
    const within: number[] = [];
    const holding = cellAt(cells, c.nextPoint), nextRadius = radiusOf(c.next);
    for (let k = 0; k < near.length; k++) if (cells.water[k] === 1 && (near[k]! <= nextRadius || k === holding)) within.push(k);

    const scores: Scored['models'] = {};
    for (const {model, planned: p} of planned) {
        const {chance, centre, held, nominalShare, foundNoCell} = p.forecast({cells, water, links});
        let onWater = 0;
        for (let k = 0; k < chance.length; k++) if (cells.water[k] === 1) onWater += chance[k]!;
        let p1 = 0;
        for (const k of within) p1 += (1 - EVEN) * chance[k]! + EVEN * even[k]!;
        const floored = !(p1 > 0);
        const level = held.ring ?? held[90]!;
        scores[model.name] = {
            // A next report past all reach is scored as if it lay in one cell of the even part.
            score: Math.log(floored ? EVEN / Math.max(reach.length, 1) : p1),
            held: Object.fromEntries([...SHARES, 'ring' as const].flatMap(l => held[l] ? [[l, held[l].holds(c.nextPoint)]] : [])),
            waterKm2: level.waterKm2,
            noWater: Math.max(0, 1 - onWater),
            fromCentreM: metresBetween(centre, c.nextPoint),
            floored,
            ...(nominalShare !== undefined && {nominalShare}),
            ...(foundNoCell !== undefined && {foundNoCell}),
        };
    }
    return {
        track: c.track,
        species: c.species,
        horizonH: c.horizonH,
        area: areaOf(coordOf(last)),
        kind: kindOf(last),
        crossesLand: !straightLineInWater(grid, c.lastPoint, c.nextPoint),
        sameSource: sameSource(last, c.next),
        models: scores,
    };
}

/** The headline cases: the next report 10 minutes up to, but not including, 90 minutes after. */
export const inHeadline = (s: {horizonH: number}) => minutesOf(s.horizonH) >= 10 && minutesOf(s.horizonH) < 90;

export const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** A 32-bit Mulberry generator, seeded as the research note's appendix A.5 has it. */
function mulberry32(seed: number) {
    return () => {
        let t = seed += 0x6D2B79F5;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

const DRAWS = 400, FEWEST_FOR_INTERVAL = 20;

/**
 * The mean of a figure over the cases, with a 95% interval from redrawing whole tracks. No
 * interval for fewer than 20 cases.
 */
export function redrawn<C extends {track: string}>(cases: readonly C[], figure: (c: C) => number): {by: number, low?: number, high?: number} {
    const by = mean(cases.map(figure));
    if (cases.length < FEWEST_FOR_INTERVAL) return {by};
    const tracks = new Map<string, {sum: number, n: number}>();
    for (const c of cases) {
        const t = tracks.get(c.track) ?? {sum: 0, n: 0};
        t.sum += figure(c);
        t.n++;
        tracks.set(c.track, t);
    }
    const list = [...tracks.values()], random = mulberry32(12345);
    const means = Array.from({length: DRAWS}, () => {
        let sum = 0, n = 0;
        for (let i = 0; i < list.length; i++) {
            const t = list[Math.floor(random() * list.length)]!;
            sum += t.sum;
            n += t.n;
        }
        return sum / n;
    }).sort((x, y) => x - y);
    return {by, low: means[Math.floor(0.025 * DRAWS)]!, high: means[Math.ceil(0.975 * DRAWS) - 1]!};
}

/** How much higher model a scores than model b on the cases, on average (`redrawn`). */
export const difference = (cases: readonly Pick<Scored, 'track' | 'models'>[], a: string, b: string) =>
    redrawn(cases, c => c.models[a]!.score - c.models[b]!.score);

export const median = (values: readonly number[]) => {
    const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export type Summary = {
    score: number,
    /** The share of cases each level's water held the next report, where the model states the level. */
    held: Partial<Record<Level, number>>,
    /** Median km² of water in the nine-in-ten area, or in the ring. */
    waterKm2: number,
    /** Mean share of the chance with no water under it. */
    noWater: number,
    /** Median km from the forecast's centre to the next report. */
    fromCentreKm: number,
    floored: number,
    /** Mean share of the filter's bell curve on no cell it may sit on, where the model is the filter. */
    foundNoCell?: number,
};

/** The share of cases the nine-in-ten water, or a ring, held the next report must lie between these for a model to be kept. */
export const HONEST = [0.85, 0.95] as const;

export type Verdict = {
    model: string,
    /** The best of the models kept before it, on the same cases, or the first model while none is. */
    against: string,
    difference: ReturnType<typeof difference>,
    heldNine: number,
    kept: boolean,
};

/**
 * The plan's rule for keeping a model (bd salish-2adm), applied to each model in turn but the
 * first: it scores higher than the best kept before it by more than chance, the interval from
 * redrawing whole tracks lying above zero, and its nine-in-ten water holds the next report
 * between 85 and 95 times in 100. The first model is what the others start from; a model that
 * claims more than it holds is never the one to beat.
 */
export function verdicts(cases: readonly Scored[], models: readonly string[]): Verdict[] {
    const summaries = models.map(m => summarise(cases, m));
    let best = 0;
    return models.slice(1).map((model, n) => {
        const i = n + 1, against = models[best]!, s = summaries[i]!;
        const d = difference(cases, model, against);
        const heldNine = s.held.ring ?? s.held[90]!;
        const kept = d.low !== undefined && d.low > 0 && heldNine >= HONEST[0] && heldNine <= HONEST[1];
        // A kept model scores higher than the one it was set against, so it takes that one's place.
        if (kept) best = i;
        return {model, against, difference: d, heldNine, kept};
    });
}

export function summarise(cases: readonly Pick<Scored, 'models'>[], model: string): Summary {
    // With no cases every figure would be NaN, and written into the report as one.
    if (cases.length === 0) throw new Error("no cases to summarise: were the scoring year's day files read?");
    const scores = cases.map(c => c.models[model]!);
    const held: Summary['held'] = {};
    for (const level of [...SHARES, 'ring' as const])
        if (scores[0]?.held[level] !== undefined) held[level] = mean(scores.map(s => s.held[level] ? 1 : 0));
    return {
        score: mean(scores.map(s => s.score)),
        held,
        waterKm2: median(scores.map(s => s.waterKm2)),
        noWater: mean(scores.map(s => s.noWater)),
        fromCentreKm: median(scores.map(s => s.fromCentreM / 1000)),
        floored: scores.filter(s => s.floored).length,
        ...(scores[0]!.foundNoCell !== undefined && {foundNoCell: mean(scores.map(s => s.foundNoCell!))}),
    };
}
