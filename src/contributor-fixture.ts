/**
 * An invented contributor for the contributor page's tests and pictures. Nothing here is
 * about a real person, and the counts and water regions are made up.
 */

import type { ContributorPage, PageFigures } from '../api/contributor-page.ts';
import type { AnimalRow, Photo, PopulationRow } from '../scripts/read-path/contributor-figures.ts';

const ORCA = 'SSA:0000101';

export function row(entity_id: string | null, name: string | null, reports: number, over: Partial<AnimalRow> = {}): AnimalRow {
  return {entity_id, name, scientific_name: null, species: true, populations: [], reports, naming_individual: 0, ...over};
}

/** A population's row under its animal's; with no name, the reports that give none. */
export function population(id: string | null, name: string | null, reports: number, naming_individual = 0): PopulationRow {
  return {population: id === null ? null : {entity_id: id, name: name!}, reports, naming_individual};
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
    row(ORCA, 'Killer whale', 22, {naming_individual: 7, populations: [
      population('SSA:0000201', "Bigg's killer whale", 12, 6),
      population('SSA:0000202', 'Southern Resident killer whale', 8, 1),
      population(null, null, 2),
    ]}),
    row('SSA:0000103', 'Harbor seal', 11),
    row('SSA:0000102', 'Humpback whale', 6, {naming_individual: 2}),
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
