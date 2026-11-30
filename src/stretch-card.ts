import { css, html, LitElement, nothing, svg, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { Temporal } from 'temporal-polyfill';
import { linkStyles } from './icons.ts';
import { observedClock, OBSERVATION_TIME_ZONE } from './constants.ts';
import {
  BOUT_ALPHA, CETACEA, speciesColour, speciesName, stretchClock, taxonParts,
  type Names,
} from './stretches.ts';
import type { Occurrence, Stretch, StretchBout, StretchDay, StretchHydrophone } from './types.ts';

/** The width of a strip's track in its own units; the SVG stretches it to the card. */
const TRACK_W = 1000;
const ROW_H = 12;
/** A tick's width in track units: about a pixel and a half on a sidebar's card. */
const TICK_W = 7;

/** The Pacific day's start and end in epoch milliseconds, and the wall-clock hours' positions. */
export function dayAxis(date: string): {startMs: number, endMs: number, hours: {hour: number, at: number}[]} {
  const start = Temporal.PlainDate.from(date).toZonedDateTime({timeZone: OBSERVATION_TIME_ZONE, plainTime: '00:00:00'});
  const end = start.add({days: 1});
  const startMs = start.epochMilliseconds;
  const endMs = end.epochMilliseconds;
  return {
    startMs, endMs,
    hours: [0, 3, 6, 9, 12, 15, 18, 21, 24].map(hour => ({
      hour,
      at: ((hour === 24 ? endMs : start.with({hour}).epochMilliseconds) - startMs) / (endMs - startMs),
    })),
  };
}

/**
 * One stretch of one species' detections at one hydrophone, as a card in the day's list
 * (decision 125). It says what the detections claim, how many a person has confirmed, the
 * bouts of the same species that overlap it, and shows the hydrophone's whole day as a
 * strip, this stretch highlighted, with the strip of each hydrophone that hears the same
 * water beneath it on the same time axis. Everything it says is in the day's file.
 */
@customElement('stretch-card')
export class StretchCard extends LitElement {
  static styles = [linkStyles, css`
    :host {
      background-color: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      display: block;
      font-size: var(--fs-body2);
      line-height: 1.5;
      padding: 0.625rem 0.75rem;
    }
    :host(.focused) {
      background-color: var(--color-primary-tint);
      border-color: var(--color-primary);
    }
    header {
      align-items: baseline;
      display: flex;
      gap: 0.375rem;
    }
    .dot {
      align-self: flex-start;
      border: 2px solid var(--color-surface);
      border-radius: 50%;
      box-shadow: 0 0 0 1px var(--color-border-strong);
      display: inline-block;
      flex: none;
      height: 0.75rem;
      margin-top: calc((1.5em - 1rem) / 2);
      width: 0.75rem;
    }
    .dot.unconfirmed {
      border-color: var(--species-color);
    }
    .title {
      flex-grow: 1;
    }
    time {
      color: var(--color-text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-mono);
      white-space: nowrap;
    }
    p {
      margin: 0.25rem 0 0;
    }
    .where, .counts {
      color: var(--color-text-secondary);
    }
    ul.taxa {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      list-style: none;
      margin: 0.375rem 0 0;
      padding: 0;
    }
    ul.taxa li {
      background: var(--color-fill);
      border: 1px solid transparent;
      border-radius: 999px;
      line-height: 22px;
      padding: 0 8px;
      white-space: nowrap;
    }
    /* A claim of the detectors that nobody has answered, hedged as a sighting's possible animal is. */
    ul.taxa li.claim {
      background: transparent;
      border: 1px dashed var(--color-border-strong);
    }
    .support {
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      margin-left: 0.25rem;
    }
    h4 {
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      margin: 0.75rem 0 0.25rem;
    }
    ul.bouts {
      list-style: none;
      margin: 0.25rem 0 0;
      padding: 0;
    }
    ul.bouts button {
      background: none;
      border: 0;
      color: var(--color-primary);
      cursor: pointer;
      font-family: inherit;
      font-size: var(--fs-body2);
      padding: 0;
      text-align: left;
    }
    ul.bouts button:hover {
      color: var(--color-primary-hover);
    }
    ul.bouts button:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }
    ul.bouts li {
      margin-top: 0.25rem;
    }
    .tags {
      color: var(--color-text-secondary);
    }
    /* The strip of a hydrophone's day: names in a column, a track for each species. */
    .strip {
      display: grid;
      grid-template-columns: 7rem 1fr;
      margin-top: 0.25rem;
      position: relative;
    }
    .strip .label {
      color: var(--color-text-secondary);
      font-size: var(--fs-caption);
      font-weight: 400;
      line-height: 16px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .strip svg {
      display: block;
      height: 12px;
      margin: 2px 0;
      width: 100%;
    }
    .strip .axis {
      color: var(--color-text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-caption);
      font-weight: 400;
      height: 16px;
      position: relative;
    }
    .strip .axis span {
      position: absolute;
      transform: translateX(-50%);
    }
    .strip .axis span:first-child {
      transform: none;
    }
    .strip .axis span:last-child {
      transform: translateX(-100%);
    }
    /* Behind the tracks, over the rows of the one hydrophone: the stretch, and the hours not yet come. */
    .strip .band {
      grid-column: 2;
      pointer-events: none;
      position: relative;
    }
    .strip .band > div {
      bottom: 0;
      position: absolute;
      top: 0;
    }
    /* The stretch on its species' row, and the detections counted on it that lie in other rows. */
    svg .stretch {
      fill: color-mix(in srgb, var(--color-primary) 22%, transparent);
      stroke: var(--color-primary);
      stroke-width: 1px;
      vector-effect: non-scaling-stroke;
    }
    svg rect.own {
      stroke: var(--color-primary);
      stroke-width: 1.5px;
    }
    .strip .band .not-yet {
      background: var(--color-surface-subtle);
      right: 0;
    }
    .strip .band .grid {
      border-left: 1px solid var(--color-border);
      width: 0;
    }
    .strip-name {
      color: var(--color-text-secondary);
      font-size: var(--fs-caption);
      font-weight: 400;
      margin: 0.5rem 0 0;
    }
    .key {
      color: var(--color-text-muted);
      display: flex;
      flex-wrap: wrap;
      font-size: var(--fs-caption);
      font-weight: 400;
      gap: 0.25rem 0.75rem;
      margin: 0.5rem 0 0;
    }
    .key span {
      align-items: center;
      display: inline-flex;
      gap: 0.25rem;
    }
    .key svg {
      height: 12px;
      width: 12px;
    }
    .listen {
      display: inline-block;
      margin-top: 0.5rem;
    }
  `];

  @property({attribute: false}) stretch!: Stretch;
  /** The day's file, for the hydrophones' ticks. */
  @property({attribute: false}) day!: StretchDay;
  @property({attribute: false}) names: Names = new Map();
  /** The day's occurrences, which the stretch's bouts are among. */
  @property({attribute: false}) occurrences: readonly Occurrence[] = [];
  /** The Pacific day, YYYY-MM-DD, the strips span. */
  @property({type: String}) date = '';
  /** Now in epoch milliseconds when the day is today: the strip greys what has not come. */
  @property({attribute: false}) nowMs: number | null = null;
  @property({type: Boolean, reflect: true}) focused = false;

  protected updated(changed: PropertyValues<this>): void {
    // Optional because jsdom, which the tests run in, has no scrollIntoView; every browser does.
    if (changed.has('focused') && this.focused)
      this.scrollIntoView?.({block: 'center'});
  }

  protected render() {
    const {stretch, day, names} = this;
    const hydrophone = day.hydrophones.find(h => h.id === stretch.hydrophone);
    if (!hydrophone) return nothing;
    const colour = speciesColour(names, stretch.species);
    const name = speciesName(names, stretch.species);
    const unconfirmed = stretch.confirmed === 0;
    const ecotypes = taxonParts(stretch, names).filter(part => part.ecotype);
    const bouts = stretch.bouts.flatMap(id => this.occurrences.filter(o => o.id === id));
    const others = hydrophone.overlaps.flatMap(id => day.hydrophones.filter(h => h.id === id));
    const counts = `${stretch.detections} detection${stretch.detections === 1 ? '' : 's'}`
      + (stretch.confirmed ? `, ${stretch.confirmed} confirmed` : ', none confirmed yet');
    const whale = stretch.whale_only.detections;
    return html`
      <header>
        <span class="dot ${unconfirmed ? 'unconfirmed' : ''}"
          style="background-color: ${unconfirmed ? '#ffffff' : colour}; --species-color: ${colour}"></span>
        <span class="title"><b>${name}</b></span>
        <time>${stretchClock(stretch)}</time>
      </header>
      <p class="where">${hydrophone.name} hydrophone</p>
      ${ecotypes.length ? html`<ul class="taxa">${ecotypes.map(part => html`
        <li class=${part.confirmed ? '' : 'claim'} title=${`${part.detections} detections, ${part.confirmed} confirmed`}>${
          part.confirmed ? part.label : `${part.label}?`}<span class="support">${part.detections}</span></li>`)}</ul>` : nothing}
      <p class="counts">${counts}${whale
        ? html`, and also ${whale} detection${whale === 1 ? '' : 's'} of a whale, species not known, within 30 minutes` : nothing}.</p>
      ${bouts.length ? html`<h4>Bouts it overlaps</h4><ul class="bouts">${bouts.map(bout => html`
        <li><button type="button" @click=${() => this.focusBout(bout)}>${observedClock(bout.observed_at)}${
          bout.observed_until ? `–${observedClock(bout.observed_until)}` : ''} ${bout.body || speciesName(this.names, bout.taxon.entity_id ?? CETACEA)}</button>${
          bout.identifiers?.length ? html` <span class="tags">${bout.identifiers.join(', ')}</span>` : nothing}</li>`)}</ul>` : nothing}
      <h4>${hydrophone.name}, the whole day</h4>
      ${this.strip(hydrophone, stretch)}
      ${others.map(other => html`<p class="strip-name">${other.name}, which hears the same water</p>${this.strip(other, null)}`)}
      ${this.key(colour)}
      <a class="listen" href=${`https://live.orcasound.net/listen/${hydrophone.slug}`} target="_blank" rel="noopener">Listen at ${hydrophone.name} on Orcasound</a>
    `;
  }

  private focusBout(bout: Occurrence) {
    this.dispatchEvent(new CustomEvent('focus-occurrence', {bubbles: true, composed: true, detail: bout}));
  }

  /** A row for each species the hydrophone heard, a tick for each detection and a span for each bout. */
  private strip(hydrophone: StretchHydrophone, highlight: Stretch | null) {
    const {startMs, endMs, hours} = dayAxis(this.date);
    const span = endMs - startMs;
    const x = (ms: number) => Math.max(0, Math.min(TRACK_W, (ms - startMs) / span * TRACK_W));
    const pct = (ms: number) => `${Math.max(0, Math.min(1, (ms - startMs) / span)) * 100}%`;
    const bouts = hydrophone.bouts;
    const own = highlight ? this.day.stretches.indexOf(highlight) : -1;
    const perSpecies = new Map<string, number>();
    for (const [, taxon] of hydrophone.detections) {
      const species = this.day.species[taxon] ?? taxon;
      perSpecies.set(species, (perSpecies.get(species) ?? 0) + 1);
    }
    for (const bout of bouts) {
      const species = this.day.species[bout.species] ?? bout.species;
      perSpecies.set(species, perSpecies.get(species) ?? 0);
    }
    const rows = [...perSpecies].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([species]) => species);
    const nowShown = this.nowMs !== null && this.nowMs >= startMs && this.nowMs < endMs;
    return html`<div class="strip" role="img" aria-label=${this.stripSummary(hydrophone, rows)}>
      <span></span>
      <div class="axis">${hours.filter(({hour}) => hour % 6 === 0 || hour === 24).map(({hour, at}) =>
        html`<span style="left: ${at * 100}%">${String(hour % 24).padStart(2, '0')}</span>`)}</div>
      <div class="band" style="grid-row: 2 / span ${Math.max(1, rows.length)}">
        ${hours.slice(1, -1).map(({at}) => html`<div class="grid" style="left: ${at * 100}%"></div>`)}
        ${nowShown ? html`<div class="not-yet" style="left: ${pct(this.nowMs!)}"></div>` : nothing}
      </div>
      ${rows.map((species, i) => {
        const colour = speciesColour(this.names, species);
        const mine = hydrophone.detections.filter(([, taxon]) => (this.day.species[taxon] ?? taxon) === species);
        return html`
          <span class="label" style="grid-column: 1; grid-row: ${i + 2}">${speciesName(this.names, species)}</span>
          <svg viewBox="0 0 ${TRACK_W} ${ROW_H}" preserveAspectRatio="none" style="grid-column: 2; grid-row: ${i + 2}" aria-hidden="true">
            ${highlight && highlight.species === species ? svg`<rect class="stretch" x=${x(Date.parse(highlight.started_at)) - TICK_W} y="0" width=${x(Date.parse(highlight.ended_at)) - x(Date.parse(highlight.started_at)) + 2 * TICK_W} height=${ROW_H}></rect>` : nothing}
            ${bouts.filter(b => (this.day.species[b.species] ?? b.species) === species).map(b => this.boutSpan(b, colour, x))}
            ${mine.map(([at, , confirmed, index]) => svg`<rect class=${index === own && species !== highlight?.species ? 'own' : ''} x=${x(at * 1000) - TICK_W / 2} y=${confirmed ? 1 : 1.5} width=${TICK_W} height=${confirmed ? 10 : 9}
              fill=${confirmed ? colour : '#ffffff'} stroke=${confirmed ? 'none' : colour} stroke-width="1" vector-effect="non-scaling-stroke"></rect>`)}
          </svg>`;
      })}
    </div>`;
  }

  private boutSpan(bout: StretchBout, colour: string, x: (ms: number) => number) {
    const from = x(Date.parse(bout.started_at));
    // A bout moderators have not closed is as long as it has been so far, so a tick wide.
    const width = Math.max(TICK_W, (bout.ended_at ? x(Date.parse(bout.ended_at)) : from) - from);
    return svg`<rect x=${from} y="0" width=${width} height=${ROW_H} fill=${colour} fill-opacity=${BOUT_ALPHA}></rect>
      <rect x=${from} y="10" width=${width} height="2" fill=${colour}></rect>`;
  }

  private stripSummary(hydrophone: StretchHydrophone, rows: string[]): string {
    return `${hydrophone.name}'s day: ${hydrophone.detections.length} detections of ${rows.map(r => speciesName(this.names, r)).join(', ')}`;
  }

  /** What the strip's marks mean, drawn with the colours the strip uses. */
  private key(colour: string) {
    return html`<p class="key">
      <span><svg viewBox="0 0 12 12" aria-hidden="true">${svg`<rect x="4" y="1" width="4" height="10" fill=${colour}></rect>`}</svg>confirmed detection</span>
      <span><svg viewBox="0 0 12 12" aria-hidden="true">${svg`<rect x="4" y="1.5" width="4" height="9" fill="#ffffff" stroke=${colour}></rect>`}</svg>unconfirmed detection</span>
      <span><svg viewBox="0 0 12 12" aria-hidden="true">${svg`<rect x="1" y="0" width="10" height="12" fill=${colour} fill-opacity=${BOUT_ALPHA}></rect><rect x="1" y="10" width="10" height="2" fill=${colour}></rect>`}</svg>bout</span>
      <span><svg viewBox="0 0 12 12" aria-hidden="true"><rect class="stretch" x="0" y="0" width="12" height="12"></rect></svg>this stretch</span>
    </p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'stretch-card': StretchCard;
  }
}
