import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { groupChain, individualPath, matrilinePath, type CatalogGroup, type OccurrenceLink } from './catalog.ts';
import type { Encounter } from './encounter.ts';
import { matrilineTitle } from './matriline-profile.ts';
import { individualStyles, individualTitle, renderIndividualProfile, renderIndividualSightings, type IndividualProfileData } from './individual-profile.ts';
import { renderMatrilineProfile, renderMatrilineSightings, type MatrilineProfileData } from './matriline-profile.ts';
import { latestLink, profileStyles } from './profile-shared.ts';
import { fetchManifest, findOccurrence, READ_PATH_BASE } from './read-path.ts';
import { Temporal } from 'temporal-polyfill/implementation';
import type { Occurrence } from './types.ts';
import type { SubjectSighting } from './obs-map.ts';
import { kindOf } from './profile-map.ts';
import './obs-summary.ts';
import { scopeStart, type Scope } from './subject-timeline.ts';
import {
  decodeSubjectData, interceptableAnchor, occurrenceFromHref, sameSubject, subjectDataPath, subjectEncountersPath, subjectFromHref, subjectLinksPath,
  type OccurrenceTarget, type Subject,
} from './subject.ts';
import { OBSERVATION_TIME_ZONE, observedDate } from './constants.ts';

export type { OccurrenceTarget } from './subject.ts';

/**
 * A subject's page data, sighting links and encounters, once they have arrived. Without its
 * encounters (a build before decision 098's wrote none), it shows the page's presence table.
 */
type Loaded = {subject: Subject, links: OccurrenceLink[], encounters: Encounter[] | null, currentYear?: number} & (
  | {kind: 'individuals', data: IndividualProfileData}
  | {kind: 'matrilines', data: MatrilineProfileData});

/**
 * The map page's sidebar showing one subject, an animal or a matriline, in place of the
 * day's list (salish-7ds1.1, epic salish-fwyt). It reads the data the read-path build
 * renders the subject's own page from, and draws it with the page's own templates, so the
 * two can't drift apart; the page's small map is left out, since the big one is beside it.
 *
 * Its Sightings section starts with "Last reported", then the subject's timeline: its latest
 * encounter's card and a card per month (decision 098, src/subject-timeline.ts), in place
 * of the page's table of reports by month. A link to another animal or matriline opens
 * it here; "Last reported", or the card's dot, moves the map to that day and selects the
 * sighting, which closes the subject. Any other link, and any
 * link opened in a new tab or window, behaves as a link does.
 *
 * While it is open the map shows its sightings in place of the day's, the past 12 months'
 * or all of them, by a switch in the calendar's place (decision 096), which filters the
 * timeline as well (decision 098).
 *
 * Events, all bubbling out of the shadow root: `close-subject` from its Back button,
 * `open-subject` with a {@link Subject}, `go-to-occurrence` with an {@link OccurrenceTarget},
 * and `subject-sightings` with the {@link SubjectSighting}s the map should draw.
 */
@customElement('subject-view')
export class SubjectView extends LitElement {
  static styles = [profileStyles, individualStyles, css`
    :host {
      /* The legend here is the main map's, not a picture's of the light map. */
      --report-own: var(--map-report-own);
      --report-sub-lineage: var(--map-report-sub-lineage);
      --report-members: var(--map-report-members);
      box-sizing: border-box;
      display: block;
      /* Its content slides in sideways when it opens (src/sidebar-motion.ts): hidden, so that
         doesn't show a horizontal scrollbar for the moment it is out of place. */
      overflow-x: hidden;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 0 0.75rem 5.5rem;
    }
    nav.back {
      align-items: center;
      background: var(--color-surface);
      border-bottom: 1px solid var(--color-border);
      display: flex;
      gap: 0.5rem;
      justify-content: space-between;
      margin: 0 -0.75rem 0.75rem;
      padding: 0.375rem 0.5rem;
      position: sticky;
      top: 0;
      z-index: 1;
    }
    /* Which of the subject's sightings the map draws, in the calendar's place (decision 096):
       two halves of one pill, the chosen one filled, as a selected region button is. */
    .scope {
      border: 1px solid var(--color-border-strong);
      border-radius: 999px;
      display: inline-flex;
      flex: none;
      overflow: hidden;
    }
    .scope button {
      background: transparent;
      border: 0;
      color: var(--color-text);
      cursor: pointer;
      font-family: inherit;
      font-size: var(--fs-body2);
      min-height: 44px;
      padding: 0 0.75rem;
    }
    .scope button + button {
      border-left: 1px solid var(--color-border-strong);
    }
    .scope button:hover:not([aria-pressed="true"]) {
      background: var(--color-surface-subtle);
    }
    .scope button[aria-pressed="true"] {
      background: var(--color-primary-fill);
      color: var(--color-on-primary);
    }
    .scope button:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: -2px;
    }
    nav.back > button {
      background: transparent;
      border: 0;
      border-radius: 4px;
      color: var(--color-primary);
      cursor: pointer;
      font: inherit;
      font-weight: 400;
      min-height: 44px;
      padding: 0.25rem 0.5rem;
    }
    nav.back > button:hover {
      background: var(--color-surface-subtle);
    }
    nav.back > button:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 1px;
    }
    /* The page's masthead, sized for a sidebar 25rem wide. */
    header.masthead {
      margin-bottom: 0.75rem;
    }
    h1 {
      font-size: var(--fs-h5);
    }
    .vitals {
      font-size: var(--fs-body1);
    }
    section {
      margin-top: 1.25rem;
    }
    .status {
      color: var(--color-text-muted);
      padding: 1rem 0;
    }
    .latest-card {
      margin: 0.5rem 0 1rem;
    }
    a.full-page {
      border: 1px solid var(--color-primary);
      border-radius: 4px;
      display: inline-block;
      font-weight: 400;
      margin-top: 1.5rem;
      padding: 0.375rem 0.75rem;
      text-decoration: none;
    }
    a.full-page:hover {
      background: var(--color-primary-tint);
    }
  `];

