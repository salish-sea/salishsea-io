import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { linkStyles } from './icons.ts';
import { revealCard } from './reveal.ts';
import {
  axisLabels, axisZoneName, DEFAULT_TRACK_PX, speciesGroup, speciesName, stripSpan, stretchClock, taxonLabel, taxonParts,
  type Names,
} from './stretches.ts';
import { animalColour } from './symbology.ts';
import { observationToday, observedClock, observedClockRange, observedDate } from './constants.ts';
import { mapIcons } from './map-icons.ts';
import { DARK, LIGHT } from './map-palette.ts';
import { SchemeController } from './theme.ts';
import type { DetectionTick, Stretch, StretchDay, StretchHydrophone } from './types.ts';

/**
 * How long before a detection its recording starts. In orcasite's player the sound a detector
 * heard is about 2 seconds earlier than the detection's time, and a listener presses the button
 * after hearing something, so playback from the time itself starts partway into the call or
 * after it. orcasite's own report pages start 15 seconds before.
 */
const LEAD_MS = 15_000;

/** The hydrophone's icon, as the map draws it. */
const HYDROPHONE_ICON = {light: mapIcons(LIGHT).hydrophone, dark: mapIcons(DARK).hydrophone};

/**
 * The recording at a hydrophone from just before `fromMs`, on orcasite's page for a new bout:
 * anyone can play it and see the detections with their candidates, and a moderator can also mark
 * the bout's start and end and save it. It needs no candidate, so a stretch, which holds many,
 * links to it (bd salish-fizm.11). `untilMs` asks the page to show the recording that far;
 * without it the page shows 5 to 20 minutes after the start, which is enough for one detection. The time and category are as orcasite's own "New bout" button on a candidate's
 * page writes them; every stretch is of an animal, so the category is biophony.
 */
export function newBoutUrl(slug: string, fromMs: number, untilMs?: number): string {
  const query = new URLSearchParams({
    time: new Date(fromMs - LEAD_MS).toISOString(),
    ...(untilMs === undefined ? {} : {until: new Date(untilMs).toISOString()}),
    category: 'biophony',
  });
  return `https://live.orcasound.net/bouts/new/${encodeURIComponent(slug)}?${query}`;
}

/** How near a detection's bar a press must be to open it, in pixels: half of a 44px target (rule 12 of the style guide). */
const REACH_PX = 22;

/**
 * The tick whose bar is nearest a point on a timeline's rows, or undefined if none is within
 * REACH_PX. `x` and `y` are from the rows' top left corner; `rowPx` is a row's height.
 */
export function tickAt(ticks: readonly DetectionTick[], taxa: readonly string[], x: number, y: number,
  {startMs, endMs, width, rowPx}: {startMs: number, endMs: number, width: number, rowPx: number}): DetectionTick | undefined {
  let nearest: DetectionTick | undefined;
  let least = REACH_PX;
  for (const tick of ticks) {
    const dx = (tick[0] * 1000 - startMs) / (endMs - startMs) * width - x;
    const dy = (taxa.indexOf(tick[1]) + 0.5) * rowPx - y;
    const away = Math.hypot(dx, dy);
    if (away <= least) [nearest, least] = [tick, away];
  }
  return nearest;
}

/**
 * One stretch of one species' detections at one hydrophone, as a card in the day's list
 * (decision 125). It says what the detections claim and how many a person has confirmed,
 * and draws the stretch's own time as a timeline: a row for each taxon, a bar for each
 * detection (hollow if nobody has confirmed it, solid if someone has, the solid ones over
 * the hollow), with the detections of each hydrophone that hears the same water beneath it
 * on the same axis. Everything it says is in the day's file; bouts are not on the card.
 */
@customElement('stretch-card')
export class StretchCard extends LitElement {
  readonly #theme = new SchemeController(this);

