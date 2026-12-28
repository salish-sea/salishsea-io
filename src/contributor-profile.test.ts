// @vitest-environment jsdom
/** A contributor's page as drawn from the API's answer. Every person and figure is invented (contributor-fixture.ts). */

import { render } from 'lit';
import { describe, expect, test } from 'vitest';

import { FIGURES, PAGE, photo, population, row } from './contributor-fixture.ts';
import { contributorPath, photoLicense, renderContributorProfile, share } from './contributor-profile.ts';
import { licenseCodes } from './constants.ts';
import { PHOTO_STRIP_LIMIT } from './profile-shared.ts';
import type { PageFigures } from '../api/contributor-page.ts';

const YEAR = 2026;
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
function draw(figures: Partial<PageFigures> | null = {}, over: object = {}) {
  const host = document.createElement('div');
  render(renderContributorProfile({...PAGE, ...over, figures: figures && {...FIGURES, ...figures}}, YEAR), host);
  return host;
}
const all = (host: Element, selector: string) => [...host.querySelectorAll(selector)].map(text);
const animals = (host: Element) => [...host.querySelectorAll('table.animals tbody tr')]
  .map(tr => [...tr.children].filter(c => !c.classList.contains('bar')).map(text));
const ORCA = 'SSA:0000101';

describe('the heading', () => {
  test('names the person, the first year and the ORCID iD', () => {
    const host = draw();
    expect(text(host.querySelector('h1'))).toBe('Ada Example');
    expect(text(host.querySelector('.vitals'))).toBe('Reporting on SalishSea.io since 2024');
    const orcid = host.querySelector<HTMLAnchorElement>('header a')!;
    expect(text(orcid)).toBe('0000-0000-0000-0000');
    expect(orcid.getAttribute('href')).toBe('https://orcid.org/0000-0000-0000-0000');
    expect(orcid.target).toBe('_blank');
    expect(orcid.rel).toContain('noreferrer');
  });

  test('with no ORCID iD there is no line for one', () => {
    expect(text(draw({}, {orcid: null}).querySelector('header'))).not.toContain('ORCID');
  });

  test('the sections come in order', () => {
    expect(all(draw(), 'h2')).toEqual(['Animals reported', 'By year', 'Where', 'Photos']);
  });

  test('a person with no figures gets one sentence in place of the sections', () => {
    const host = draw(null);
    expect(all(host, 'h2')).toEqual([]);
    expect(text(host)).toContain('There are no sightings to show on this page yet.');
    expect(text(host)).not.toContain('since');
  });
});

describe('animals reported', () => {
  test('species by their reports, a killer whale’s populations under it', () => {
    expect(animals(draw())).toEqual([
      ['Killer whale', '22', '7 32%'],
      ['Bigg\'s', '12', '6 50%'],
      ['Southern Resident', '8', '1 13%'],
      ['Population not given', '2', '–none'],
      ['Harbor seal', '11', '–none'],
      ['Humpback whale', '6', '2 33%'],
      ['Whale, species not given', '1', '–none'],
    ]);
  });

  test('a population links to its page, and “Population not given” doesn’t', () => {
    expect([...draw().querySelectorAll('tr.population a')].map(a => a.getAttribute('href')))
      .toEqual(['/populations/0000201/Biggs', '/populations/0000202/Southern-Resident']);
  });

  test('a report the register has no taxon for', () => {
    expect(animals(draw({animals: [row(null, null, 1, {species: false})], total: 1})))
      .toEqual([['Animal not given', '1', '–none']]);
  });

  test('the pod sentence counts the reports, and is absent when there are none', () => {
    expect(text(draw().querySelector('section.animals .note'))).toContain(
      'A pod’s name alone doesn’t count: 3 reports named a pod and no whale or matriline.');
    expect(text(draw({pod_only_reports: 1}).querySelector('section.animals .note'))).toContain('1 report named a pod');
    const none = text(draw({pod_only_reports: 0}).querySelector('section.animals .note'));
    expect(none).toContain('“Individuals named” counts');
    expect(none).not.toContain('pod');
  });

  test('a report of two populations counts once for its species and once in each population’s row', () => {
    // 21 killer whale reports, one of them of both populations, and it names an individual.
    const host = draw({total: 21, reports_in_several_populations: 1, animals: [
      row(ORCA, 'Killer whale', 21, {naming_individual: 6, populations: [
        population('SSA:0000201', "Bigg's killer whale", 14, 6),
        population('SSA:0000202', 'Southern Resident killer whale', 8, 1),
      ]}),
    ]});
    expect(animals(host)).toEqual([
      ['Killer whale', '21', '6 29%'],
      ['Bigg\'s', '14', '6 43%'],
      ['Southern Resident', '8', '1 13%'],
    ]);
    expect(text(host.querySelector('.note.several')))
      .toBe('1 report was of more than one population, so it is counted in each of those rows.');
    expect(text(draw({reports_in_several_populations: 2}).querySelector('.note.several')))
      .toContain('2 reports were each of more than one population');
    expect(draw().querySelector('.note.several')).toBeNull();
  });

  test('one report', () => {
    const host = draw({
      total: 1, first_year: 2026, years: [{year: 2026, reports: 1}], animals: [row('SSA:0000102', 'Humpback whale', 1, {naming_individual: 1})],
      pod_only_reports: 0, regions: [{name: 'Invented Strait', reports: 1}], no_region_reports: 0, photos: [],
    });
    expect(animals(host)).toEqual([['Humpback whale', '1', '1 100%']]);
    expect(all(host, 'h2')).toEqual(['Animals reported', 'By year', 'Where']);
    expect(all(host, 'table.years tbody tr')).toEqual(['2026 so far 1']);
  });

  test('thousands of reports are written with a comma, and a tiny share is not none', () => {
    const host = draw({total: 4001, animals: [
      row('SSA:0000102', 'Humpback whale', 4000, {naming_individual: 3999}),
      row('SSA:0000103', 'Harbor seal', 1),
    ]});
    expect(animals(host)[0]).toEqual(['Humpback whale', '4,000', '3,999 99%']);
    expect(share(1, 4000)).toBe('<1%');
    expect(share(4000, 4000)).toBe('100%');
  });
});

