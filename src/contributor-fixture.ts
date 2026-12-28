/**
 * An invented contributor for the contributor page's tests and pictures. Nothing here is
 * about a real person, and the counts and water regions are made up.
 */

import type { ContributorPage, PageFigures } from '../api/contributor-page.ts';
import type { AnimalRow, Photo } from '../scripts/read-path/contributor-figures.ts';

const ORCA = 'SSA:0000101';

export function row(entity_id: string | null, name: string | null, reports: number, over: Partial<AnimalRow> = {}): AnimalRow {
  return {entity_id, name, scientific_name: null, species: true, population: null, population_not_given: false,
    reports, naming_individual: 0, ...over};
}

export function photo(n: number, license = 'cc0', over: Partial<Photo> = {}): Photo {
  return {
    src: `https://salishsea.io/media/1/invented/${n}.jpg`, license, occurrence_id: `invented-${n}`, year: 2025,
    animal: {entity_id: 'SSA:0000102', name: 'Humpback whale', scientific_name: null, species: true},
    populations: [], population_not_given: false, ...over,
  };
}

export const FIGURES: PageFigures = {
  first_year: 2024,
  total: 40,
  years: [{year: 2024, reports: 25}, {year: 2026, reports: 15}],
  animals: [
    row(ORCA, 'Killer whale', 12, {population: {entity_id: 'SSA:0000201', name: "Bigg's killer whale"}, naming_individual: 6}),
    row('SSA:0000103', 'Harbor seal', 11),
    row(ORCA, 'Killer whale', 8, {population: {entity_id: 'SSA:0000202', name: 'Southern Resident killer whale'}, naming_individual: 1}),
    row('SSA:0000102', 'Humpback whale', 6, {naming_individual: 2}),
    row(ORCA, 'Killer whale', 2, {population_not_given: true}),
    row('SSA:0000104', 'Whale', 1, {species: false}),
  ],
  reports_in_several_populations: 0,
  pod_only_reports: 3,
  regions: [{name: 'Invented Strait', reports: 30}, {name: 'Made-up Pass', reports: 8}],
  no_region_reports: 2,
  photos: [photo(1), photo(2, 'none'), photo(3, 'cc-by-nc-sa')],
};

export const PAGE: ContributorPage = {
  name: 'Ada Example', orcid: 'https://orcid.org/0000-0000-0000-0000', published: false, viewer: 'owner', figures: FIGURES,
};