  static styles = [linkStyles, css`
    :host {
      background-color: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      display: block;
      font-size: var(--fs-body2);
      line-height: 1.5;
      padding: 0.625rem 0.75rem;
    }
    :host([focused]) {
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
      border: 2px solid var(--mark-inside);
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
    .dot:hover {
      /* The symbol's ring, darker, as on a sighting's dot: a data colour. */
      box-shadow: 0 0 0 2px var(--mark-ring-hover);
    }
    :host([short]) {
      cursor: pointer;
    }
    /* A short card (decision 139): the hydrophone's own timeline, but not the hydrophones that
       hear the same water, the key or the links. */
    :host([short]) .strip-name, :host([short]) .strip-name ~ .strip, :host([short]) .strip-name ~ .visually-hidden,
    :host([short]) .key, :host([short]) .links {
      display: none;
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
    /* Where it was heard, after the map's icon for a hydrophone, as Brian Lodis drew it (salish-9hjz.5). */
    .where img {
      margin-right: 0.375rem;
      vertical-align: -0.125rem;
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
    /* The timeline: names in a column, a row for each taxon, the detections as bars. */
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
      padding: 4px 0;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .strip .track {
      border-top: 1px solid var(--color-border);
      height: 24px;
      position: relative;
    }
    /* Which clock the axis' labels are on, named once, in the column the row names use. */
    .strip .zone {
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      line-height: 16px;
      padding: 2px 0;
    }
    .strip .axis {
      color: var(--color-text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-mono);
      font-weight: 400;
      height: 20px;
      position: relative;
    }
    .strip .axis span {
      position: absolute;
      transform: translateX(-50%);
    }
    /* A label near either end stays inside the card. */
    .strip .axis span.start {
      transform: none;
    }
    .strip .axis span.end {
      transform: translateX(-100%);
    }
    /* Behind the rows of a hydrophone: the lines of the axis, and where the stretch itself lies. */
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
    .strip .band .grid {
      border-left: 1px solid var(--color-border);
      width: 0;
    }
    .strip .band .stretch {
      background: color-mix(in srgb, var(--color-primary) 14%, transparent);
      border-left: 1px solid var(--color-primary);
      border-right: 1px solid var(--color-primary);
      min-width: 2px;
    }
    /* A detection, a bar 6px wide and 16px tall, so a burst of calls reads as a block: solid in the
       species' colour (--species-color) when someone has confirmed it, white inside and edged in the
       colour when nobody has, as a report's dot is (decision 080). */
    .tick {
      border: 1px solid var(--species-color);
      box-sizing: border-box;
      height: 16px;
      margin: -8px 0 0 calc(-6px / 2);
      position: absolute;
      top: 50%;
      width: 6px;
    }
    .tick.unconfirmed {
      background: var(--mark-inside);
    }
    /* In a track an unconfirmed detection is two layers: every bar's edge, then every bar's
       white interior, inset by the edge's width, over them all. So bars that overlap merge into
       one outlined block, whose inner edges the interiors erase, and a run of unconfirmed
       detections doesn't stack its edges into a block that looks solid. */
    .tick.edge {
      background: var(--species-color);
      border: 0;
    }
    .tick.interior {
      background: var(--mark-inside);
      border: 0;
      height: 14px;
      margin: -7px 0 0 calc(-4px / 2);
      width: 4px;
    }
    /* One link over all of a hydrophone's rows, which goes to the detection under the pointer:
       bars 6px wide that overlap can't each be a target. It reaches 10px above and below the
       rows, so a single row of 24px is a target of 44px (rule 12). */
    .strip .hear {
      grid-column: 2;
      position: relative;
    }
    .strip .hear[off] {
      cursor: default;
    }
    .strip .hear::before {
      content: '';
      inset: -10px 0;
      position: absolute;
    }
    /* No mark for a link that leaves the site (rule 8): this one is over a picture, not text. */
    .strip .hear[target]::after {
      content: none;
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
    .key .tick, .key .swatch {
      margin: 0;
      position: static;
    }
    .key .swatch {
      background: color-mix(in srgb, var(--color-primary) 14%, transparent);
      border: 1px solid var(--color-primary);
      height: 12px;
      width: 16px;
    }
    .visually-hidden {
      clip-path: inset(50%);
      height: 1px;
      overflow: hidden;
      position: absolute;
      white-space: nowrap;
      width: 1px;
    }
    /* The links to Orcasound, one under the other, each only as wide as its text. */
    .links {
      align-items: flex-start;
      display: flex;
      flex-direction: column;
      margin-top: 0.25rem;
    }
    /* A touch target of 44px (rule 12), the text centred in it. */
    .listen {
      align-items: center;
      display: inline-flex;
      min-height: 44px;
    }
  `];

