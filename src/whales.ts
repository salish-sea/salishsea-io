/**
 * The whales page (salish-nkbq): every cetacean species we hold reports of, each with a
 * small map at one shared scale (decision 067), killer whales as their ecotypes and the
 * reports that name neither (decision 134). Templates that render anywhere: the
 * read-path build (scripts/read-path/whales.ts) fills them. Nothing here touches the
 * window, the document, or the network.
 */

import { css, html, nothing } from 'lit';
import { mapUrl } from './catalog.ts';
import { observedDate } from './constants.ts';
import { formatDate } from './date-format.ts';
import type { MapDot } from './profile-map.ts';
import { renderSmallMap, renderSmallMapsCredit, smallMapStyles } from './small-multiples.ts';

export interface WhaleEntry {
  /**
   * A species; one of a species' ecotypes, which is listed in its place (decision 134); or
   * a species' reports that name none of its ecotypes.
   */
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
  populations: readonly { href: string, label: string }[];
}

export interface WhalesData {
  /** Most-reported first, a species' `unstated` entry after the later of its ecotypes. */
  species: readonly WhaleEntry[];
  /** Reports of a cetacean identified only above species, such as "baleen whale". */
  unidentified: number;
}

export const WHALES_PATH = '/whales';

export function whalesPreview() {
  return {
    title: 'Whales',
    description: 'The whales, dolphins and porpoises reported in the Salish Sea, and where each has been seen.',
    path: WHALES_PATH,
  };
}

export const whalesStyles = [smallMapStyles, css`
  ol.species {
    list-style: none;
    margin: 2rem 0 0;
    padding: 0;
  }
  ol.species > li {
    display: grid;
    gap: 0 1.25rem;
    grid-template-columns: clamp(6.5rem, 30vw, 11rem) 1fr;
    margin-bottom: 2rem;
  }
  ol.species h2 {
    border: none;
    font-size: var(--fs-h6);
    margin: 0;
    padding: 0;
  }
  .scientific {
    color: var(--color-text-muted);
    font-style: italic;
    margin: 0 0 0.5rem;
  }
  .facts {
    color: var(--color-text-secondary);
    margin: 0 0 0.375rem;
  }
  .unidentified {
    color: var(--color-text-muted);
  }
`];

const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** What finishes "Map of where … have been reported". */
function mapSubject({ kind, common_name }: WhaleEntry): string {
  if (kind === 'unstated') return `${common_name.split(',')[0]!.toLowerCase()}s of a kind not stated`;
  return kind === 'ecotype' ? `${common_name}s` : `${common_name.toLowerCase()}s`;
}

function renderSpecies(entry: WhaleEntry) {
  const { common_name, scientific_name, reports, populations } = entry;
  const { map, shown } = renderSmallMap(reports, mapSubject(entry));
  const latest = reports[0];
  return html`<li>
    ${map}
    <div>
      <h2>${common_name}</h2>
      <p class="scientific">${scientific_name}</p>
      <p class="facts">${plural(reports.length, 'report')}${shown ? nothing : ', none in the area shown'}${latest
        ? html` · last reported <a href=${mapUrl(latest)}>${formatDate(observedDate(latest.observed_at), { month: 'long', day: 'numeric', year: 'numeric' })}</a>`
        : nothing}</p>
      ${populations.length ? html`<p class="facts">Populations: ${populations.map((p, i) =>
        html`${i ? ' · ' : ''}<a href=${p.href}>${p.label}</a>`)}</p>` : nothing}
    </div>
  </li>`;
}

/** The page's content, after the nav. */
export function renderWhales({ species, unidentified }: WhalesData) {
  return html`
    <header class="masthead">
      <div class="designation-kicker">Species</div>
      <h1>Whales, dolphins and porpoises</h1>
      <p class="vitals">${new Set(species.map(s => s.species_entity_id)).size} species reported in the Salish Sea</p>
    </header>
    <p class="sightings-note">Every species of whale, dolphin and porpoise someone has reported
    to us, most-reported first. Each map shows the Salish Sea at the same scale; reports outside
    it aren't drawn. Killer whale reports come from their whole range, central California to
    northern British Columbia, and every other species' only from the Salish Sea and the Strait
    of Juan de Fuca. Reports cluster where people watch from, along shorelines and ferry routes,
    so compare the maps with each other rather than reading any one as a range. Most are
    unverified reports, not confirmed identifications.</p>
    <p class="sightings-note">Killer whales are listed as their two kinds, residents and Bigg's,
    because they live so differently and the people who watch them tell them apart: residents eat
    fish and Bigg's eat other marine mammals. Most lists still count them as one species,
    <i>Orcinus orca</i>. A report counts toward a kind when it names the kind or an animal or group
    of it; reports that don't say which are listed apart.</p>
    <ol class="species">
      ${species.map(renderSpecies)}
    </ol>
    ${unidentified
      ? html`<p class="unidentified">${plural(unidentified, 'more report')} name a cetacean only
        as a group, such as “baleen whale” or “dolphin”, and aren't counted above.</p>`
      : nothing}
    ${renderSmallMapsCredit()}
  `;
}
