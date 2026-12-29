/**
 * Adult lengths on one scale, with a person for comparison (decision 136): a row for each
 * sex the table gives, shortest animal first. The figures are data/field-guide/lengths.tsv,
 * each row quoting its source; the key under the chart links the table. Rendered by the
 * read-path build into the animals pages; nothing here touches the window or the network.
 *
 * One scale with a person on it, because what a watcher asks first is "how big was it?",
 * and a harbour porpoise and a harbour seal, or a minke and a killer whale, are told apart
 * partly by size.
 */

import { css, html, svg } from 'lit';

export interface LengthRow {
  /** The register entity measured: a species, or a population (the Southern Residents). */
  entity_id: string;
  /** What the chart calls it. */
  label: string;
  sex: 'female' | 'male' | 'both';
  /** A typical adult, or the shortest adults of a range; null when only a maximum is known. */
  typical_m: number | null;
  /** The longest, or the top of a range; null when only one figure is known. */
  max_m: number | null;
  /** What the two figures are: "range", "maximum", "one figure", or as the source puts it. */
  kind: string;
}

/** The person drawn for comparison. */
const PERSON_M = 1.75;

const fmt = (m: number) => `${Number(m.toFixed(2))}`;

/** "1.5–1.7 m", "up to 3 m", "about 1.8 m", "about 15 m, up to 18.3 m". */
export function lengthLabel({ typical_m: t, max_m: m, kind }: LengthRow): string {
  if (kind === 'range' && t !== null && m !== null) return `${fmt(t)}–${fmt(m)} m`;
  if (t === null && m !== null) return `up to ${fmt(m)} m`;
  if (m === null && t !== null) return `about ${fmt(t)} m`;
  return `about ${fmt(t!)} m, up to ${fmt(m!)} m`;
}

const SEX_ORDER = { female: 0, both: 1, male: 2 } as const;

/** "Females 6–6.4 m; males 6.9–7.2 m" for one entity, as an entry's facts say it. */
export function lengthNote(rows: readonly LengthRow[]): string {
  return [...rows].sort((a, b) => SEX_ORDER[a.sex] - SEX_ORDER[b.sex]).map((r, i) => {
    const who = { female: 'females', male: 'males', both: 'adults' }[r.sex];
    const text = `${who} ${lengthLabel(r)}`;
    return i ? text : text[0]!.toUpperCase() + text.slice(1);
  }).join('; ');
}

export const lengthChartStyles = css`
  svg.lengths {
    display: block;
    height: auto;
    margin: 1rem 0 0;
    max-width: 45rem;
    width: 100%;
  }
  /* Drawn at about its own size, so its text stays at the scale's sizes (rule 5): the wide
     chart where the column holds its 720 units, the narrow one, its names above its bars,
     on a phone. */
  svg.lengths.narrow {
    display: none;
    max-width: none;
    width: 22.5rem;
  }
  /* On a screen narrower than the narrow chart, it scrolls rather than shrinks. */
  .lengths-chart {
    overflow-x: auto;
  }
  /* A name lies across the grid's lines when stacked above its bars, so it is edged in the
     page's colour, which hides the lines behind it. */
  svg.lengths.narrow text {
    paint-order: stroke;
    stroke: var(--color-surface);
    stroke-linejoin: round;
    stroke-width: 4px;
  }
  @media (max-width: 47.5rem) {
    svg.lengths.wide { display: none; }
    svg.lengths.narrow { display: block; }
  }
  svg.lengths text {
    fill: currentColor;
    font-size: var(--fs-body2);
    font-weight: 300;
  }
  svg.lengths text.figure {
    fill: var(--color-text-secondary);
  }
  svg.lengths text.sex {
    fill: var(--color-text-secondary);
    font-size: var(--fs-caption);
    font-weight: 400;
  }
  /* Data colours: a typical adult in a dark slate, and the stretch up to the longest in a
     light one, so the pair reads as one bar whose end is less certain; the person in an
     orange no animal's bar uses, so it stands out as the thing to compare with. */
  svg.lengths rect.typical { fill: var(--length-typical); }
  svg.lengths rect.up-to { fill: var(--length-up-to); }
  svg.lengths rect.person { fill: var(--length-person); }
  svg.lengths line.grid { stroke: var(--color-border); }
  .lengths-key {
    color: var(--color-text-secondary);
    font-size: var(--fs-body2);
    max-width: 40rem;
  }
  /* Data colours: the chart's own, above. */
  .lengths-key .swatch {
    display: inline-block;
    height: 10px;
    margin-right: 2px;
    width: 16px;
  }
  .lengths-key .swatch.typical { background: var(--length-typical); }
  .lengths-key .swatch.up-to { background: var(--length-up-to); }
`;

const ROW = 17, GAP = 9, SEX = 52;
/** Wide: names in a column of their own left of the bars. Narrow: each name on a line above its bars. */
const LAYOUTS = {
  wide: { width: 720, label: 230 },
  narrow: { width: 360, label: 0 },
} as const;

