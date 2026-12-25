/**
 * Chooses the settings of the filter and of the spreading on the tuning year: every setting of
 * a small grid is scored on the tuning year's headline cases by the deciding score, and the
 * highest is taken. The scoring year is not read here.
 */
import type { WaterGrid } from '../../src/sea-distance.ts';
import type { Case } from './cases.ts';
import type { FilterSettings } from './filter.ts';
import { filterModel, spreadModel, type Model, type SpreadSettings, type Tuned } from './models.ts';
import { inHeadline, scoreCase } from './score.ts';

/** The research note's grid (appendix A.5). */
export const FILTER_GRID: readonly FilterSettings[] = [0.01, 0.03, 0.1, 0.3, 1, 3, 10]
    .flatMap(wander => [10, 30, 60, 120, 240].map(persistMin => ({wander, persistMin})));

export const SPREAD_WANDERS = [0.03, 0.1, 0.2, 0.4, 0.8, 1.6] as const;
export const TRUSTS = [0.5, 1] as const;
export const PERSIST_MIN = [10, 30, 60, 120] as const;
/** With no velocity trusted there is nothing to fade, so the persistence time is not tried. */
export const SPREAD_GRID: readonly SpreadSettings[] = SPREAD_WANDERS.flatMap(wander => [
    {wander, trust: 0, persistMin: PERSIST_MIN[0]},
    ...TRUSTS.flatMap(trust => PERSIST_MIN.map(persistMin => ({wander, trust, persistMin}))),
]);

export type Trial<S> = {settings: S, score: number};

/** The deciding score of each model, over the headline cases. */
function scoresOf(grid: WaterGrid, tuned: Tuned, cases: readonly Case[], models: readonly Model[]): number[] {
    const headline = cases.filter(inHeadline);
    if (headline.length === 0) throw new Error("no tuning cases to choose settings by");
    const sums = models.map(() => 0);
    const started = Date.now();
    headline.forEach((c, n) => {
        if (n % 250 === 0) console.log(`${n} of ${headline.length}, ${models.length} settings, ${Math.round((Date.now() - started) / 1000)} s`);
        const scored = scoreCase(grid, tuned, c, models);
        models.forEach((m, i) => { sums[i]! += scored.models[m.name]!.score; });
    });
    return sums.map(sum => sum / headline.length);
}

/** The first of the trials with the highest score. */
export const best = <S>(trials: readonly Trial<S>[]): Trial<S> => trials.reduce((a, b) => b.score > a.score ? b : a);

export function tune(grid: WaterGrid, distances: Pick<Tuned, 'distances' | 'otherSource'>, cases: readonly Case[]) {
    const unset: Tuned = {...distances, filter: FILTER_GRID[0]!, spread: SPREAD_GRID[0]!, noDrift: SPREAD_GRID[0]!};
    const trials = <S>(settings: readonly S[], tuned: Tuned, plan: (s: S) => Model['plan']): Trial<S>[] => {
        const models = settings.map((s, i) => ({name: `${i}`, label: '', plan: plan(s)}));
        return scoresOf(grid, tuned, cases, models).map((score, i) => ({settings: settings[i]!, score}));
    };
    const filterTrials = trials(FILTER_GRID, unset, s => filterModel(() => s));
    // The drift is the velocity the filter estimates with its own chosen settings.
    const filter = best(filterTrials).settings;
    const spreadTrials = trials(SPREAD_GRID, {...unset, filter}, s => spreadModel(() => s));
    const tuned: Tuned = {
        ...distances,
        filter,
        spread: best(spreadTrials.filter(t => t.settings.trust > 0)).settings,
        noDrift: best(spreadTrials.filter(t => t.settings.trust === 0)).settings,
    };
    return {tuned, filterTrials, spreadTrials};
}