  @property({attribute: false}) stretch!: Stretch;
  /** The day's file, for the hydrophones' ticks. */
  @property({attribute: false}) day!: StretchDay;
  @property({attribute: false}) names: Names = new Map();
  @property({type: Boolean, reflect: true}) focused = false;
  /**
   * Short until opened (decision 139): in the day's list a card shows its heading, where it was heard, the counts and
   * its own timeline, and the rest
   * waits until the card is opened. Pressing a short card anywhere but a link or a button opens
   * it, as its dot does; the list shows the card that is open whole.
   */
  @property({type: Boolean, reflect: true}) short = false;

  #openShort = (event: MouseEvent) => {
    if (!this.short || event.composedPath().some(el => el instanceof HTMLAnchorElement || el instanceof HTMLButtonElement)) return;
    this.#open(event);
  };

  /** Open this card, as a press on the hydrophone on the map does. */
  #open = (event: Event) => {
    event.preventDefault();
    this.dispatchEvent(new CustomEvent('focus-stretch', {bubbles: true, composed: true, detail: this.stretch}));
  };
  /** How wide the timeline's track is on screen, in pixels, measured; its axis puts its labels as far apart as that allows. */
  @state() trackPx = DEFAULT_TRACK_PX;
  #resize: ResizeObserver | undefined;

  connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener('click', this.#openShort);
    // Optional because jsdom has no ResizeObserver; every browser does.
    if (typeof ResizeObserver === 'undefined') return;
    this.#resize = new ResizeObserver(() => {
      const width = this.shadowRoot?.querySelector('.axis')?.getBoundingClientRect().width;
      if (width && Math.abs(width - this.trackPx) >= 1) this.trackPx = width;
    });
    this.#resize.observe(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resize?.disconnect();
  }

  protected updated(changed: PropertyValues<this>): void {
    if (changed.has('focused') && this.focused) revealCard(this, () => this.focused);
  }

  protected render() {
    const {stretch, day, names} = this;
    const hydrophone = day.hydrophones.find(h => h.id === stretch.hydrophone);
    if (!hydrophone) return nothing;
    const colour = animalColour(speciesGroup(names, stretch.species));
    const unconfirmed = stretch.confirmed === 0;
    const ecotypes = taxonParts(stretch, names).filter(part => part.ecotype);
    const counts = `${stretch.detections} detection${stretch.detections === 1 ? '' : 's'}`
      + (stretch.confirmed ? `, ${stretch.confirmed} confirmed` : ', none confirmed yet');
    const whale = stretch.whale_only.detections;
    // The detections of this stretch, and those of a whale counted on it, are the ticks that
    // name it: no time is compared to find them.
    const index = day.stretches.indexOf(stretch);
    const own = hydrophone.detections.filter(tick => tick[3] === index);
    const {startMs, endMs} = stripSpan(stretch, own.map(tick => tick[0]));
    // The recording runs from the first detection drawn to the last, a whale's counted here included.
    const heardMs = [Date.parse(stretch.started_at), Date.parse(stretch.ended_at), ...own.map(tick => tick[0] * 1000)];
    const recording = html`<a class="listen replay" href=${newBoutUrl(hydrophone.slug, Math.min(...heardMs), Math.max(...heardMs))} target="_blank" rel="noopener"
      aria-label=${`Replay or make a bout on Orcasound: ${speciesName(names, stretch.species)} at ${hydrophone.name}, ${stretchClock(stretch)}`}>Replay or make a bout on Orcasound</a>`;
    const live = html`<a class="listen live" href=${`https://live.orcasound.net/listen/${hydrophone.slug}`} target="_blank" rel="noopener"
      aria-label=${`Listen live on Orcasound: ${hydrophone.name}`}>Listen live on Orcasound</a>`;
    // What the hydrophone hears now may be the same animals only on the day itself.
    const isToday = observedDate(stretch.started_at).equals(observationToday());
    const others = hydrophone.overlaps.flatMap(id => day.hydrophones.filter(h => h.id === id));
    return html`
      <header>
        <a class="dot ${unconfirmed ? 'unconfirmed' : ''}" href="#" @click=${this.#open}
          aria-label="Open this card and its hydrophone on the map" title="Open on the map"
          style="background-color: ${unconfirmed ? 'var(--mark-inside)' : colour}; --species-color: ${colour}"></a>
        <span class="title"><b>${speciesName(names, stretch.species)}</b></span>
        <time>${stretchClock(stretch)}</time>
      </header>
      <p class="where"><img src=${HYDROPHONE_ICON[this.#theme.scheme]} alt="" width="16" height="16">Heard at ${hydrophone.name}</p>
      ${ecotypes.length ? html`<ul class="taxa">${ecotypes.map(part => html`
        <li class=${part.confirmed ? '' : 'claim'} title=${`${part.detections} detections, ${part.confirmed} confirmed`}>${
          part.confirmed ? part.label : `${part.label}?`}<span class="support">${part.detections}</span></li>`)}</ul>` : nothing}
      <p class="counts">${counts}${whale
        ? html`, and also ${whale} detection${whale === 1 ? '' : 's'} of a whale, species not known, within 30 minutes` : nothing}.</p>
      ${this.strip(hydrophone, own, startMs, endMs, stretch, true)}
      ${others.map(other => {
        // Another hydrophone's detections are tied to none of this stretch: what it heard in this span.
        const heard = other.detections.filter(([at]) => at * 1000 >= startMs && at * 1000 <= endMs);
        return html`<p class="strip-name">${other.name}, which hears the same water${heard.length ? '' : ': nothing heard then'}</p>${
          heard.length ? this.strip(other, heard, startMs, endMs, null, false) : nothing}`;
      })}
      ${this.key(colour)}
      <div class="links">
        ${isToday ? [live, recording] : [recording, live]}
      </div>
    `;
  }

  /** A row for each taxon among the ticks, and a bar on it for each detection. */
  private strip(hydrophone: StretchHydrophone, ticks: readonly DetectionTick[], startMs: number, endMs: number, highlight: Stretch | null, axis: boolean) {
    const at = (ms: number) => `${(ms - startMs) / (endMs - startMs) * 100}%`;
    const perTaxon = new Map<string, DetectionTick[]>();
    for (const tick of ticks) perTaxon.set(tick[1], [...(perTaxon.get(tick[1]) ?? []), tick]);
    const rows = [...perTaxon].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const labels = axisLabels(startMs, endMs, this.trackPx);
    // The timeline is a picture; what it shows is said in words beside it, for a screen reader.
    const counted = rows.map(([taxon, mine]) => {
      const confirmed = mine.filter(t => t[2]).length;
      return `${taxonLabel(this.names, this.day.species, taxon)}, ${mine.length} detection${mine.length === 1 ? '' : 's'}, ${confirmed ? `${confirmed} confirmed` : 'none confirmed'}`;
    }).join('; ');
    const summary = `${axis ? `Timeline at ${hydrophone.name}` : `${hydrophone.name} heard`}, ${observedClockRange(new Date(startMs).toISOString(), new Date(endMs).toISOString(), ' to ')}: ${counted}.`;
    return html`<p class="visually-hidden">${summary}</p><div class="strip" aria-hidden="true">
      ${axis ? html`<span class="zone">Times in ${axisZoneName(startMs, endMs)}</span><div class="axis">${labels.map(({ms, label, align}) => html`<span class=${align === 'middle' ? '' : align} style="left: ${at(ms)}">${label}</span>`)}</div>` : nothing}
      <div class="band" style="grid-row: ${axis ? 2 : 1} / span ${rows.length}">
        ${labels.map(({ms}) => html`<div class="grid" style="left: ${at(ms)}"></div>`)}
        ${highlight ? html`<div class="stretch" style="left: ${at(Date.parse(highlight.started_at))}; width: calc(${
          at(Date.parse(highlight.ended_at))} - ${at(Date.parse(highlight.started_at))})"></div>` : nothing}
      </div>
      ${rows.map(([taxon, mine], i) => {
        const colour = animalColour(speciesGroup(this.names, this.day.species[taxon] ?? taxon));
        const row = (axis ? 2 : 1) + i;
        const left = (time: number) => `left: ${at(time * 1000)}`;
        const unconfirmed = mine.filter(t => !t[2]);
        // Unconfirmed edges, then their interiors over them, then the confirmed over all.
        return html`
          <span class="label" style="grid-column: 1; grid-row: ${row}">${taxonLabel(this.names, this.day.species, taxon)}</span>
          <div class="track" style="grid-column: 2; grid-row: ${row}; --species-color: ${colour}">${[
            ...unconfirmed.map(([time]) => html`<span class="tick edge unconfirmed" style=${left(time)}></span>`),
            ...unconfirmed.map(([time]) => html`<span class="tick interior unconfirmed" style=${left(time)}></span>`),
            ...mine.filter(t => t[2]).map(([time]) => html`<span class="tick confirmed" style="${left(time)}; background-color: ${colour}"></span>`),
          ]}</div>`;
      })}
      ${this.short ? nothing : this.hear(hydrophone, ticks, rows.map(([taxon]) => taxon), startMs, endMs, axis ? 2 : 1)}
    </div>`;
  }

  /**
   * The link over a timeline's rows: a press on a detection's bar, or near it, opens Orcasound's
   * recording just before that detection, and one with no bar near does nothing. It is aimed as
   * the pointer moves and goes down, so a middle click and a long press get the same address, and
   * again on the press itself. It always has an address, the first detection's until it is aimed,
   * because Safari on a phone settles what a tap can press as the finger lands, when a link
   * without one doesn't count. A short card has none: a press there opens the card. It is out of the keyboard's and a
   * screen reader's way, as the rest of the picture is; the recording the card links to lists
   * every detection, each with a button that plays it.
   */
  private hear(hydrophone: StretchHydrophone, ticks: readonly DetectionTick[], taxa: string[], startMs: number, endMs: number, row: number) {
    const first = ticks[0];
    if (!first) return nothing;
    const aim = (event: MouseEvent) => {
      const link = event.currentTarget as HTMLAnchorElement;
      const {left, top, width, height} = link.getBoundingClientRect();
      const tick = tickAt(ticks, taxa, event.clientX - left, event.clientY - top, {startMs, endMs, width, rowPx: height / taxa.length});
      link.toggleAttribute('off', !tick);
      if (!tick) {
        link.removeAttribute('title');
        return false;
      }
      link.href = newBoutUrl(hydrophone.slug, tick[0] * 1000);
      link.title = `Hear ${taxonLabel(this.names, this.day.species, tick[1])} at ${observedClock(new Date(tick[0] * 1000).toISOString())} on Orcasound`;
      return true;
    };
    const press = (event: MouseEvent) => {
      if (!aim(event)) event.preventDefault();
    };
    return html`<a class="hear" style="grid-row: ${row} / span ${taxa.length}" href=${newBoutUrl(hydrophone.slug, first[0] * 1000)}
      target="_blank" rel="noopener" tabindex="-1" draggable="false"
      @pointermove=${aim} @pointerdown=${aim} @click=${press} @auxclick=${press}></a>`;
  }

  /** What the timeline's marks mean, drawn as the timeline draws them. */
  private key(colour: string) {
    return html`<p class="key" style="--species-color: ${colour}">
      <span><span class="tick confirmed" style="background-color: ${colour}"></span>confirmed detection</span>
      <span><span class="tick unconfirmed"></span>unconfirmed detection</span>
      <span><span class="swatch"></span>this stretch</span>
    </p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'stretch-card': StretchCard;
  }
}
