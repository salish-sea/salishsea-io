/**
 * The animals pages (decision 136): `/animals`, an overview, and a page for each group,
 * `/whales` and `/pinnipeds`, that shows how to tell its species apart beside where each
 * has been reported. Killer whales are listed as their ecotypes and the reports that name
 * neither (decision 135). Templates that render anywhere: the read-path build
 * (scripts/read-path/field-guide.ts) fills them from the reports and from the checked-in
 * field guide (data/field-guide/). Nothing here touches the window, the document, or the
 * network.
 */

import { css, html, nothing } from 'lit';
import { mapUrl } from './catalog.ts';
import { observedDate } from './constants.ts';
import { formatDate } from './date-format.ts';
import { fieldPhotoStyles, renderFieldPhoto, type FieldPhoto } from './field-photo.ts';
import { lengthChartStyles, lengthNote, renderLengthChart, renderLengthKey, type LengthRow } from './length-chart.ts';
import type { MapDot } from './profile-map.ts';
import { readingAbout, readingStyles, renderReading, type Reading } from './reading-card.ts';
import { renderSmallMap, renderSmallMapsCredit, smallMapStyles } from './small-multiples.ts';

/** The groups of the field guide: two with pages of their own, two shown in full on `/animals`. */
export type Group = 'cetaceans' | 'pinnipeds' | 'otters' | 'fish';

/** One animal of the field guide, as data/field-guide/entries.json gives it. */
export interface GuideEntry {
  key: string;
  group: Group;
  /** The register entity whose reports it shows; null for fish, which we hold no reports of. */
  entity_id: string | null;
  /** The entity its lengths were measured on, where that isn't its own: the Southern Residents'. */
  lengths_of?: string;
  name: string;
  /** The scientific name, or a line naming several; `*` marks the italic stretches. */
  scientific: string;
  /** Its page in the Encyclopedia of Puget Sound: a path under /species/. */
  encyclopedia?: string;
  /** How to tell it from its neighbours, from a boat or the shore. */
  marks: string;
  /** The study `marks` quotes figures from, where it does: what to call it, and its DOI link. */
  source?: { text: string; href: string };
  photos: FieldPhoto[];
}

/** One of the overview's photos of a group: which entry's photo, labelled as the whole animal. */
export interface GroupPhoto { entry: string, photo: number, label: string }

export interface Guide {
  entries: GuideEntry[];
  group_photos: Record<'cetaceans' | 'pinnipeds', GroupPhoto[]>;
  /** The encyclopedia's page for a species without an entry of its own, by register entity. */
  encyclopedia: Record<string, string>;
}

/** What has been reported of one animal: a species, an ecotype, or a species' reports naming none of its ecotypes. */
export interface ReportedAnimal {
  kind: 'species' | 'ecotype' | 'unstated';
  /** The register identifier of the species or the ecotype; of the species, for `unstated`. */
  entity_id: string;
  /** The species it is, or is of. */
  species_entity_id: string;
  common_name: string;
  scientific_name: string;
  /** Every report of it or of anything beneath it (a population), newest first. */
  reports: readonly MapDot[];
  /** Its populations that have pages of their own: an ecotype's or a community's (decision 070). */
  populations: readonly { entity_id: string, href: string, label: string }[];
}

/** A group's reports: most-reported first, a species' `unstated` entry after the later of its ecotypes. */
export interface GroupReports {
  animals: readonly ReportedAnimal[];
  /** Reports of the group identified only above species, such as "baleen whale". */
  unidentified: number;
  /** The register's ecotypes of the group's species, whether or not they have reports. */
  ecotypes: readonly { entity_id: string, species_entity_id: string }[];
}

export interface FieldGuideData {
  cetaceans: GroupReports;
  pinnipeds: GroupReports;
  guide: Guide;
  lengths: readonly LengthRow[];
  /** Further reading about each animal: data/reading.json. */
  reading: Reading;
}

export type FieldGuidePage = 'animals' | 'whales' | 'pinnipeds';

export const PAGE_PATHS: Record<FieldGuidePage, string> = {
  animals: '/animals',
  whales: '/whales',
  pinnipeds: '/pinnipeds',
};

/** Where the chart's key sends a reader for every figure and its source; Vite emits it from data/field-guide/. */
export const LENGTHS_TABLE_PATH = '/field-guide/lengths.tsv';

