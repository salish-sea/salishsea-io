/** The Markdown of the scoring's tables. */
import { bandName, bandOf, BANDS_MIN, QUANTILES, type DistanceTable } from './measured.ts';
import { MODELS, SHARES } from './models.ts';
import { difference, inHeadline, KINDS, summarise, type Scored } from './score.ts';

const table = (head: string[], rows: string[][]) =>
    [head, head.map((_, i) => i === 0 ? '---' : '--:'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');

const score = (x: number) => x.toFixed(3);
const percent = (x: number | undefined) => x === undefined ? '' : `${Math.round(x * 100)}%`;
const km = (x: number) => x >= 100 ? `${Math.round(x)}` : x.toFixed(1);
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(3)}`;
const interval = ({by, low, high}: {by: number, low?: number, high?: number}) =>
    low === undefined ? `${signed(by)}` : `${signed(by)} (${signed(low)} to ${signed(high!)})`;

const COLUMNS = ['score', 'against the map\'s ring (95%)', ...SHARES.map(s => `held ${s}`), 'inside the ring', 'water km²', 'no water', 'centre to next, km', 'no chance'];

function cells(cases: readonly Scored[], model: string): string[] {
    const s = summarise(cases, model);
    return [
        score(s.score), model === 'ring' ? '' : interval(difference(cases, model, 'ring')),
        ...SHARES.map(l => percent(s.held[l])), percent(s.held.ring), km(s.waterKm2), percent(s.noWater), km(s.fromCentreKm), `${s.floored}`,
    ];
}

/** Every model over the same cases. */
export const overall = (cases: readonly Scored[]) =>
    table(['model', ...COLUMNS], MODELS.map(m => [m.label, ...cells(cases, m.name)]));

/** Differences between pairs of models that the map's ring column doesn't show. */
export function otherDifferences(cases: readonly Scored[]): string {
    const pairs: [string, string][] = [['measuredWater', 'measuredLine'], ['measuredWater', 'waterRing'], ['measuredWater', 'bell'], ['bell', 'mockup'], ['bell', 'stay'], ['waterRing', 'stay']];
    const label = (name: string) => MODELS.find(m => m.name === name)!.label;
    return table(['difference in score', 'by (95%)'], pairs.map(([a, b]) => [`${label(a)} less ${label(b)}`, interval(difference(cases, a, b))]));
}

function grouped(cases: readonly Scored[], name: string, keys: readonly string[], keyOf: (c: Scored) => string): string {
    const rows = keys.flatMap(key => {
        const mine = cases.filter(c => keyOf(c) === key);
        return mine.length === 0 ? [] : MODELS.map((m, i) => [i === 0 ? `${key} (${mine.length})` : '', m.label, ...cells(mine, m.name)]);
    });
    return table([name, 'model', ...COLUMNS], rows);
}

export function breakdowns(all: readonly Scored[]): string {
    const headline = all.filter(inHeadline);
    const species = [...new Set(headline.map(c => c.species))].sort();
    const bands = BANDS_MIN.map((_, i) => bandName(i));
    return [
        `### By horizon (every case out to ${BANDS_MIN.at(-1)} minutes)`, grouped(all, 'horizon', bands, c => bandName(bandOf(c.horizonH))),
        '### By species (10 to 90 minutes)', grouped(headline, 'species', species, c => c.species),
        '### By area of the last report (10 to 90 minutes)', grouped(headline, 'area', ['San Juans and Haro Strait', 'Admiralty Inlet and Whidbey', 'Puget Sound', 'elsewhere'], c => c.area),
        '### By kind of last report (10 to 90 minutes)', grouped(headline, 'last report', KINDS, c => c.kind),
        '### Whether the next report is from the last one\'s source, its provider and collection (10 to 90 minutes)',
        grouped(headline, 'next report', ['the same source', 'another source'], c => c.sameSource ? 'the same source' : 'another source'),
        '### Whether the straight line from the last report to the next crosses land (10 to 90 minutes)',
        grouped(headline, 'the line', ['crosses land', 'stays in water'], c => c.crossesLand ? 'crosses land' : 'stays in water'),
    ].join('\n\n');
}

export function distanceTables(distances: DistanceTable): string {
    return Object.entries(distances).map(([species, t]) => [
        `**${species === 'all' ? 'Every species' : species}**`,
        table(['horizon', 'cases', ...QUANTILES.map(q => `water ${q * 100}%`), ...QUANTILES.map(q => `line ${q * 100}%`)],
            BANDS_MIN.map((_, i) => [bandName(i), `${t.cases[i]}`, ...t.water[i]!.map(d => km(d / 1000)), ...t.line[i]!.map(d => km(d / 1000))])),
    ].join('\n\n')).join('\n\n');
}
