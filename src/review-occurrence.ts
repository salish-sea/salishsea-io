/**
 * A Facebook report (facebook-reports.ts) as the occurrence the join rule takes (segments.ts),
 * so the review page can run the join over a day's published occurrences and the day's Facebook
 * reports together. Nothing here is published: the position is only the reader's first choice.
 */

import { kindOf } from './facebook-context.ts';
import type { Report } from './facebook-reports.ts';
import type { PostTitle } from './facebook-title.ts';
import type { Found } from './place-finder.ts';
import type { AnimalName } from './catalog.ts';
import type { AnimalsCorrection } from './review-decision.ts';
import { readText } from './sighting-text.ts';
import type { Occurrence, TravelDirection } from './types.ts';

/** The places a report offers: those its text names, then those its observer's replies add. */
export function reportPlaces(report: Pick<Report, 'places' | 'thread'>): Found[] {
  return [...report.places, ...report.thread?.places ?? []];
}

/** Whether a place can be put on the map: a name no list holds can't. */
export const placed = (p: Found): p is Found & {lon: number, lat: number} => !p.unknown && p.lon != null && p.lat != null;

/**
 * The place a report is put at until a curator chooses another: the first place that says where
 * the animals were, else the first place. The report's own words come before its replies'.
 */
export function chosenPlace(report: Pick<Report, 'places' | 'thread'>): (Found & {lon: number, lat: number}) | null {
  const all = reportPlaces(report).filter(placed);
  return all.find(p => p.roles.includes('animals')) ?? all[0] ?? null;
}

// Register entities (data/reference), as the reader and the sighting form use them.
const KILLER_WHALE = 'SSA:0000900', BIGGS = 'SSA:0000002', RESIDENT = 'SSA:0000003', SOUTHERN_RESIDENT = 'SSA:0000010',
  HUMPBACK = 'SSA:0000901', GRAY = 'SSA:0000905', BALEEN = 'SSA:0000935';

/** The entity a catalogue code or a population's name stands for, or null. */
function entityOfName(name: string): string | null {
  if (/southern resident|srkw/i.test(name)) return SOUTHERN_RESIDENT;
  if (/bigg|transient/i.test(name)) return BIGGS;
  if (/resident/i.test(name)) return RESIDENT;
  switch (kindOf(name.replace(/\?$/, ''))) {
    case 'T': return BIGGS;
    case 'JKL': return SOUTHERN_RESIDENT;
    case 'BC': return HUMPBACK;
    default: return null;
  }
}

const TITLE_ENTITIES: Record<string, string> = {
  'baleen whales': BALEEN, 'Southern Resident orcas': SOUTHERN_RESIDENT, "Bigg's orcas": BIGGS,
  humpbacks: HUMPBACK, 'gray whales': GRAY, orcas: KILLER_WHALE,
};

/**
 * The animals a report names, or else borrows, and then any others its observer added in a reply
 * ("Ks too"): what the join compares ecotypes by.
 */
export function reportIdentifiers(report: Pick<Report, 'reading' | 'borrowed' | 'thread'>): string[] {
  const own = report.reading.claims.filter(c => c.presence !== 'absent')
    .map(c => c.certainty === 'certain' ? c.code : `${c.code}?`);
  return [...new Set([...(own.length ? own : report.borrowed?.labels ?? []), ...report.thread?.animals ?? []])];
}

/**
 * The register entity a report is of: an ecotype its codes or names say, else the species it
 * names, else what its post's title names. Null when nothing says.
 */
export function reportEntity(report: Pick<Report, 'reading' | 'borrowed' | 'thread'>, title: PostTitle | null): string | null {
  const named = reportIdentifiers(report).map(entityOfName).find(e => e !== null) ?? null;
  const taxon = report.reading.taxa[0]?.taxon ?? null;
  // "orcas" with "T137s" is Bigg's; "humpback" with a code of another kind keeps what was said.
  if (named && (taxon === null || taxon === KILLER_WHALE)) return named;
  return taxon ?? named ?? (title?.kind ? TITLE_ENTITIES[title.kind] ?? null : null);
}

/**
 * What a curator typed for a report's animals, read as a report's text is: the codes, pods and
 * species it names, and the register entity they stand for. Codes that say no species keep
 * `kept`, the report's. Null when it names no animal.
 */
export function readAnimals(text: string, kept: string | null = null): AnimalsCorrection | null {
  const report = {reading: readText(text), borrowed: null, thread: null};
  const identifiers = reportIdentifiers(report), entity = reportEntity(report, null) ?? (identifiers.length ? kept : null);
  return identifiers.length || entity ? {text, identifiers, entity} : null;
}

const DIRECTIONS: ReadonlySet<string> = new Set(['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']);

/** A report's direction as an occurrence has it: a compass point, or null. */
export const directionOf = (d: string | null): TravelDirection | null => d && DIRECTIONS.has(d) ? d as TravelDirection : null;

/** The site's published names of animals (animal-names.json), which give each entity its species. */
type SpeciesNames = ReadonlyMap<string, Pick<AnimalName, 'common_name' | 'taxon_common_name' | 'inaturalist_scientific_name' | 'species_id'>>;

/** A register entity as an occurrence's taxon. */
export function taxonOf(entity: string | null, names: SpeciesNames): Occurrence['taxon'] {
  const name = entity ? names.get(entity) : undefined;
  return {
    entity_id: entity,
    species_id: name?.species_id ?? null,
    scientific_name: name?.inaturalist_scientific_name ?? null,
    vernacular_name: name?.common_name ?? name?.taxon_common_name ?? null,
  };
}

/** The animals of a report as an occurrence has them: what a curator typed for them where they did, else what was read. */
export function reportAnimals(report: Pick<Report, 'reading' | 'borrowed' | 'thread'>, title: PostTitle | null, names: SpeciesNames,
  corrected?: AnimalsCorrection): Pick<Occurrence, 'identifiers' | 'taxon'> {
  // Codes a curator typed that say no species keep the report's.
  return {
    identifiers: corrected?.identifiers ?? reportIdentifiers(report),
    taxon: taxonOf(corrected?.entity ?? reportEntity(report, title), names),
  };
}

/**
 * A report as an occurrence, at its chosen place (`chosenPlace`) and time, or null when it has no
 * time of sighting (`posted` is none) or no place to put it at. `shown` has what the page shows in
 * place of the reading: a curator's corrections, or the time it was posted where that is to do.
 */
export function reportToOccurrence(report: Report, title: PostTitle | null, names: SpeciesNames,
  shown: {at?: number, place?: {lon: number, lat: number}, animals?: AnimalsCorrection} = {}): Occurrence | null {
  const place = shown.place ?? chosenPlace(report);
  // A time taken from when it was posted says nothing exact of when the animals were there.
  const seconds = shown.at ?? (report.time?.from === 'posted' ? undefined : report.time?.at);
  if (!place || seconds === undefined) return null;
  const at = seconds * 1000;
  return {
    id: `facebook:${report.key}`,
    url: null, attribution: null, body: report.text, accuracy: null, certainty: null, collection: null,
    confirmation: 'unconfirmed', disagreements: null, vitality: null, contributor_id: null, count: null,
    direction: directionOf(report.reading.direction ?? report.thread?.direction ?? null),
    location: {lon: place.lon, lat: place.lat},
    observed_at: new Date(at).toISOString(), observed_at_ms: at,
    observed_from: null, observed_until: null, observer: report.author,
    organization: null, organization_url: null, photos: [],
    provider: 'Facebook', provider_slug: 'facebook', source_url: null,
    ...reportAnimals(report, title, names, shown.animals),
  };
}
