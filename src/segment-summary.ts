import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { classMap } from 'lit/directives/class-map.js';
import { linkStyles } from './icons.ts';
import { catalogCodes, catalogLookups, loadCatalogCodes, pooledAnimals, populationCodes, populationPage } from './individual-links.ts';
import { isUnconfirmed } from './occurrence.ts';
import { channelOf } from './encounter.ts';
import { oncePerPicture } from './pictures.ts';
import { segmentMovement, type Links, type SegmentMovement } from './segments.ts';
import { animalColour, displayNameFor, GROUPS, taxonGroup } from './symbology.ts';
import type { Occurrence } from './types.ts';
import { sightingText } from './obs-summary.ts';
import { openAnimalLinkInSidebar } from './subject.ts';
import './obs-summary.ts';
import { placeSpan } from './place.ts';
import { observedClock, observedClockRange } from './constants.ts';
import { bare, inSentence, isPossible } from './behaviour.ts';

/**
 * The dot a card or a line of the day in brief puts before an animal's name, drawn as the map
 * draws the report (decision 029): the taxon's colour with a white edge and a faint ring, and,
 * unconfirmed (decision 080), white inside and edged in the colour. Set its `background-color`
 * and `--taxon-color` in place. It sits on the first line of a row whose line height is 1.5.
 */
export const taxonDotStyles = css`
    .dot {
      align-self: flex-start;
      border: 2px solid var(--mark-inside);
      border-radius: 50%;
      /* The head's dot, as the track's head is drawn: a data colour, the taxon's. */
      box-shadow: 0 0 0 1px var(--mark-ring);
      display: inline-block;
      flex: none;
      height: 0.75rem;
      margin-top: calc((1.5em - 1rem) / 2);
      width: 0.75rem;
    }
    .dot.unconfirmed {
      border-color: var(--taxon-color);
    }
`;

/** A segment becomes one card from this many reports up; fewer stay cards of their own (Peter, 2026-10-28). */
export const SEGMENT_CARD_MIN = 3;

/**
 * One card for a travel segment in the day's list (salish-fwyt.5): the reports the map
 * joins into one track (src/segments.ts, decision 063), summarized. It names the animals
 * the reports name, each with how many name it; says how far they moved; quotes the
 * latest report; and shows the segment's photos and sources. "Show all" opens the
 * reports' own cards, newest first, and a dot on the map that belongs to the segment
 * opens it at that report's card.
 *
 * Its behaviour line says what the reports' words say the animals were doing, in the
 * order they said it (decision 116). Whether they travelled or stayed, judged from their
 * movement (salish-jdl2), and marks of reliability (salish-0420) wait.
 */
