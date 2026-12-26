/** The Markdown of the section on the grid the forecasts file holds (fixed.ts). */
import { FILE_HORIZONS_MIN } from '../../src/forecast-model.ts';
import { blendKey, fileKey, FIXED, FIXED_FINE, HORIZON_SETS, scaledKey, type Size } from './fixed.ts';
import { bandName, bandOf, BANDS_MIN, quantile } from './measured.ts';
import { SHARES } from './models.ts';
import { difference, HONEST, mean, summarise, verdicts, type Scored } from './score.ts';
import { interval, km, score, table } from './tables.ts';

/** Blending may cost this much in the score, either way, before the file needs more horizons. */
const MOST_BLEND_COST = 0.01;

/** The shortest set of horizons whose blend is within MOST_BLEND_COST of the exact model, or the longest tried. */
export function chosenHorizons(headline: readonly Scored[]): {horizons: readonly number[], met: boolean} {
    const horizons = HORIZON_SETS.find((_, n) => Math.abs(difference(headline, blendKey(n), FIXED).by) < MOST_BLEND_COST);
    return horizons ? {horizons, met: true} : {horizons: HORIZON_SETS.at(-1)!, met: false};
}

const named = (horizons: readonly number[]) => `${horizons.length}: ${horizons.join(', ')}`;
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(3)}`;
const oneDecimal = (x: number) => `${(x * 100).toFixed(1)}%`;
const medianAnd95th = (values: number[]) => {
    const sorted = values.sort((a, b) => a - b);
    return [quantile(sorted, 0.5), quantile(sorted, 0.95)];
};

/** The section, over the headline cases. */
export function fixedSection(headline: readonly Scored[], fileSizes: readonly (readonly Size[])[], times: number[], memory: {loadedMb: number, peakMb: number}): string {
    const rows: [string, string, string][] = [
        ['Filter, tuned to hold', "the other sections'", 'filterHeld'], ['Filter, tuned to hold', "the file's", FIXED],
        ['Measured distances, finer shape', "the other sections'", 'measuredFine'], ['Measured distances, finer shape', "the file's", FIXED_FINE],
    ];
    const grids = table(['model', 'grid', 'score', ...SHARES.map(s => `held ${s}`), 'water km²'], rows.map(([label, grid, key]) => {
        const s = summarise(headline, key);
        return [label, grid, score(s.score), ...SHARES.map(l => oneDecimal(s.held[l]!)), km(s.waterKm2)];
    }));
    const gridDifferences = table(['difference in score', 'by (95%)'], [
        ["Filter: the file's grid less the other", interval(difference(headline, FIXED, 'filterHeld'))],
        ["Measured distances: the file's grid less the other", interval(difference(headline, FIXED_FINE, 'measuredFine'))],
        ["On the file's grid, the filter less the measured distances", interval(difference(headline, FIXED, FIXED_FINE))],
    ]);
    const verdict = verdicts(headline, [FIXED_FINE, FIXED])[0]!;
    const honest = verdict.heldNine >= HONEST[0] && verdict.heldNine <= HONEST[1];
    const kept = `On the file's grid the plan's rule **${verdict.kept ? 'still keeps' : 'no longer keeps'}** the filter: its nine-in-ten water held the next report ${oneDecimal(verdict.heldNine)} of the time, ${honest ? 'between' : 'outside'} 85 and 95, and it scores ${interval(verdict.difference)} against the measured distances, finer shape, on the same grid (which hold ${oneDecimal(summarise(headline, FIXED_FINE).held[90]!)}).`;

    const bands = BANDS_MIN.map((_, i) => i).filter(i => headline.some(c => bandOf(c.horizonH) === i));
    const blending = table(['horizons (minutes)', 'all', ...bands.map(bandName)], HORIZON_SETS.map((set, n) => [
        named(set), interval(difference(headline, blendKey(n), FIXED)),
        ...bands.map(b => interval(difference(headline.filter(c => bandOf(c.horizonH) === b), blendKey(n), FIXED))),
    ]));
    const missed = (key: string) => oneDecimal(mean(headline.map(c => c.models[key]!.missed ? 1 : 0)));
    const readBack = table(['horizons (minutes)', 'score', 'against the exact model (95%)', 'the same, scaled to sum to one', 'next report given no chance'], [
        ['the exact model', score(summarise(headline, FIXED).score), '', '', missed(FIXED)],
        ...HORIZON_SETS.map((set, n) => [
            named(set), score(summarise(headline, fileKey(n)).score),
            interval(difference(headline, fileKey(n), FIXED)), interval(difference(headline, scaledKey(n), FIXED)), missed(fileKey(n)),
        ]),
    ]);
    const sizes = table(['horizons', 'raw KB, median', 'raw KB, 95th', 'zstd KB, median', 'zstd KB, 95th'], HORIZON_SETS.map((set, n) => [
        `${set.length}`,
        ...medianAnd95th(fileSizes.map(c => c[n]!.bytes)).map(b => (b / 1000).toFixed(1)),
        ...medianAnd95th(fileSizes.map(c => c[n]!.zstdBytes)).map(b => (b / 1000).toFixed(1)),
    ]));
    const [medianMs, mostMs] = medianAnd95th([...times]).map(ms => Math.round(ms!));
    const builtSet = HORIZON_SETS.findIndex(set => set.join() === FILE_HORIZONS_MIN.join());
    const whole = difference(headline, fileKey(builtSet), FIXED).by, scaled = difference(headline, scaledKey(builtSet), FIXED).by;
    const madeOf = `At the build's ${FILE_HORIZONS_MIN.length} horizons the file scores ${signed(whole)} against the exact model. Of that, ${signed(whole - scaled)} is only that the kept cells sum to 0.95 of the chance and not to one (the logarithm of 0.95 is ${signed(Math.log(0.95))}): with its values scaled to sum to one it would score ${signed(scaled)}, which is what cutting, rounding and blending cost beyond that. The file is not scaled. Its values are the model's own chances per km², which the map draws as strengths, and scaling them would overstate them.`;
    const {horizons, met} = chosenHorizons(headline);
    const chosen = met
        ? `The shortest set tried that costs less than ${MOST_BLEND_COST} either way over all the cases is ${named(horizons)}.`
        : `No set tried costs less than ${MOST_BLEND_COST} either way over all the cases; the longest is ${named(horizons)}.`;
    const builds = horizons.join() === FILE_HORIZONS_MIN.join()
        ? "The build's list (`FILE_HORIZONS_MIN`) is this one."
        : `**The build's list (\`FILE_HORIZONS_MIN\`) is not this one: it is ${named(FILE_HORIZONS_MIN)}.**`;

    const over = bands.filter(b => Math.abs(difference(headline.filter(c => bandOf(c.horizonH) === b), blendKey(HORIZON_SETS.indexOf(horizons)), FIXED).by) >= MOST_BLEND_COST);
    const inBands = over.length === 0 ? 'No band by itself costs that much.' : `By itself, ${over.map(b => bandName(b)).join(' and ')} costs more than that.`;

    return `## On the grid the forecasts file holds

The file (decision 149) holds a fixed grid for the whole Salish Sea, each cell a block of five by five of the water mask's cells, about 450 m. The other sections score on 500 m samples centred on each last report. Here the filter, which the build publishes for three or more reports and for a last report that is an area, is worked out on the mask's cells and summed into the fixed grid's, a cell's chance lies evenly over its water, and the water said to hold the group so often is the densest cells holding that much of the chance. ${headline.length} headline cases of the scoring year.

${grids}

${gridDifferences}

${kept}

### Blending between horizons

The file holds the model at set times after the last report, and the browser blends the two around the time asked about in a straight line. This is the exact model blended so, with nothing cut or rounded, less the exact model at the time itself. The bands are by the time asked about.

${blending}

${chosen} ${inBands} ${builds}

### The file as read back

Each case's forecast written to the file at each set of horizons, cut to the densest cells holding 95 in 100 of the chance, rounded to 0.0001 chance per km², parsed, and read by \`forecastAt\` at the case's own time. The last column is how often the forecast alone, without the even part, gave the water within the next report's radius no chance.

${readBack}

${madeOf}

### The size and cost of one group's forecast

The group's entry in the file, over the same cases.

${sizes}

Making one group's forecast as the build will (\`makeForecast\` and writing the file, at ${FILE_HORIZONS_MIN.length} horizons; for these cases, of three or more reports, that is the filter) took ${medianMs} ms at the median and ${mostMs} ms at the 95th percentile on a desktop computer.

The case of any number of reports that reaches farthest, made the same way in a process of its own: its peak size was ${memory.peakMb} MB, of which ${memory.loadedMb} MB was there once the mask was loaded.`;
}
