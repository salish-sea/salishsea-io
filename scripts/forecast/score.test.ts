/**
 * The forecast scoring on the hand-labelled days, from the fixtures alone: each model's
 * headline figures, so that a change to a model or to a score shows as a changed number.
 * The measured distances are the checked-in ones (measured-distances.json), and the water
 * mask is the fixture's.
 */
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

import { loadWaterGrid } from '../read-path/water-mask.ts';
import { scoreLabelledDays } from './labelled.ts';
import type { DistanceTable } from './measured.ts';
import { MODELS } from './models.ts';
import { inHeadline, summarise } from './score.ts';

const at = (name: string) => new URL(name, import.meta.url).pathname;
const grid = loadWaterGrid(at('../read-path/fixtures/water-mask/water-mask.png'), at('../read-path/fixtures/water-mask/water-mask.json'));
const distances = JSON.parse(readFileSync(at('measured-distances.json'), 'utf8')) as DistanceTable;

/** By model: the deciding score, how often the nine-in-ten water (or the ring) held the next report, and its median km² of water. */
const HEADLINE: Record<string, [score: number, held: number, waterKm2: number]> = {
    ring: [-2.957, 0.527, 12.9],
    stay: [-2.558, 0.8, 35.3],
    waterRing: [-2.881, 0.518, 12.5],
    mockup: [-3.088, 0.964, 85.5],
    bell: [-2.134, 0.773, 32],
    measuredWater: [-2.133, 0.918, 49.6],
    measuredLine: [-2.361, 0.918, 51],
};

describe('forecast scores on the hand-labelled days', () => {
    const {scored, dropped} = scoreLabelledDays(grid, distances);
    const headline = scored.filter(inHeadline);

    test('the cases', () => {
        expect({cases: scored.length, headline: headline.length, dropped}).toEqual({cases: 184, headline: 110, dropped: {repeat: 1, tooLate: 5, outsideMask: 0, lastOnLand: 0, nextOnLand: 0}});
    });

    test("each model's headline figures, 10 to 90 minutes", () => {
        const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;
        expect(Object.fromEntries(MODELS.map(({name}) => {
            const s = summarise(headline, name);
            return [name, [round(s.score, 3), round(s.held.ring ?? s.held[90]!, 3), round(s.waterKm2, 1)]];
        }))).toEqual(HEADLINE);
    });
});