describe('by year', () => {
  test('the current year is marked, and a year between with no reports counts none', () => {
    expect(all(draw(), 'table.years tbody tr')).toEqual(['2024 25', '2025 0', '2026 so far 15']);
  });
});

describe('where', () => {
  test('every region with its count, and the reports in none', () => {
    const host = draw();
    expect(all(host, 'ul.regions li span:first-child')).toEqual(['Invented Strait', 'Made-up Pass']);
    expect(all(host, 'ul.regions .count')).toEqual(['30', '8']);
    expect(text(host.querySelector('section.where .note'))).toBe('2 reports are in no named water region.');
    expect(text(draw({no_region_reports: 1}).querySelector('section.where .note'))).toBe('1 report is in no named water region.');
    expect(draw({no_region_reports: 0}).querySelector('section.where .note')).toBeNull();
    expect(draw({regions: []}).querySelector('ul.regions')).toBeNull();
  });
});

describe('photos', () => {
  test('each has its animal, year and licence, links to its sighting and loads lazily', () => {
    const host = draw({photos: [
      photo(1, 'cc-by', {populations: [{entity_id: 'SSA:0000201', name: "Bigg's killer whale"}], year: 2024}),
    ]});
    expect(text(host.querySelector('figcaption'))).toBe('Bigg\'s killer whale · 2024 · CC BY 4.0');
    expect(host.querySelector('figure a')!.getAttribute('href')).toBe('/?o=invented-1');
    expect(host.querySelector('img')!.getAttribute('loading')).toBe('lazy');
    expect(host.querySelector('img')!.alt).toBe('Bigg\'s killer whale, 2024: open this sighting on the map');
    expect(host.querySelector('figcaption a')!.getAttribute('href')).toBe('https://creativecommons.org/licenses/by/4.0/');
  });

  test.each(Object.keys(licenseCodes))('licence %s is named', code => {
    const {label, url} = photoLicense(code);
    expect(label).not.toContain('License');
    if (code === 'none') expect([label, url]).toEqual(['All rights reserved', null]);
    else expect(url).toMatch(/^https:\/\/creativecommons\.org\//);
    expect(text(draw({photos: [photo(1, code)]}).querySelector('figcaption'))).toBe(`Humpback whale · 2025 · ${label}`);
  });

  test('the labels', () => {
    expect(Object.keys(licenseCodes).map(c => photoLicense(c).label).sort()).toEqual([
      'All rights reserved', 'CC BY 4.0', 'CC BY-NC 4.0', 'CC BY-NC-ND 4.0', 'CC BY-NC-SA 4.0', 'CC BY-ND 4.0', 'CC BY-SA 4.0', 'CC0',
    ]);
  });

  test('a code the page doesn’t know is shown as it is, with no link', () => {
    expect(photoLicense('pdm')).toEqual({label: 'License: pdm', url: null});
    expect(photoLicense('toString')).toEqual({label: 'License: toString', url: null});
    expect(photoLicense('cc-nope')).toEqual({label: 'License: cc-nope', url: null});
  });

  test('a picture two sightings carry is shown and counted once, with the newer one (decision 156)', () => {
    const many = Array.from({length: PHOTO_STRIP_LIMIT + 1}, (_, i) => photo(i));
    const host = draw({photos: [many[0]!, {...many[0]!, occurrence_id: 'invented-older'}, ...many.slice(1)]});
    expect([...host.querySelectorAll('figure > a')].map(a => a.getAttribute('href'))).toEqual(
      many.slice(0, PHOTO_STRIP_LIMIT).map(p => `/?o=${p.occurrence_id}`));
    expect(text(host.querySelector('section.photographs .note'))).toContain('There is 1 more.');
  });

  test('the newest are shown, and the rest counted', () => {
    const many = Array.from({length: PHOTO_STRIP_LIMIT + 3000}, (_, i) => photo(i));
    const host = draw({photos: many});
    expect(host.querySelectorAll('figure')).toHaveLength(PHOTO_STRIP_LIMIT);
    expect(host.querySelector('figure a')!.getAttribute('href')).toBe('/?o=invented-0');
    expect(text(host.querySelector('section.photographs .note'))).toBe('These are the newest 12 photos. There are 3,000 more.');
    expect(text(draw({photos: many.slice(0, 13)}).querySelector('section.photographs .note'))).toContain('There is 1 more.');
    expect(draw({photos: many.slice(0, 12)}).querySelector('section.photographs .note')).toBeNull();
  });
});

test('the address of a page', () => {
  expect(contributorPath(7, 'Ada Example')).toBe('/contributors/7/Ada-Example');
  expect(contributorPath(7, '…')).toBe('/contributors/7');
});