@customElement('segment-summary')
export class SegmentSummary extends LitElement {
  static styles = [linkStyles, taxonDotStyles, css`
    :host([short]) {
      cursor: pointer;
    }
    /* A short card (decision 139): no movement, behaviour or photos, and the latest report's
       first line, cut short. */
    :host([short]) p.movement, :host([short]) p.behaviour, :host([short]) ul.photos {
      display: none;
    }
    /* One line, whatever the text holds, cut with an ellipsis (as a sighting's short card). */
    :host([short]) p.latest {
      -webkit-box-orient: vertical;
      display: -webkit-box;
      -webkit-line-clamp: 1;
      line-clamp: 1;
      overflow: hidden;
    }
    :host([short]) p.latest .text > * {
      display: inline;
    }
    :host {
      background-color: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      display: block;
      font-size: var(--fs-body2);
      line-height: 1.5;
      padding: 0.625rem 0.75rem;
    }
    header {
      align-items: baseline;
      display: flex;
      gap: 0.375rem;
    }
    .dot:hover {
      /* The symbol's ring, darker: a data colour. */
      box-shadow: 0 0 0 2px var(--mark-ring-hover);
    }
    .title {
      flex-grow: 1;
    }
    .title > :not(b) {
      white-space: nowrap;
    }
    /* The species name links to its population's page when the taxon is one
       (salish-l796): a heading's link, so no underline until pointed at (rule 8). */
    .title a {
      text-decoration: none;
    }
    .title a:hover {
      text-decoration: underline;
    }
    .count {
      color: var(--color-text-muted);
    }
    time {
      color: var(--color-text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-mono);
      white-space: nowrap;
    }
    ul.animals {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      list-style: none;
      margin: 0.375rem 0 0;
      padding: 0;
    }
    ul.animals li {
      background: var(--color-fill);
      border: 1px solid transparent;
      border-radius: 999px;
      line-height: 22px;
      padding: 0 8px;
      white-space: nowrap;
    }
    ul.animals li.possibly {
      background: transparent;
      border: 1px dashed var(--color-border-strong);
    }
    ul.animals a {
      color: inherit;
      font-weight: inherit;
      text-decoration: none;
    }
    /* A name with no page reads quieter than one that leads somewhere, as on a
       sighting's card (obs-summary.ts). */
    ul.animals li:not(:has(a)) {
      color: var(--color-text-muted);
    }
    /* An animal some reports say wasn't there, struck through as on a sighting's card
       (obs-summary.ts, decision 109); its count, how many say so, is not struck. */
    ul.animals li.absent {
      background: transparent;
      border: 1px solid var(--color-border-strong);
      color: var(--color-text-muted);
    }
    ul.animals li.absent > a, ul.animals li.absent > .name {
      text-decoration: line-through;
    }
    .visually-hidden {
      clip-path: inset(50%);
      height: 1px;
      overflow: hidden;
      position: absolute;
      white-space: nowrap;
      width: 1px;
    }
    .support {
      color: var(--color-text-muted);
      font-size: var(--fs-caption);
      font-weight: 400;
      margin-left: 0.25rem;
    }
    p {
      margin: 0.5rem 0 0;
    }
    .movement {
      color: var(--color-text-secondary);
    }
    /* What they were doing, in the order the reports said it (decision 116); its times are
       values (rule 6), muted so the words lead. */
    p.behaviour {
      margin-top: 0.25rem;
    }
    p.behaviour time {
      color: var(--color-text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-mono);
      white-space: nowrap;
    }
    /* Where it began and ended, under the name, as a report's card says where it was (salish-fwyt.2). */
    p.place {
      color: var(--color-text-secondary);
      margin-top: 0.25rem;
    }
    .latest .label {
      color: var(--color-text-muted);
    }
    /* The report's own text, rendered as its card renders it, on the same line as the label. */
    .latest .text, .latest .text > :first-child {
      display: inline;
    }
    .latest .text > * {
      margin: 0;
    }
    ul.photos {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      list-style: none;
      margin: 0.5rem 0 0;
      padding: 0;
    }
    ul.photos img {
      border-radius: 4px;
      display: block;
      height: 56px;
    }
    cite {
      color: var(--color-text-secondary);
      display: block;
      font-size: var(--fs-caption);
      font-style: normal;
      font-weight: 400;
      margin-top: 0.5rem;
    }
    button.toggle {
      background: none;
      border: 0;
      color: var(--color-primary);
      cursor: pointer;
      font-family: inherit;
      font-size: var(--fs-body2);
      margin: 0.25rem -0.5rem 0;
      min-height: 44px;
      padding: 0 0.5rem;
    }
    button.toggle:hover {
      color: var(--color-primary-hover);
    }
    button.toggle:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: -4px;
    }
    .reports {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-top: 0.25rem;
    }
  `];

  /** The segment's reports, oldest first, as src/segments.ts joins them. */
  @property({attribute: false}) sightings: Occurrence[] = [];
  /** The day's links (decision 134), so the card describes the movement along the line the map draws; absent, the reports in time order. */
  @property({attribute: false}) links: Links | undefined = undefined;

  /**
   * Short until opened (decision 139): in the day's list a card shows its heading, where, the animals, the first line of
   * the latest report's text, its sources and the button that lists its reports, and the rest
   * waits until the card is opened. Pressing a short card anywhere but a link or a button opens
   * it, as its dot does; the list shows the card that is open whole.
   */
  @property({type: Boolean, reflect: true}) short = false;

