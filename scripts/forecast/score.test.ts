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
    ring: [-2.966, 0.522, 13.5],
    stay: [-2.568, 0.814, 35.3],
    waterRing: [-2.921, 0.522, 12.5],
    mockup: [-3.095, 0.965, 85],
    bell: [-2.142, 0.761, 32],
    measuredWater: [-2.128, 0.903, 48.5],
    measuredLine: [-2.364, 0.903, 48.5],
    measuredFine: [-2.098, 0.903, 48.5],
    measuredOther: [-2.218, 0.929, 61.3],
    filter: [-1.998, 0.735, 21.5],
    spread: [-2.155, 0.894, 49.5],
    spreadNoDrift: [-2.216, 0.876, 49.8],
    filterHeld: [-1.975, 0.832, 31],
    spreadHeld: [-2.155, 0.894, 49.5],
};

describe('forecast scores on the hand-labelled days', () => {
    const {scored, dropped} = scoreLabelledDays(grid, tuned);
    const headline = scored.filter(inHeadline);

    test('the cases', () => {
        expect({cases: scored.length, headline: headline.length, dropped}).toEqual({cases: 188, headline: 113, dropped: {nextRelayed: 2, repeat: 1, tooLate: 5, outsideMask: 0, lastOnLand: 0, nextOnLand: 0}});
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
        }))).toEqual({[FIXED]: [-1.967, 0.85, 31.1], [FIXED_FINE]: [-2.091, 0.929, 49.7]});
    });

    test('the file as read back', () => {
        const file = fileKey(0);
        expect([
            round(mean(scored.map(s => s.models[file]!.score)), 3),
            round(mean(scored.map(s => s.models[file]!.missed ? 1 : 0)), 3),
        ]).toEqual([-2.038, 0.009]);
    });
});