  /** The subject to show; null shows nothing. */
  @property({attribute: false})
  subject: Subject | null = null;

  /** What the Back button returns to, such as the day: "Sat, Oct 24". */
  @property({attribute: 'back-label'})
  backLabel = 'Back';

  @state() private loaded: Loaded | null = null;
  @state() private failed = false;
  /** The newest sighting, for its card; undefined while it loads, null if it can't be found. */
  @state() private latest: Occurrence | null | undefined = undefined;

  constructor() {
    super();
    this.addEventListener('click', this.onClick);
    this.addEventListener('focus-occurrence', this.onCardFocus);
    this.addEventListener('sighting-deleted', this.onCardDeleted);
  }

  /** What the subject is called, as its page's title has it; null until it has loaded. */
  get subjectTitle(): string | null {
    const loaded = this.loaded;
    if (!loaded || !sameSubject(loaded.subject, this.subject)) return null;
    return loaded.kind === 'individuals' ? individualTitle(loaded.data) : matrilineTitle(loaded.data);
  }

  // Deleted from its own card here: the card goes. The page's handler drops it from the
  // day's list too, as the event carries on up.
  private onCardDeleted = (event: Event) => {
    if ((event as CustomEvent<string>).detail === this.latest?.id) this.latest = null;
  };

  // The card's dot asks to focus its sighting. Here that means going to its day on the
  // map, as "Last reported" does, not focusing it under a sidebar that stays open.
  private onCardFocus = (event: Event) => {
    const occurrence = (event as CustomEvent<Occurrence | null>).detail;
    if (!occurrence) return;
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent<OccurrenceTarget>('go-to-occurrence', {bubbles: true, composed: true,
      detail: {date: observedDate(occurrence.observed_at).toString(), occurrenceId: occurrence.id}}));
  };

  /** Which of the subject's sightings the map draws (decision 096): the past 12 months' by default. */
  @state() private scope: Scope = 'year';

  /** The subject last shown, so that hiding the view and showing it again keeps what it had loaded. */
  #shown: Subject | null = null;
  /**
   * The subject whose data is being loaded or was last loaded. A load's result is kept if
   * it is still this one, even while the view is hidden: hidden before its data arrived,
   * the same subject shown again must not wait on a load that was thrown away.
   */
  #requested: Subject | null = null;

  protected willUpdate(changed: PropertyValues<this>): void {
    // Hidden (no subject), the view keeps what it loaded: Back to the same subject, after
    // "Last reported" for one, shows it at once, where it was scrolled to. It is not
    // refetched, so an edit made meanwhile, or a new build, shows only once another
    // subject has been opened or the page reloaded.
    if (changed.has('subject') && this.subject && !sameSubject(this.subject, this.#requested)) {
      this.#requested = this.subject;
      this.scope = 'year';
      this.loaded = null;
      this.failed = false;
      this.latest = undefined;
      void this.load(this.subject);
    }
  }

  /** Put keyboard focus on the Back button, as the view opens. */
  focusBack(): void {
    this.renderRoot.querySelector<HTMLButtonElement>('nav.back > button')?.focus();
  }

  protected updated(changed: PropertyValues<this>): void {
    // The map's sightings: whenever the subject shown, what it has loaded or the switch changes.
    const loaded = this.loaded;
    // `loaded` and `scope` are private, so not keys of PropertyValues<this>.
    const changedHere = changed as PropertyValues;
    if ((changed.has('subject') || changedHere.has('loaded') || changedHere.has('scope'))
        && this.subject && loaded && sameSubject(loaded.subject, this.subject))
      this.dispatchEvent(new CustomEvent<SubjectSighting[]>('subject-sightings', {
        bubbles: true, composed: true, detail: mapSightings(loaded.links, this.scope, Date.now(), {matriline: loaded.kind === 'matrilines'}),
      }));
    // A different subject starts at its top, not where the last one was scrolled to.
    if (changed.has('subject') && this.subject && !sameSubject(this.subject, this.#shown)) {
      this.scrollTop = 0;
      this.#shown = this.subject;
    }
  }

  private async load(subject: Subject): Promise<void> {
    try {
      const [dataResponse, linksResponse, encountersResponse, manifest] = await Promise.all([
        fetch(`${READ_PATH_BASE}${subjectDataPath(subject)}`),
        fetch(`${READ_PATH_BASE}${subjectLinksPath(subject)}`),
        fetch(`${READ_PATH_BASE}${subjectEncountersPath(subject)}`).catch(() => null),
        // The presence table ends on the build's year, as the page's does, not the browser's.
        fetchManifest().catch(() => null),
      ]);
      if (!dataResponse.ok) throw new Error(`${subjectDataPath(subject)}: ${dataResponse.status}`);
      const data = decodeSubjectData<IndividualProfileData & MatrilineProfileData>(await dataResponse.text());
      // A subject without its links still shows, as one with no sightings yet.
      const links: OccurrenceLink[] = linksResponse.ok ? await linksResponse.json() : [];
      const encounters: Encounter[] | null = encountersResponse?.ok ? await encountersResponse.json().catch(() => null) : null;
      // Only if this is still the subject asked for: a quick second click can overtake the first.
      if (!sameSubject(subject, this.#requested)) return;
      const currentYear = manifest ? Number(manifest.covered_through.slice(0, 4)) : undefined;
      this.loaded = {kind: subject.kind, subject, data, links, encounters, currentYear} as Loaded;
      // The timeline's first card is the latest encounter's; without one, the latest report's.
      if (!encounters) void this.loadLatest(subject, links);
    } catch {
      if (sameSubject(subject, this.#requested)) this.failed = true;
    }
  }

  private async loadLatest(subject: Subject, links: OccurrenceLink[]): Promise<void> {
    const last = latestLink(links);
    let latest: Occurrence | null = null;
    try {
      const found = last ? await findOccurrence<Omit<Occurrence, 'observed_at_ms'>>(last.latest.occurrence_id) : null;
      latest = found ? {...found, observed_at_ms: Date.parse(found.observed_at)} as Occurrence : null;
    } catch {
      // Without its card the section still says when it was last reported, with the link.
    }
    if (sameSubject(subject, this.#requested)) this.latest = latest;
  }

  private pagePath(): string | null {
    const loaded = this.loaded;
    if (!loaded) return null;
    return loaded.kind === 'individuals' ? individualPath(loaded.data.profile) : matrilinePath(loaded.data.group);
  }

  protected render() {
    if (!this.subject) return nothing;
    return html`
      <nav class="back">
        <button type="button" aria-label=${`Back to ${this.backLabel}`} @click=${this.onBack}>‹ ${this.backLabel}</button>
        <div class="scope" role="group" aria-label="Sightings on the map">
          <button type="button" aria-pressed=${this.scope === 'year'} @click=${() => { this.scope = 'year'; }}>Past 12 months</button>
          <button type="button" aria-pressed=${this.scope === 'all'} @click=${() => { this.scope = 'all'; }}>All time</button>
        </div>
      </nav>
      ${this.renderBody()}
    `;
  }

  private renderBody() {
    const loaded = this.loaded;
    if (this.failed)
      return html`<p class="status">Couldn't load this ${this.subject!.kind === 'individuals' ? 'animal' : 'matriline'}. <a class="full-page-link" href=${`/${this.subject!.kind}/${this.subject!.id}`}>Open its page</a> instead.</p>`;
    if (!loaded) return html`<p class="status">Loading…</p>`;
    const options = loaded.encounters
      ? {map: false, table: false, latestCard: this.renderTimeline(loaded, loaded.encounters), currentYear: loaded.currentYear}
      : {map: false, currentYear: loaded.currentYear, latestCard: this.latest === undefined
        ? html`<p class="status">Loading the sighting…</p>`
        : this.latest ? html`<obs-summary .sighting=${this.latest}></obs-summary>` : nothing};
    const body = loaded.kind === 'individuals'
      ? renderIndividualProfile(loaded.data, renderIndividualSightings(loaded.data.profile.primary_designation, loaded.links, options))
      : renderMatrilineProfile(loaded.data, renderMatrilineSightings(loaded.data.group.designation, loaded.links, options));
    return html`
      ${body}
      <a class="full-page" href=${this.pagePath()!}>Open the full page →</a>
    `;
  }

  private renderTimeline(loaded: Loaded, encounters: Encounter[]) {
    // The chips of the subject and of the groups it is in aren't "who else".
    const chain = (groupId: number | null, groups: Map<number, CatalogGroup>) => groupId === null ? []
      : groupChain(groupId, groups).filter(g => g.kind === 'matriline').map(matrilinePath);
    const [designation, ownPaths] = loaded.kind === 'individuals'
      ? [loaded.data.profile.primary_designation,
        [individualPath(loaded.data.profile), ...chain(loaded.data.matriline?.id ?? null, loaded.data.groups)]]
      : [`${loaded.data.group.designation}s`, [matrilinePath(loaded.data.group), ...chain(loaded.data.group.id, loaded.data.groups),
        // nor, since a matriline's timeline holds its sub-lineages' and members' reports, theirs (salish-fwyt.7)
        ...[...loaded.data.groups.values()].filter(g => g.kind === 'matriline' && g.id !== loaded.data.group.id
          && groupChain(g.id, loaded.data.groups).some(a => a.id === loaded.data.group.id)).map(matrilinePath),
        ...loaded.data.members.map(m => individualPath(m.individual))]];
    return html`<subject-timeline .encounters=${encounters} .scope=${this.scope} designation=${designation}
      ?matriline=${loaded.kind === 'matrilines'} .ownPaths=${ownPaths}></subject-timeline>`;
  }

  private onBack = () => {
    this.dispatchEvent(new Event('close-subject', {bubbles: true, composed: true}));
  };

  // Links inside the templates are plain anchors; the ones the sidebar can follow
  // itself are taken over here. A click with a modifier key, or with any button but the
  // first, still opens the page, in whatever tab or window the visitor asked for.
  private onClick = (event: MouseEvent) => {
    const anchor = interceptableAnchor(event);
    // The links to the subject's own page are meant to leave the map.
    if (!anchor || anchor.classList.contains('full-page') || anchor.classList.contains('full-page-link')) return;
    const href = anchor.getAttribute('href') ?? '';
    const subject = subjectFromHref(href);
    if (subject) {
      event.preventDefault();
      // From the link, so the page knows where focus goes when the subject closes.
      anchor.dispatchEvent(new CustomEvent<Subject>('open-subject', {bubbles: true, composed: true, detail: subject}));
      return;
    }
    const occurrence = occurrenceFromHref(href);
    if (occurrence) {
      event.preventDefault();
      this.dispatchEvent(new CustomEvent<OccurrenceTarget>('go-to-occurrence', {bubbles: true, composed: true, detail: occurrence}));
    }
  };
}

/**
 * The sightings the map draws for a subject: the reports that place it somewhere, as
 * present, within the switch's span of `now` (decision 096). The past 12 months are this
 * month and the eleven before it, whole, on the Pacific clock the map's days keep, as the
 * timeline lists them (decision 098).
 */
export function mapSightings(links: readonly OccurrenceLink[], scope: Scope, now: number, {matriline = false} = {}): SubjectSighting[] {
  const since = Temporal.PlainDate.from(scopeStart(now)).toZonedDateTime(OBSERVATION_TIME_ZONE).epochMilliseconds;
  return links.flatMap(link => {
    const {occurrence_id, observed_at, location, is_present} = link;
    return is_present && location && (scope === 'all' || Date.parse(observed_at) >= since)
      // A matriline's, by how the report reached it (salish-fwyt.7).
      ? [{occurrence_id, observed_at, lon: location.lon, lat: location.lat, ...(matriline ? {kind: kindOf(link)} : {})}]
      : [];
  });
}

declare global {
  interface HTMLElementTagNameMap {
    'subject-view': SubjectView;
  }
}
