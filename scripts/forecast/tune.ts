/**
 * Chooses the settings of the filter and of the spreading on the tuning year: every setting of
 * a small grid is scored on the tuning year's headline cases, and the highest deciding score is
 * taken, both of all settings and of those whose nine-in-ten water held what it says. The
 * scoring year is not read here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { PUBLISHED_SETTINGS, type PublishedModel } from '../../src/forecast-model.ts';
import type { WaterGrid } from '../../src/sea-distance.ts';
import type { Case } from './cases.ts';
import type { FilterSettings } from '../../src/forecast-filter.ts';
import { filterModel, spreadModel, type Model, type SpreadSettings, type Tuned } from './models.ts';
import { HONEST, inHeadline, scoreCase } from './score.ts';

const TUNED = path.join(import.meta.dirname, 'tuned.json');
/** The one copy of the filter tuned to hold's settings, which the build reads. */
const PUBLISHED = path.join(import.meta.dirname, '../../src/forecast-settings.json');
/** The one copy of the measured distances of one and of two earlier reports, which the build reads. */
const PUBLISHED_TABLES = path.join(import.meta.dirname, '../../src/forecast-distances.json');

/** The checked-in choices: tuned.json, and the published model's settings from src/. */
export const readTuned = (): Tuned => ({...JSON.parse(readFileSync(TUNED, 'utf8')), filterHeld: PUBLISHED_SETTINGS});

export function writeTuned({filterHeld, ...others}: Tuned, distances: PublishedModel['distances']): void {
    writeFileSync(PUBLISHED_TABLES, `${JSON.stringify(distances)}\n`);
    writeFileSync(TUNED, `${JSON.stringify(others)}\n`);
    writeFileSync(PUBLISHED, `${JSON.stringify(filterHeld)}\n`);
}

/** The research note's grid (appendix A.5). */
export const FILTER_GRID: readonly FilterSettings[] = [0.01, 0.03, 0.1, 0.3, 1, 3, 10]
    .flatMap(wander => [10, 30, 60, 120, 240].map(persistMin => ({wander, persistMin})));

/** The multiples of the filter's radius tried for the filter tuned to hold. */
export const WIDENS = [1, 1.25, 1.5, 2, 2.5] as const;

export const SPREAD_WANDERS = [0.03, 0.1, 0.2, 0.4, 0.8, 1.6] as const;
export const TRUSTS = [0.5, 1] as const;
export const PERSIST_MIN = [10, 30, 60, 120] as const;
/** With no velocity trusted there is nothing to fade, so the persistence time is not tried. */
export const SPREAD_GRID: readonly SpreadSettings[] = SPREAD_WANDERS.flatMap(wander => [
    {wander, trust: 0, persistMin: PERSIST_MIN[0]},
    ...TRUSTS.flatMap(trust => PERSIST_MIN.map(persistMin => ({wander, trust, persistMin}))),
]);

/** A setting's deciding score and the share of cases its nine-in-ten water held, on the tuning year's headline cases. */
export type Trial<S> = {settings: S, score: number, held: number};

function trialsOf(grid: WaterGrid, tuned: Tuned, cases: readonly Case[], models: readonly Model[]): {score: number, held: number}[] {
    const headline = cases.filter(inHeadline);
    if (headline.length === 0) throw new Error("no tuning cases to choose settings by");
    const sums = models.map(() => ({score: 0, held: 0}));
    const started = Date.now();
    headline.forEach((c, n) => {
        if (n % 250 === 0) console.log(`${n} of ${headline.length}, ${models.length} settings, ${Math.round((Date.now() - started) / 1000)} s`);
        const scored = scoreCase(grid, tuned, c, models);
        models.forEach((m, i) => {
            sums[i]!.score += scored.models[m.name]!.score;
            sums[i]!.held += scored.models[m.name]!.held[90] ? 1 : 0;
        });
    });
    return sums.map(({score, held}) => ({score: score / headline.length, held: held / headline.length}));
}

/** The first of the trials with the highest score. */
export const best = <S>(trials: readonly Trial<S>[]): Trial<S> => trials.reduce((a, b) => b.score > a.score ? b : a);

/**
 * The highest-scoring of the trials whose nine-in-ten water held between 85 and 95 times in
 * 100; where none did, the one that came nearest to 90, and `met` is false.
 */
export function bestThatHolds<S>(trials: readonly Trial<S>[]): Trial<S> & {met: boolean} {
    const holding = trials.filter(t => t.held >= HONEST[0] && t.held <= HONEST[1]);
    if (holding.length) return {...best(holding), met: true};
    const off = (t: Trial<S>) => Math.abs(t.held - 0.9);
    return {...trials.reduce((a, b) => off(b) < off(a) || (off(b) === off(a) && b.score > a.score) ? b : a), met: false};
}

const filterTrialsOf = (grid: WaterGrid, tuned: Tuned, cases: readonly Case[]) =>
    trialsFor(grid, cases, WIDENS.flatMap(widen => FILTER_GRID.map(s => ({...s, widen}))), tuned, s => filterModel(() => s));

/**
 * The filter tuned to hold for the cases of one count of earlier reports, chosen by the same rule
 * from the same grid as the published one.
 */
export function tuneFilterHeld(grid: WaterGrid, tuned: Tuned, cases: readonly Case[]) {
    const trials = filterTrialsOf(grid, tuned, cases);
    return {trials, chosen: bestThatHolds(trials)};
}

function trialsFor<S>(grid: WaterGrid, cases: readonly Case[], settings: readonly S[], tuned: Tuned, plan: (s: S) => Model['plan']): Trial<S>[] {
    const models = settings.map((s, i) => ({name: `${i}`, label: '', plan: plan(s)}));
    return trialsOf(grid, tuned, cases, models).map((trial, i) => ({settings: settings[i]!, ...trial}));
}

export function tune(grid: WaterGrid, distances: Pick<Tuned, 'distances' | 'otherSource'>, cases: readonly Case[]) {
    const first = {filter: FILTER_GRID[0]!, spread: SPREAD_GRID[0]!};
    const unset: Tuned = {...distances, ...first, noDrift: first.spread, filterHeld: first.filter, spreadHeld: first.spread};
    const widened = filterTrialsOf(grid, unset, cases);
    const filterTrials = widened.filter(t => t.settings.widen === 1);
    // The drift is the velocity the filter estimates with its own chosen settings.
    const {wander, persistMin} = best(filterTrials).settings;
    const filter = {wander, persistMin};
    const spreadTrials = trialsFor(grid, cases, SPREAD_GRID, {...unset, filter}, s => spreadModel(() => s));
    const drifting = spreadTrials.filter(t => t.settings.trust > 0);
    const filterHeld = bestThatHolds(widened), spreadHeld = bestThatHolds(drifting);
    const tuned: Tuned = {
        ...distances,
        filter,
        spread: best(drifting).settings,
        noDrift: best(spreadTrials.filter(t => t.settings.trust === 0)).settings,
        filterHeld: filterHeld.settings,
        spreadHeld: spreadHeld.settings,
    };
    return {tuned, filterTrials: widened, spreadTrials, filterHeld, spreadHeld};
}