const ENCYCLOPEDIA = 'https://www.eopugetsound.org';

/** Killer whale, as the register identifies it: the one species listed as its ecotypes. */
export const KILLER_WHALE = 'SSA:0000900';
/** The populations the killer whale introduction describes. */
const SOUTHERN_RESIDENTS = 'SSA:0000010';
const BIGGS = 'SSA:0000002';

const PREVIEWS: Record<FieldGuidePage, { title: string, description: string }> = {
  animals: {
    title: 'Animals',
    description: 'The animals people report in the Salish Sea, and how to tell them apart: whales, dolphins, porpoises, seals, sea lions, otters and fish.',
  },
  whales: {
    title: 'Whales',
    description: 'The whales, dolphins and porpoises reported in the Salish Sea, how to tell them apart, and where each has been seen.',
  },
  pinnipeds: {
    title: 'Seals and sea lions',
    description: 'The seals and sea lions reported in the Salish Sea, how to tell them apart, and where each has been seen.',
  },
};

export function fieldGuidePreview(page: FieldGuidePage) {
  return { ...PREVIEWS[page], path: PAGE_PATHS[page] };
}

export const fieldGuideStyles = [smallMapStyles, fieldPhotoStyles, lengthChartStyles, readingStyles, css`
  section > h2 a {
    color: inherit;
    text-decoration: none;
  }
  ol.animals {
    list-style: none;
    margin: 1.5rem 0 0;
    padding: 0;
  }
  ol.animals > li {
    display: grid;
    gap: 0 1.5rem;
    grid-template-columns: 11rem 1fr;
    padding: 1.5rem 0 2rem;
  }
  ol.animals > li + li {
    border-top: 1px solid var(--color-border);
  }
  ol.animals h3, ol.species h3 {
    font-size: var(--fs-h6);
    font-weight: 400;
    margin: 0;
  }
  ol.animals .name svg.small-map {
    margin-top: 0.5rem;
  }
  ol.animals .marks {
    margin: 0 0 1rem;
  }
  ol.animals .photos {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .group-photos {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    margin-top: 1rem;
  }
  ol.species {
    list-style: none;
    margin: 1.5rem 0 0;
    padding: 0;
  }
  ol.species > li {
    display: grid;
    gap: 0 1.25rem;
    grid-template-columns: clamp(6.5rem, 30vw, 11rem) 1fr;
    margin-bottom: 2rem;
  }
  .scientific {
    color: var(--color-text-muted);
    font-style: italic;
    margin: 0 0 0.5rem;
  }
  /* A line naming several animals sets only their scientific names in italic. */
  .scientific.mixed {
    font-style: normal;
  }
  .facts {
    color: var(--color-text-secondary);
    margin: 0 0 0.375rem;
  }
  .encyclopedia {
    font-size: var(--fs-body2);
    margin: 0.25rem 0 0;
  }
  .killer-whales {
    display: grid;
    gap: 0 1.5rem;
    grid-template-columns: 11rem 1fr;
  }
  .killer-whales p:first-child {
    margin-top: 0;
  }
  .killer-whales ul {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
  }
  a.onward {
    display: inline-block;
    font-weight: 400;
    margin-top: 1rem;
    padding: 0.5rem 0;
    text-decoration: none;
  }
  .unidentified {
    color: var(--color-text-muted);
  }
  @media (max-width: 37.5rem) {
    /* minmax(0, …), so the column is the screen's width and not a small map's own. */
    ol.animals > li, .killer-whales {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`];