  #openShort = (event: MouseEvent) => {
    // A report in the list the button shows is a card of its own, whole, and a press on it is not the track's.
    if (!this.short || event.composedPath().some(el => el instanceof HTMLAnchorElement || el instanceof HTMLButtonElement
        || (el instanceof HTMLElement && el.localName === 'obs-summary'))) return;
    this.focusLatest(event);
  };

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('click', this.#openShort);
  }

  /** The sighting focused on the map, if any: one of these opens the card at it. */
  @property({attribute: false}) focusedId: string | null = null;

  @state() private open = false;
  @state() private catalogLoaded = catalogCodes() !== null;

  constructor() {
    super();
    // A chip or an animal in the latest report's text opens in the sidebar, as on a sighting's card.
    this.addEventListener('click', openAnimalLinkInSidebar);
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.catalogLoaded)
      loadCatalogCodes().then(() => { this.catalogLoaded = true; }, () => { /* codes stay plain text */ });
    // A dot on the map that belongs to this segment opens it, so its own card can show.
    if ((changed.has('focusedId') || changed.has('sightings')) && this.focusedId
        && this.sightings.some(s => s.id === this.focusedId))
      this.open = true;
  }

  protected render() {
    const reports = this.sightings;
    const head = reports[reports.length - 1];
    if (!head) return nothing;
    const first = reports[0]!;
    const group = taxonGroup(head.taxon.scientific_name);
    const unconfirmed = isUnconfirmed(head);
    const count = Math.max(0, ...reports.map(r => r.count ?? 0));
    const name = displayNameFor(head.taxon);
    const namePage = populationPage(head.taxon.entity_id, populationCodes() ?? new Map());
    const lookups = catalogLookups();
    const animals = pooledAnimals(reports.map(r => r.identifiers ?? []), ...lookups);
    // The animals some reports say weren't there, with how many say so (decision 109).
    const missing = pooledAnimals(reports.map(r => r.absent ?? []), ...lookups);
    // The newest report's own words; an older report's would not be "latest" (decision 097).
    const latest = head.body?.trim() ? head : null;
    const photos = oncePerPicture(reports.flatMap(r => (r.photos ?? []).map(photo => ({photo, sighting: r}))), ({photo}) => photo.src);
    const where = placeSpan(reports);
    const spells = behaviourSpells(reports);
    return html`
      <header>
        <a class="dot ${unconfirmed ? 'unconfirmed' : ''}" href="#" @click=${this.focusLatest}
           aria-label="Focus this ${GROUPS[group].label.toLowerCase()} on the map" title="Focus on map"
           style="background-color: ${unconfirmed ? 'var(--mark-inside)' : animalColour(group)}; --taxon-color: ${animalColour(group)}"></a>
        <span class="title"><b>${namePage ? html`<a href=${namePage}>${name}</a>` : name}</b>${count ? html` <span class="count">×${count}</span>` : nothing}</span>
        <time>${clockRange(first, head)}</time>
      </header>
      ${where ? html`<p class="place">${where}</p>` : nothing}
      ${animals.length || missing.length ? html`<ul class="animals">${animals.map(({label, href, possibly, support}) => {
        const text = possibly ? `${label} (possibly)` : label;
        return html`<li class=${possibly ? 'possibly' : ''}>${href ? html`<a href=${href}>${text}</a>` : text}<span class="support"
          title=${`${support} of the ${reports.length} reports name ${label}`}>${support} of ${reports.length}</span></li>`;
      })}${missing.map(({label, href, support}) => {
        const text = html`${label}<span class="visually-hidden"> (not with them)</span>`;
        return html`<li class="absent">${href ? html`<a href=${href}>${text}</a>` : html`<span class="name">${text}</span>`}<span class="support"
          title=${`${support} of the ${reports.length} reports say ${label} wasn't with them`}>${support} of ${reports.length}</span></li>`;
      })}</ul>` : nothing}
      <p class="movement">${movementLine(segmentMovement(reports, this.links))}</p>
      ${spells.length ? html`<p class="behaviour">${spells.map(({tags, from, to}, i) => html`${
        i ? ', then ' : ''}${i ? listed(tags.map(inSentence)) : capitalised(listed(tags.map(inSentence)))} <time>${clockRange(from, to)}</time>`)}.</p>` : nothing}
      ${latest ? html`<p class="latest"><span class="label">Latest, ${clock(latest)}${latest.group_part ? `, the ${latest.group_part}` : ''}:</span>
        <span class="text">${sightingText(latest.body, latest.provider_slug)}</span></p>` : nothing}
      ${photos.length ? html`<ul class="photos">${repeat(photos.slice(0, 4), ({photo}) => photo.src, ({photo, sighting}) => html`
        <li><a target="_blank" href=${sighting.url || photo.src}><img alt=${photo.attribution || 'photo of subject'} height="56" loading="lazy" src=${photo.thumb || photo.src}></a></li>`)}
        </ul>` : nothing}
      <cite>${sourcesLine(reports)}</cite>
      <button class="toggle" type="button" aria-expanded=${this.open ? 'true' : 'false'} @click=${this.toggle}>
        ${this.open ? 'Hide the reports' : `Show all ${reports.length} reports`}</button>
      ${this.open ? html`<div class="reports">${repeat([...reports].reverse(), r => r.id, r => {
        const focused = r.id === this.focusedId;
        return html`<obs-summary class=${classMap({focused})} id=${`summary-${r.id}`} ?focused=${focused} pressable .sighting=${r}></obs-summary>`;
      })}</div>` : nothing}
    `;
  }

  private toggle = () => {
    this.open = !this.open;
  };

  /**
   * Selects the track's latest report: the one its "Latest" line quotes and the first in its list
   * of reports (decision 139, amended 2026-12-17). That is not always the head of the line the map
   * draws: a hydrophone's report that the line leaves out can be later than the head.
   */
  private focusLatest = (event: Event) => {
    event.preventDefault();
    const latest = this.sightings[this.sightings.length - 1];
    this.dispatchEvent(new CustomEvent('focus-occurrence', {bubbles: true, composed: true, detail: latest && {...latest, mark: 'head'}}));
  };
}