/**
 * The chart of these entities' rows, in the order of their longest figure, drawn twice,
 * wide and narrow; the styles show the one that fits.
 */
export function renderLengthChart(rows: readonly LengthRow[], entityIds: readonly string[]) {
  return html`<div class="lengths-chart">${drawLengthChart(rows, entityIds, 'wide')}${drawLengthChart(rows, entityIds, 'narrow')}</div>`;
}

function drawLengthChart(rows: readonly LengthRow[], entityIds: readonly string[], layout: keyof typeof LAYOUTS) {
  const { width: WIDTH, label: LABEL } = LAYOUTS[layout];
  const stacked = layout === 'narrow';
  const longest = (r: LengthRow) => r.max_m ?? r.typical_m ?? 0;
  const byEntity = new Map<string, LengthRow[]>();
  for (const id of new Set(entityIds)) {
    const own = rows.filter(r => r.entity_id === id).sort((a, b) => SEX_ORDER[a.sex] - SEX_ORDER[b.sex]);
    if (own.length) byEntity.set(id, own);
  }
  const groups = [...byEntity.values()].sort((a, b) => Math.max(...a.map(longest)) - Math.max(...b.map(longest)));
  if (!groups.length) return html``;
  const top = Math.max(...groups.flat().map(longest));
  // Room after the longest bar for its label, "about 15 m, up to 18.3 m" being the longest.
  const scale = (WIDTH - LABEL - SEX - 190) / top;
  const x0 = LABEL + SEX;

  const bar = (y: number, t: number | null, m: number | null, cls: string) => svg`
    ${t !== null ? svg`<rect x=${x0} y=${y + 3} width=${(t * scale).toFixed(1)} height="10" class=${cls}></rect>` : ''}
    ${m !== null && (t === null || m > t)
      ? svg`<rect x=${(x0 + (t ?? 0) * scale).toFixed(1)} y=${y + 3} width=${((m - (t ?? 0)) * scale).toFixed(1)} height="10" class="up-to"></rect>`
      : ''}`;

  const parts = [];
  let y = 4;
  // A name: in its column, level with its first row; or, stacked, on a line of its own.
  const name = (label: string) => {
    if (!stacked) return svg`<text x=${LABEL - 8} y=${y + 12} text-anchor="end">${label}</text>`;
    const text = svg`<text x="0" y=${y + 12}>${label}</text>`;
    y += ROW;
    return text;
  };
  parts.push(svg`${name('A person')}${bar(y, PERSON_M, null, 'person')}
    <text x=${(x0 + PERSON_M * scale + 6).toFixed(1)} y=${y + 12} class="figure">${fmt(PERSON_M)} m</text>`);
  y += ROW + GAP;
  for (const group of groups) {
    group.forEach((r, i) => {
      const end = Math.max(...[r.typical_m, r.max_m].filter((v): v is number => v !== null));
      const label = i === 0 ? name(r.label) : '';
      parts.push(svg`
        ${label}
        ${r.sex !== 'both' ? svg`<text x=${x0 - 6} y=${y + 12} text-anchor="end" class="sex">${r.sex}</text>` : ''}
        ${bar(y, r.typical_m, r.max_m, 'typical')}
        <text x=${(x0 + end * scale + 6).toFixed(1)} y=${y + 12} class="figure">${lengthLabel(r)}</text>`);
      y += ROW;
    });
    y += GAP;
  }
  // The finest step whose labels, "10" or "2.5", have room between them.
  const step = [0.5, 1, 2, 5, 10].find(s => s * scale >= 26) ?? 10;
  const ticks: number[] = [];
  for (let m = 0; m <= top + 1e-9; m += step) ticks.push(m);
  return html`<svg class=${`lengths ${layout}`} viewBox="0 0 ${WIDTH} ${y + 20}" width=${WIDTH} role="img" aria-label="Adult lengths on one scale, with a person for comparison">
    ${ticks.map(m => svg`<line x1=${(x0 + m * scale).toFixed(1)} x2=${(x0 + m * scale).toFixed(1)} y1="0" y2=${y} class="grid"></line>
      <text x=${(x0 + m * scale).toFixed(1)} y=${y + 14} text-anchor="middle" class="figure">${fmt(m)}${m + step > top ? ' m' : ''}</text>`)}
    ${parts}
  </svg>`;
}

/** The chart's key: what the two shades mean, where the figures come from, and the table. */
export function renderLengthKey(killerWhales: boolean, tableHref: string) {
  const where = killerWhales
    ? 'Killer whale lengths were measured from drones in the Salish Sea; the others are figures for the whole species, from NOAA Fisheries and other agencies.'
    : 'These are figures for the whole species, from NOAA Fisheries and other agencies.';
  return html`<p class="lengths-key"><span class="swatch typical"></span> a typical adult, or the shortest adults;
    <span class="swatch up-to"></span> up to the longest. A bar that is all pale means we have only a maximum.
    ${where} <a href=${tableHref}>Every figure, with its source</a>.</p>`;
}