const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const inWords = (n: number) => NUMBER_WORDS[n] ?? n.toLocaleString('en-US');
const capitalized = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** "a, b and c" */
function listed(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** A scientific line with `*` around its italic stretches. */
function renderScientific(line: string) {
  const parts = line.split('*');
  const whole = parts.length === 3 && parts[0] === '' && parts[2] === '';
  if (whole) return html`<p class="scientific">${parts[1]}</p>`;
  return html`<p class="scientific mixed">${parts.map((p, i) => i % 2 ? html`<i>${p}</i>` : p)}</p>`;
}

const encyclopediaLink = (path: string | undefined) => path
  ? html`<p class="encyclopedia"><a href=${`${ENCYCLOPEDIA}/species/${path}`} target="_blank" rel="noopener noreferrer">In the Encyclopedia of Puget Sound</a></p>`
  : nothing;

/** What finishes "Map of where … have been reported". */
function mapSubject({ kind, common_name }: ReportedAnimal): string {
  if (kind === 'unstated') return `${common_name.split(',')[0]!.toLowerCase()}s of a kind not stated`;
  return kind === 'ecotype' ? `${common_name}s` : `${common_name.toLowerCase()}s`;
}

/** "1,234 reports · last reported June 4, 2026", and the populations with pages. */
function renderFacts(animal: ReportedAnimal, shown: number, populations = true) {
  const { reports } = animal;
  const latest = reports[0];
  return html`<p class="facts">${plural(reports.length, 'report')}${shown || !reports.length ? nothing : ', none in the area shown'}${latest
      ? html` · last reported <a href=${mapUrl(latest)}>${formatDate(observedDate(latest.observed_at), { month: 'long', day: 'numeric', year: 'numeric' })}</a>`
      : nothing}</p>
    ${populations && animal.populations.length ? html`<p class="facts">Populations: ${animal.populations.map((p, i) =>
      html`${i ? ' · ' : ''}<a href=${p.href}>${p.label}</a>`)}</p>` : nothing}`;
}

/** The rows of the lengths table that describe this entry, and what they were measured on. */
function lengthsOf(entry: GuideEntry, lengths: readonly LengthRow[]) {
  const measured = entry.lengths_of ?? entry.entity_id;
  return { measured, rows: measured ? lengths.filter(r => r.entity_id === measured) : [] };
}

function renderLengthFacts(entry: GuideEntry, lengths: readonly LengthRow[]) {
  const { measured, rows } = lengthsOf(entry, lengths);
  if (!rows.length) return nothing;
  // Measured on a population: say which, since the entry names a larger group.
  const on = measured !== entry.entity_id ? `, as measured in ${rows[0]!.label}s` : '';
  return html`<p class="facts">${lengthNote(rows)}${on}</p>`;
}

/**
 * An animal in full: name, scientific name, lengths, encyclopedia link, and its reports
 * and map, if it has any, on the left; its field marks and photos on the right.
 */
function renderFullEntry(entry: GuideEntry, { lengths, reading }: FieldGuideData, reported: ReportedAnimal | undefined, withReports: boolean) {
  const small = reported?.reports.length ? renderSmallMap(reported.reports, mapSubject(reported)) : null;
  return html`<li>
    <div class="name">
      <h3>${entry.name}</h3>
      ${renderScientific(entry.scientific)}
      ${renderLengthFacts(entry, lengths)}
      ${withReports ? (reported?.reports.length ? renderFacts(reported, small!.shown) : html`<p class="facts">No reports yet</p>`) : nothing}
      ${encyclopediaLink(entry.encyclopedia)}
      ${withReports && small ? small.map : nothing}
    </div>
    <div class="body">
      <p class="marks">${entry.marks}${entry.source
        ? html` (<a href=${entry.source.href} target="_blank" rel="noopener noreferrer">${entry.source.text}</a>)` : nothing}</p>
      <div class="photos">${entry.photos.map(p => renderFieldPhoto(p, entry.name))}</div>
      ${entry.entity_id ? renderReading(readingAbout(reading, entry.entity_id)) : nothing}
    </div>
  </li>`;
}

/** A species reported here but without an entry of its own: its map, names, counts and encyclopedia page. */
function renderSeldomSeen(animal: ReportedAnimal, { guide, reading }: FieldGuideData) {
  const { map, shown } = renderSmallMap(animal.reports, mapSubject(animal));
  return html`<li>
    ${map}
    <div>
      <h3>${animal.common_name}</h3>
      <p class="scientific">${animal.scientific_name}</p>
      ${renderFacts(animal, shown)}
      ${encyclopediaLink(guide.encyclopedia[animal.entity_id])}
      ${renderReading(readingAbout(reading, animal.entity_id))}
    </div>
  </li>`;
}

/** The guide's killer whale entries: those for an ecotype of killer whale. */
function isKillerWhale(entry: GuideEntry, data: FieldGuideData): boolean {
  return data.cetaceans.ecotypes.some(e => e.species_entity_id === KILLER_WHALE && e.entity_id === entry.entity_id);
}

function renderLengthsSection(data: FieldGuideData, entries: readonly GuideEntry[]) {
  const { lengths } = data;
  const ids = entries.map(e => lengthsOf(e, lengths).measured).filter((id): id is string => !!id);
  const killerWhales = entries.some(e => isKillerWhale(e, data));
  return html`<section>
    <h2>Sizes</h2>
    ${renderLengthChart(lengths, ids)}
    ${renderLengthKey(killerWhales, LENGTHS_TABLE_PATH)}
  </section>`;
}

const unidentifiedNote = (n: number, group: string, examples: string) => n
  ? html`<p class="unidentified">${plural(n, 'more report')} ${n === 1 ? 'names' : 'name'} ${group} only as a group, such as ${examples},
    and aren't counted above.</p>`
  : nothing;

/** Distinct reports across these animals: a report that names both kinds of killer whale is one report. */
function distinctReports(animals: readonly ReportedAnimal[]): MapDot[] {
  const seen = new Map<string, MapDot>();
  for (const a of animals) for (const r of a.reports) seen.set(r.occurrence_id, r);
  return [...seen.values()].sort((a, b) => b.observed_at.localeCompare(a.observed_at)
    || (a.occurrence_id < b.occurrence_id ? -1 : 1));
}

/** The guide's entries of a group, each with what has been reported of it, most-reported first. */
function withReports(guide: Guide, group: Group, reports: GroupReports) {
  return guide.entries.filter(e => e.group === group).map(entry => ({
    entry,
    reported: reports.animals.find(a => a.kind !== 'unstated' && a.entity_id === entry.entity_id),
  }));
}

function renderKillerWhales(data: FieldGuideData) {
  const { guide } = data;
  const animals = data.cetaceans.animals.filter(a => a.species_entity_id === KILLER_WHALE);
  const entries = guide.entries.filter(e => isKillerWhale(e, data));
  // With no reports the entries still say how to tell the two kinds apart.
  if (!animals.length && !entries.length) return nothing;
  const all: ReportedAnimal = {
    kind: 'species', entity_id: KILLER_WHALE, species_entity_id: KILLER_WHALE,
    common_name: 'Killer whale', scientific_name: 'Orcinus orca', reports: distinctReports(animals), populations: [],
  };
  const { map, shown } = renderSmallMap(all.reports, 'killer whales of either kind');
  const population = (id: string) => animals.flatMap(a => a.populations).find(p => p.entity_id === id);
  const link = (id: string, text: string) => {
    const p = population(id);
    return p ? html`<a href=${p.href}>${text}</a>` : text;
  };
  const others = animals.filter(a => a.kind === 'ecotype' && !entries.some(e => e.entity_id === a.entity_id));
  const unstated = animals.find(a => a.kind === 'unstated');
  return html`<section>
    <h2>Killer whales</h2>
    <div class="killer-whales">
      <div>${map}</div>
      <div>
        <p>Two kinds of killer whale live in the Salish Sea: residents, which eat fish, and Bigg’s,
        which eat other marine mammals. Scientists call these kinds ecotypes. Besides their food,
        they differ in how they travel, the sounds they make and how they look, and they don’t
        interbreed. Most lists still count them as one species, <i>Orcinus orca</i>. We list them
        separately because they live such different lives, and because the people who watch them
        tell them apart.</p>
        <p>Each ecotype is made up of populations, and each population of matrilines: families
        that travel with their oldest female.</p>
        <ul>
          <li>${link(SOUTHERN_RESIDENTS, 'Southern Residents')}: the residents you’ll see here,
          J, K and L pods. Northern Residents mostly stay farther north.</li>
          <li>${link(BIGGS, 'Bigg’s killer whales')}: their matrilines and members.</li>
        </ul>
        <p>Offshore killer whales, a third kind, rarely come this far in.</p>
        <p>The Encyclopedia of Puget Sound has a page on the <a href=${`${ENCYCLOPEDIA}/species/orcinus-orca`}
        target="_blank" rel="noopener noreferrer">killer whale</a>, and an article on <a
        href=${`${ENCYCLOPEDIA}/article/killer-whales-puget-sound`} target="_blank" rel="noopener noreferrer">the
        killer whales of Puget Sound</a>.</p>
        <p class="facts">${plural(all.reports.length, 'report')} of killer whales of either kind${shown ? nothing : ', none in the area shown'}</p>
      </div>
    </div>
    <ol class="animals">
      ${entries.map(e => renderFullEntry(e, data, animals.find(a => a.entity_id === e.entity_id && a.kind === 'ecotype'), true))}
      ${unstated ? (() => {
        const small = renderSmallMap(unstated.reports, mapSubject(unstated));
        return html`<li>
          <div class="name">
            <h3>${unstated.common_name}</h3>
            <p class="scientific">${unstated.scientific_name}</p>
            ${renderFacts(unstated, small.shown)}
            ${small.map}
          </div>
          <div class="body"><p class="marks">Reports that say “killer whale” or “orca” without saying
          which kind, and don’t name an animal or a group we know the kind of. They aren’t counted
          toward either kind.</p></div>
        </li>`;
      })() : nothing}
    </ol>
    ${others.length ? html`<ol class="species">${others.map(a => renderSeldomSeen(a, data))}</ol>` : nothing}
  </section>`;
}

/** A group's page: its introduction, chart, entries in full, and the rest it has reports of. */
function renderGroupPage(data: FieldGuideData, group: 'cetaceans' | 'pinnipeds', heading: string, otherHeading: string | null) {
  const { guide } = data;
  const reports = data[group];
  const full = withReports(guide, group, reports)
    .filter(({ entry }) => !isKillerWhale(entry, data))
    .sort((a, b) => (b.reported?.reports.length ?? 0) - (a.reported?.reports.length ?? 0));
  const shownIds = new Set(guide.entries.map(e => e.entity_id));
  const seldom = reports.animals.filter(a => a.species_entity_id !== KILLER_WHALE && !shownIds.has(a.entity_id));
  const guideEntries = guide.entries.filter(e => e.group === group);
  return html`
    ${renderLengthsSection(data, guideEntries)}
    ${group === 'cetaceans' ? renderKillerWhales(data) : nothing}
    <section>
      ${otherHeading ? html`<h2>${otherHeading}</h2>` : html`<h2>${heading}</h2>`}
      <ol class="animals">${full.map(({ entry, reported }) => renderFullEntry(entry, data, reported, true))}</ol>
      ${seldom.length ? html`<h2>Seldom seen</h2>
        <ol class="species">${seldom.map(a => renderSeldomSeen(a, data))}</ol>` : nothing}
    </section>
  `;
}

function speciesCount(reports: GroupReports): number {
  return new Set(reports.animals.map(a => a.species_entity_id)).size;
}

export function renderWhales(data: FieldGuideData) {
  const kinds = data.cetaceans.animals.filter(a => a.kind === 'ecotype' && a.species_entity_id === KILLER_WHALE).length;
  return html`
    <header class="masthead">
      <div class="designation-kicker">Animals</div>
      <h1>Whales, dolphins and porpoises</h1>
      <p class="vitals">${speciesCount(data.cetaceans)} species${kinds > 1 ? `, and ${inWords(kinds)} kinds of killer whale,` : ''} reported in the Salish Sea</p>
    </header>
    <p class="sightings-note">Every whale, dolphin and porpoise that people have reported to us, and
    how to tell the common ones apart from a boat or the shore. All the maps show the Salish Sea at
    one scale. Killer whale reports come from their whole range, from central California to northern
    British Columbia; reports of the other species come only from the Salish Sea and the Strait of
    Juan de Fuca. Most reports come from where people go to watch, so a map shows where a species has
    been seen, not everywhere it lives. Most are unverified reports, not confirmed identifications.</p>
    ${renderGroupPage(data, 'cetaceans', 'Whales, dolphins and porpoises', 'Other whales, dolphins and porpoises')}
    ${unidentifiedNote(data.cetaceans.unidentified, 'a cetacean', '“baleen whale” or “dolphin”')}
    ${renderSmallMapsCredit()}
  `;
}

export function renderPinnipeds(data: FieldGuideData) {
  return html`
    <header class="masthead">
      <div class="designation-kicker">Animals</div>
      <h1>Seals and sea lions</h1>
      <p class="vitals">${speciesCount(data.pinnipeds)} species reported in the Salish Sea</p>
    </header>
    <p class="sightings-note">The seals and sea lions that people have reported to us, and how to
    tell them apart. Sea lions have small ear flaps and can walk on all four flippers; true seals
    have no ear flaps and hitch along on their bellies. Harbour seals and sea lions come back to the
    same haul-outs year after year, and each haul-out we know of has a page of its own, such as
    <a href="/haulouts/340/Shilshole-Bay-Area">Shilshole Bay’s</a>. All the maps show the Salish Sea
    at one scale, and most reports come from where people go to watch.</p>
    ${renderGroupPage(data, 'pinnipeds', 'Species', null)}
    ${unidentifiedNote(data.pinnipeds.unidentified, 'a seal or sea lion', '“seal” or “sea lion”')}
    ${renderSmallMapsCredit()}
  `;
}

/** "39,313 reports of 20 species. Most reported: …" */
function groupSummary(reports: GroupReports, kinds: string): string {
  const total = distinctReports(reports.animals).length + reports.unidentified;
  const top = reports.animals.filter(a => a.kind !== 'unstated').slice(0, 3).map(a => a.common_name);
  return `${capitalized(plural(total, 'report'))} of ${speciesCount(reports)} species${kinds}. Most reported: ${listed(top)}.`;
}

function renderGroupSection(data: FieldGuideData, group: 'cetaceans' | 'pinnipeds', heading: string, page: FieldGuidePage, onward: string) {
  const href = PAGE_PATHS[page];
  const kinds = group === 'cetaceans' && data.cetaceans.animals.some(a => a.kind === 'ecotype') ? ', with killer whales listed as their kinds' : '';
  const photos = data.guide.group_photos[group].flatMap(g => {
    const entry = data.guide.entries.find(e => e.key === g.entry);
    const photo = entry?.photos.find(p => p.photo === g.photo);
    return entry && photo ? [renderFieldPhoto(photo, entry.name, g.label)] : [];
  });
  return html`<section>
    <h2><a href=${href}>${heading}</a></h2>
    <p>${groupSummary(data[group], kinds)}</p>
    <div class="group-photos">${photos}</div>
    <a class="onward" href=${href}>${onward} →</a>
  </section>`;
}

export function renderAnimals(data: FieldGuideData) {
  const { guide } = data;
  const inChart = guide.entries.filter(e => e.group !== 'fish');
  return html`
    <header class="masthead">
      <div class="designation-kicker">Animals</div>
      <h1>Animals of the Salish Sea</h1>
      <p class="vitals">How to tell them apart</p>
    </header>
    <p class="sightings-note">The animals people report to us, and how to tell them apart on the
    water. Whales and pinnipeds each have a page of their own, with photos and sizes for every
    species and a map of where each has been reported. The Encyclopedia of Puget Sound describes
    each of the <a href=${`${ENCYCLOPEDIA}/species/marine-mammals`} target="_blank" rel="noopener noreferrer">marine
    mammals of the Salish Sea</a> in more depth.</p>
    ${renderLengthsSection(data, inChart)}
    ${renderGroupSection(data, 'cetaceans', 'Whales, dolphins and porpoises', 'whales',
      'All the whales, dolphins and porpoises: how to tell them apart, and where each has been seen')}
    ${renderGroupSection(data, 'pinnipeds', 'Seals and sea lions', 'pinnipeds',
      'All the seals and sea lions: how to tell them apart, and where each has been seen')}
    <section>
      <h2>Otters</h2>
      <ol class="animals">${guide.entries.filter(e => e.group === 'otters').map(e => renderFullEntry(e, data, undefined, false))}</ol>
    </section>
    <section>
      <h2>Fish</h2>
      <p>Chinook salmon are what Southern Resident killer whales eat most. <a href="https://salmonorca.fly.dev/"
      target="_blank" rel="noopener noreferrer">Chinook and Orca</a> shows each year’s Chinook runs beside
      Southern Resident sightings.</p>
      <ol class="animals">${guide.entries.filter(e => e.group === 'fish').map(e => renderFullEntry(e, data, undefined, false))}</ol>
    </section>
  `;
}

/** The page's content, after the nav. */
export function renderFieldGuide(page: FieldGuidePage, data: FieldGuideData) {
  return page === 'whales' ? renderWhales(data) : page === 'pinnipeds' ? renderPinnipeds(data) : renderAnimals(data);
}
