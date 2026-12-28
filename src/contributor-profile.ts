/**
 * A contributor's page, as templates and styles (decision 153): what GET /api/contributors/<id>
 * answers, drawn. A pure function of that answer and of the year it is now, so that a later
 * stage can prerender with it: nothing here touches the window, the document or the network.
 *
 * It says nothing finer than a year. Every figure in it is about a named person, so it is
 * drawn only where the API answered for that person (src/contributor-page.ts).
 */

import { css, html, nothing } from 'lit';

import type { ContributorPage } from '../api/contributor-page.ts';
import type { Photo, Population } from '../scripts/read-path/contributor-figures.ts';
import { slugify } from './catalog.ts';
import { licenseCodes } from './constants.ts';
import { oncePerPicture } from './pictures.ts';
import { PHOTO_STRIP_LIMIT } from './profile-shared.ts';

type Figures = NonNullable<ContributorPage['figures']>;

const count = (n: number) => n.toLocaleString('en-US');
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The address of a contributor's page; the slug is never read. */
export function contributorPath(id: number, name: string): string {
  const slug = slugify(name);
  return `/contributors/${id}${slug ? `/${slug}` : ''}`;
}

/** What a row, or a photo, calls its animal. */
export function animalLabel(animal: {name: string | null, species: boolean}): string {
  if (animal.name === null) return 'Animal not given';
  return animal.species ? capitalized(animal.name) : `${capitalized(animal.name)}, species not given`;
}

/** A population's name under its species' row: "Bigg's killer whale" reads "Bigg's" there. */
function populationLabel(name: string, species: string): string {
  const suffix = ` ${species.toLowerCase()}`;
  return name.toLowerCase().endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}

/** A population's row under its animal's: its name, and its page. */
function populationCell(population: Population | null, species: string) {
  if (!population) return 'Population not given';
  const label = populationLabel(population.name, species);
  return html`<a href=${`/populations/${population.entity_id.replace(/^SSA:/, '')}/${slugify(label)}`}>${label}</a>`;
}

/** A share in whole percent that never rounds to none or to all. */
export function share(part: number, whole: number): string {
  const percent = Math.round(100 * part / whole);
  if (percent === 0) return '<1%';
  if (percent === 100 && part < whole) return '99%';
  return `${percent}%`;
}