/**
 * Tags about what the animals did at the surface, not where they were going. The behaviour
 * line is about movement, and leaves them out; a report's own card still quotes its words.
 */
const AT_THE_SURFACE = new Set(['surface active', 'breaching', 'tail slapping', 'pec slapping', 'spyhopping', 'playing']);

/** A stretch of reports in a row that share a behaviour, with every tag they said. */
export type BehaviourSpell = {tags: string[], from: Occurrence, to: Occurrence};

/**
 * What a segment's reports say the animals were doing, oldest first (decision 116): each
 * report with a tag joins the spell when it shares a tag with the report before it, and
 * starts a new spell when it doesn't, so a change shows even when an older report in the
 * spell said the same ("spread out, then grouped up"). A report that says nothing about
 * behaviour doesn't break a spell. A tag a report hedged ends in '?' and is said "possibly";
 * a tag one report says plainly outranks the same tag hedged in another.
 * "Spread out 08:43, then milling and foraging 09:22, then spread out 09:52–11:20".
 */
export function behaviourSpells(reports: readonly Occurrence[]): BehaviourSpell[] {
  const spells: BehaviourSpell[] = [];
  let before: string[] = [];
  for (const r of [...reports].sort((a, b) => a.observed_at.localeCompare(b.observed_at))) {
    const tags = (r.behaviour ?? []).filter(t => !AT_THE_SURFACE.has(bare(t)));
    if (!tags.length) continue;
    const spell = spells.at(-1);
    if (spell && tags.some(t => before.includes(bare(t)))) {
      for (const t of tags) {
        const at = spell.tags.findIndex(have => bare(have) === bare(t));
        if (at < 0) spell.tags.push(t);
        // a tag one report says plainly outranks the same tag hedged in another (decision 054)
        else if (isPossible(spell.tags[at]!) && !isPossible(t)) spell.tags[at] = t;
      }
      spell.to = r;
    } else spells.push({tags: [...tags], from: r, to: r});
    before = tags.map(bare);
  }
  return spells;
}

/** "milling, foraging and changing direction" */
const listed = (words: readonly string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A report's time on Washington's clock, which the day's list keeps, named as a card shows it: "14:05 PST". */
const clock = ({observed_at}: Occurrence): string => observedClock(observed_at);
/** Two reports' times, naming the clock once, after the later: "14:05–14:40 PST". */
const clockRange = (from: Occurrence, to: Occurrence): string => observedClockRange(from.observed_at, to.observed_at);

const km = (n: number) => n < 10 ? `${n.toFixed(1)} km` : `${Math.round(n)} km`;

function duration(hours: number): string {
  const minutes = Math.round(hours * 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * "17 km along their path over 2 h 43 min, about 6 km/h, ending 3.5 km from the first
 * report; heading north at the last." The numbers only: what they say about behaviour
 * is salish-jdl2's. Measured along the route to the group's latest report (`routeTo`,
 * decision 134), which at a meet goes back along the track that began earlier; where even
 * that route begins after the card's first report, it is "from the first report on this
 * branch", since the card's first report is not on it.
 */
export function movementLine({pathKm, netKm, hours, lastDirection, fromFirst}: SegmentMovement): string {
  const speed = hours >= 0.25 ? `, about ${Math.round(pathKm / hours)} km/h` : '';
  const heading = lastDirection ? `; heading ${lastDirection} at the last` : '';
  const first = fromFirst ? 'the first report' : 'the first report on this branch';
  return `${km(pathKm)} along their path over ${duration(hours)}${speed}, ending ${km(netKm)} from ${first}${heading}.`;
}

/** "21 reports · via Orca Network ×19 · Orcasound · SalishSea.io", busiest channel first. */
export function sourcesLine(reports: readonly Occurrence[]): string {
  const channels = new Map<string, number>();
  for (const r of reports) channels.set(channelOf(r), (channels.get(channelOf(r)) ?? 0) + 1);
  const via = [...channels].sort((a, b) => b[1] - a[1]).map(([c, n]) => n > 1 ? `${c} ×${n}` : c).join(' · ');
  return `${reports.length} reports · via ${via}`;
}

declare global {
  interface HTMLElementTagNameMap {
    'segment-summary': SegmentSummary;
  }
}
