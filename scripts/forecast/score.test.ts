/**
 * The forecast scoring on the hand-labelled days, from the fixtures alone: each model's
 * headline figures, so that a change to a model or to a score shows as a changed number.
 * The measured distances and the settings are the checked-in ones (tuned.json), and the water
 * mask is the fixture's.
 */
import { describe, expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { loadWaterGrid } from '../read-path/water-mask.ts';
import { FILE_HORIZONS_MIN } from '../../src/forecast-model.ts';
import { fileKey, FIXED, FIXED_FINE, scoreFixed } from './fixed.ts';
import { labelledCases, scoreLabelledDays } from './labelled.ts';
import { MODELS } from './models.ts';
import { inHeadline, mean, summarise, type Scored } from './score.ts';
import { readTuned } from './tune.ts';

const at = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const grid = loadWaterGrid(at('../read-path/fixtures/water-mask/water-mask.png'), at('../read-path/fixtures/water-mask/water-mask.json'));
const tuned = readTuned();

/** By model: the deciding score, how often the nine-in-ten water (or the ring) held the next report, and its median km² of water. */
const HEADLINE: Record<string, [score: number, held: number, waterKm2: number]> = {
    ring: [-2.941, 0.526, 12.9],
    stay: [-2.552, 0.816, 35.3],
    waterRing: [-2.897, 0.526, 12.5],
    mockup: [-3.086, 0.965, 85.5],
    bell: [-2.126, 0.763, 32],
    measuredWater: [-2.114, 0.904, 48.4],
    measuredLine: [-2.348, 0.904, 48.4],
    measuredFine: [-2.084, 0.904, 48.4],
    measuredOther: [-2.202, 0.93, 61.1],
    filter: [-1.98, 0.737, 21.5],
    spread: [-2.145, 0.895, 49.6],
    spreadNoDrift: [-2.206, 0.877, 50.1],
    filterHeld: [-1.959, 0.833, 30.9],
    spreadHeld: [-2.145, 0.895, 49.6],
};

describe('forecast scores on the hand-labelled days', () => {
    const {scored, dropped} = scoreLabelledDays(grid, tuned);
    const headline = scored.filter(inHeadline);

    test('the cases', () => {
        expect({cases: scored.length, headline: headline.length, dropped}).toEqual({cases: 192, headline: 114, dropped: {repeat: 1, tooLate: 5, outsideMask: 0, lastOnLand: 0, nextOnLand: 0}});
    });

    test("each model's headline figures, 10 to 90 minutes", () => {
        const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;
        expect(Object.fromEntries(MODELS.map(({name}) => {
            const s = summarise(headline, name);
            return [name, [round(s.score, 3), round(s.held.ring ?? s.held[90]!, 3), round(s.waterKm2, 1)]];
        }))).toEqual(HEADLINE);
    });
});

/**
 * The same figures on the grid the forecasts file holds: the published model, the finer measured
 * distances, and the file written at the build's horizons and read back, with the share of cases
 * it gave the next report no chance.
 */
describe('forecast scores on the hand-labelled days, on the grid the file holds', () => {
    const cases = labelledCases(grid).cases.filter(inHeadline);
    const scored = cases.map(c => ({...c, models: scoreFixed(grid, tuned, c, [FILE_HORIZONS_MIN]).models}) as unknown as Scored);
    const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

    test("each model's headline figures, 10 to 90 minutes", () => {
        expect(Object.fromEntries([FIXED, FIXED_FINE].map(name => {
            const s = summarise(scored, name);
            return [name, [round(s.score, 3), round(s.held[90]!, 3), round(s.waterKm2, 1)]];
        }))).toEqual({[FIXED]: [-1.951, 0.851, 31.1], [FIXED_FINE]: [-2.077, 0.93, 49.6]});
    });

    test('the file as read back', () => {
        const file = fileKey(0);
        expect([
            round(mean(scored.map(s => s.models[file]!.score)), 3),
            round(mean(scored.map(s => s.models[file]!.missed ? 1 : 0)), 3),
        ]).toEqual([-2.022, 0.009]);
    });
});