/** What a photo's licence code is called, and the deed it links to. */
export function photoLicense(code: string | null): {label: string, url: string | null} {
  if (code === 'none') return {label: 'All rights reserved', url: null};
  if (code === 'cc0') return {label: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/'};
  if (code && Object.hasOwn(licenseCodes, code)) {
    // Every version is 4.0 (docs/rights-policy.md §1.2).
    const terms = code.slice('cc-'.length);
    return {label: `CC ${terms.toUpperCase()} 4.0`, url: `https://creativecommons.org/licenses/${terms}/4.0/`};
  }
  return {label: code ? `License: ${code}` : 'License not stated', url: null};
}

export const contributorProfileStyles = css`
  p {
    margin: 0.5rem 0 0;
  }
  header.masthead .orcid {
    font-size: var(--fs-body2);
  }
  table {
    border-collapse: collapse;
    font-size: var(--fs-body2);
    width: 100%;
  }
  thead th, thead td {
    color: var(--color-text-muted);
    font-size: var(--fs-caption);
    font-weight: 400;
    vertical-align: bottom;
  }
  th {
    font-weight: 300;
    padding: 4px 12px 4px 0;
    text-align: left;
  }
  th.num, td.num {
    padding: 4px 0 4px 16px;
    text-align: right;
    white-space: nowrap;
  }
  td.num {
    font-variant-numeric: tabular-nums;
    font-weight: 400;
  }
  tbody th {
    white-space: nowrap;
  }
  tr.population th {
    padding-left: 1rem;
  }
  tr.population td.num {
    font-weight: 300;
  }
  tbody th a {
    text-decoration: none;
  }
  td.bar {
    width: 100%;
  }
  .share {
    color: var(--color-text-secondary);
    display: inline-block;
    font-weight: 300;
    min-width: 2.75rem;
  }
  .none {
    color: var(--color-text-secondary);
    font-weight: 300;
  }
  .fill {
    /* Data colour: a bar's length is a count of reports, in the interface's teal. */
    background: var(--color-primary);
    display: block;
    height: 12px;
  }
  tr.population .fill {
    /* Data colour: a lighter step of the same teal, for a population within a species. */
    background: var(--presence-3);
  }
  .sr-only {
    clip-path: inset(50%);
    height: 1px;
    overflow: hidden;
    position: absolute;
    white-space: nowrap;
    width: 1px;
  }
  .note {
    color: var(--color-text-secondary);
    font-size: var(--fs-body2);
  }
  ul.regions {
    column-gap: 1.5rem;
    columns: 14rem;
    font-size: var(--fs-body2);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  ul.regions li {
    border-bottom: 1px solid var(--color-border);
    break-inside: avoid;
    display: flex;
    gap: 8px;
    justify-content: space-between;
    padding: 4px 0;
  }
  ul.regions .count {
    color: var(--color-text-secondary);
    font-variant-numeric: tabular-nums;
  }
  ul.photos {
    display: grid;
    gap: 1rem 0.5rem;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    list-style: none;
    margin: 0;
    padding: 0;
  }
  ul.photos figure {
    margin: 0;
  }
  ul.photos figure > a {
    display: block;
  }
  ul.photos img {
    aspect-ratio: 4 / 3;
    background: var(--color-surface-subtle);
    border-radius: 4px;
    display: block;
    height: auto;
    object-fit: cover;
    width: 100%;
  }
  figcaption {
    color: var(--color-text-secondary);
    font-size: var(--fs-caption);
    font-weight: 400;
    margin-top: 4px;
  }
  @media (max-width: 34rem) {
    table.animals tbody th {
      white-space: normal;
    }
    /* The bars give up width, so that an animal's name takes two lines at most. */
    table.animals td.bar {
      width: 30%;
    }
    table.animals tbody th {
      width: 70%;
    }
    th {
      padding-right: 8px;
    }
    th.num, td.num {
      padding-left: 8px;
    }
    /* So that "Individuals named" takes two lines and leaves the names room. */
    table.animals thead th.num:last-child {
      white-space: normal;
      width: 5.5rem;
    }
    ul.photos {
      grid-template-columns: 1fr 1fr;
    }
  }
`;

const bar = (n: number, most: number) =>
  html`<td class="bar" aria-hidden="true">${n ? html`<span class="fill" style="width: ${(100 * n / most).toFixed(1)}%"></span>` : nothing}</td>`;

/** The cell of "Individuals named": a count and its share of the reports. */
function renderNamed(named: number, reports: number) {
  if (named === 0) return html`<td class="num named"><span class="none" aria-hidden="true">–</span><span class="sr-only">none</span></td>`;
  return html`<td class="num named">${count(named)} <span class="share">${share(named, reports)}</span></td>`;
}

function renderAnimals(figures: Figures) {
  // No population's row can exceed its animal's, so the longest bar is an animal's.
  const most = Math.max(1, ...figures.animals.map(a => a.reports));
  const {pod_only_reports: pods, reports_in_several_populations: several} = figures;
  return html`
    <section class="animals">
      <h2>Animals reported</h2>
      <table class="animals">
        <thead><tr><th scope="col">Animal</th><td></td><th scope="col" class="num">Reports</th><th scope="col" class="num">Individuals named</th></tr></thead>
        <tbody>
          ${figures.animals.map(a => html`
            <tr class="species">
              <th scope="row">${animalLabel(a)}</th>
              ${bar(a.reports, most)}
              <td class="num">${count(a.reports)}</td>
              ${renderNamed(a.naming_individual, a.reports)}
            </tr>
            ${a.populations.map(p => html`
              <tr class="population">
                <th scope="row">${populationCell(p.population, a.name ?? '')}</th>
                ${bar(p.reports, most)}
                <td class="num">${count(p.reports)}</td>
                ${renderNamed(p.naming_individual, p.reports)}
              </tr>
            `)}
          `)}
        </tbody>
      </table>
      <p class="note">“Individuals named” counts the reports that name a particular whale or a matriline, a family known by recognizing its members.${pods ? ` A pod’s name alone doesn’t count: ${count(pods)} ${pods === 1 ? 'report' : 'reports'} named a pod and no whale or matriline.` : ''}</p>
      ${several ? html`<p class="note several">${several === 1
        ? '1 report was of more than one population, so it is counted in each of those rows.'
        : `${count(several)} reports were each of more than one population, so each is counted in each of its rows.`}</p>` : nothing}
    </section>
  `;
}

function renderYears(figures: Figures, currentYear: number) {
  const byYear = new Map(figures.years.map(y => [y.year, y.reports]));
  const last = Math.max(...byYear.keys());
  const years = Array.from({length: last - figures.first_year + 1}, (_, i) => figures.first_year + i);
  const most = Math.max(1, ...byYear.values());
  return html`
    <section class="years">
      <h2>By year</h2>
      <table class="years">
        <thead><tr><th scope="col">Year</th><td></td><th scope="col" class="num">Reports</th></tr></thead>
        <tbody>
          ${years.map(year => html`
            <tr>
              <th scope="row">${year}${year === currentYear ? html` <span class="none">so far</span>` : nothing}</th>
              ${bar(byYear.get(year) ?? 0, most)}
              <td class="num">${count(byYear.get(year) ?? 0)}</td>
            </tr>
          `)}
        </tbody>
      </table>
    </section>
  `;
}

function renderRegions(figures: Figures) {
  const nowhere = figures.no_region_reports;
  return html`
    <section class="where">
      <h2>Where</h2>
      ${figures.regions.length ? html`
        <ul class="regions">
          ${figures.regions.map(r => html`<li><span>${r.name}</span><span class="count">${count(r.reports)}</span></li>`)}
        </ul>
      ` : nothing}
      ${nowhere ? html`<p class="note">${count(nowhere)} ${nowhere === 1 ? 'report is' : 'reports are'} in no named water region.</p>` : nothing}
    </section>
  `;
}

function renderPhoto(photo: Photo) {
  const animal = photo.populations.length ? photo.populations.map(p => p.name).join(' and ') : animalLabel(photo.animal);
  const {label, url} = photoLicense(photo.license);
  return html`
    <li>
      <figure>
        <a href=${`/?o=${encodeURIComponent(photo.occurrence_id)}`}>
          <img src=${photo.src} width="400" height="300" loading="lazy" decoding="async" alt="${animal}, ${photo.year}: open this sighting on the map">
        </a>
        <figcaption>${animal} · ${photo.year} · ${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer">${label}</a>` : label}</figcaption>
      </figure>
    </li>
  `;
}

function renderPhotos(all: readonly Photo[]) {
  const photos = oncePerPicture(all, p => p.src);
  if (!photos.length) return nothing;
  const more = photos.length - PHOTO_STRIP_LIMIT;
  return html`
    <section class="photographs">
      <h2>Photos</h2>
      <ul class="photos">${photos.slice(0, PHOTO_STRIP_LIMIT).map(renderPhoto)}</ul>
      ${more > 0 ? html`<p class="note">These are the newest ${PHOTO_STRIP_LIMIT} photos. There ${more === 1 ? 'is 1 more' : `are ${count(more)} more`}.</p>` : nothing}
    </section>
  `;
}

/** The page's content. */
export function renderContributorProfile({name, orcid, figures}: Pick<ContributorPage, 'name' | 'orcid' | 'figures'>, currentYear: number) {
  return html`
    <header class="masthead">
      <div class="designation-kicker">Contributor</div>
      <h1>${name}</h1>
      ${figures ? html`<p class="vitals">Reporting on SalishSea.io since ${figures.first_year}</p>` : nothing}
      ${orcid ? html`<p class="orcid">ORCID iD: <a href=${orcid} target="_blank" rel="noopener noreferrer">${orcid.replace('https://orcid.org/', '')}</a></p>` : nothing}
    </header>
    ${figures ? html`
      ${renderAnimals(figures)}
      ${renderYears(figures, currentYear)}
      ${renderRegions(figures)}
      ${renderPhotos(figures.photos)}
    ` : html`<p class="empty">There are no sightings to show on this page yet.</p>`}
  `;
}
