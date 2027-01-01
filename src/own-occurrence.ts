/**
 * A sighting as the store holds it, shaped as the occurrence the build will publish
 * (decision 065). The API answers with it: one sighting by id (`GET /api/sightings/<id>`,
 * salish-9uu.5), so a link shared the moment it is saved opens, and its preview renders,
 * before the build, and a day's sightings (`GET /api/sightings?day=`, decision 158), which
 * the map page lays over the day's file. The map also shapes a contributor's own last sighting
 * with it.
 *
 * No Vite or browser dependency: api/server.ts runs this under node.
 */

import { detectAbsent, detectIndividuals } from './identifiers.ts';
import { relaysHydrophone } from './relayed.ts';
import type { Contributor, Occurrence } from './types.ts';

/** A sighting as the store holds it (api/sightings.ts's OwnSighting). */
export type OwnSighting = {
  id: string, observed_at: string, location: {lon: number, lat: number},
  observed_from: {lon: number, lat: number} | null, body: string | null, count: number | null,
  direction: string | null, url: string | null, entity_id: string,
  /** Absent from an API older than decision 077. */
  accuracy?: number | null,
  photos: {src: string, license: string}[], contributor_id: number, updated_at: string,
  /** Changes whenever the sighting does (decision 158); absent from an API older than it. */
  revision?: number,
};

/** What the form shows of a species, as the build publishes it (animal-names.json). */
export type SpeciesNames = {common_name: string | null, taxon_common_name: string | null, inaturalist_scientific_name: string | null,
  /** The iNaturalist species the report's entity maps to, as the build gives it: what a join of reports compares. Absent from names published before it. */
  species_id?: number | null};

/**
 * A sighting as saved, shaped as the map's occurrence, until a build publishes the
 * build's own version of it. What the build derives is approximated from what the page
 * has: the species' names from the published names, identifiers as the form detects
 * them, the attribution from the contributor's name.
 */
export function ownOccurrence(sighting: OwnSighting, contributor: Pick<Contributor, 'name'>,
  names: ReadonlyMap<string, SpeciesNames> | undefined): Occurrence {
  const species = names?.get(sighting.entity_id);
  // As the build will mark it once it reads the sighting (decision 128): a report that only relays a hydrophone.
  const relays = relaysHydrophone({provider_slug: 'direct', accuracy: sighting.accuracy, body: sighting.body, direction: sighting.direction, location: sighting.location});
  return {
    id: sighting.id,
    url: sighting.url,
    attribution: `${contributor.name} on SalishSea.io`,
    body: sighting.body,
    count: sighting.count,
    direction: sighting.direction as Occurrence['direction'],
    location: sighting.location,
    accuracy: sighting.accuracy ?? null,
    photos: sighting.photos.map(p => ({src: p.src, thumb: null, license: p.license as Occurrence['photos'][number]['license'],
      mimetype: null, attribution: 'someone'})),
    observed_at: sighting.observed_at,
    observed_at_ms: Date.parse(sighting.observed_at),
    observed_from: sighting.observed_from,
    taxon: {
      entity_id: sighting.entity_id,
      species_id: species?.species_id ?? null,
      scientific_name: species?.inaturalist_scientific_name ?? null,
      vernacular_name: species?.common_name ?? species?.taxon_common_name ?? null,
    },
    identifiers: detectIndividuals(sighting.body ?? ''),
    absent: detectAbsent(sighting.body ?? ''),
    contributor_id: sighting.contributor_id,
    observer: contributor.name,
    collection: null,
    source_url: null,
    organization: null,
    organization_url: null,
    // Ours, as the build will say once it publishes the sighting: the summary credits its
    // author, and the map rings its accuracy (decision 077).
    provider: 'SalishSea.io Direct',
    provider_slug: 'direct',
    observed_until: null,
    certainty: null,
    // as the build shows our own sightings, for now (decision 080)
    confirmation: 'confirmed',
    disagreements: null,
    vitality: null,
    ...(relays !== null && {relays}),
    ...(sighting.revision !== undefined && {revision: sighting.revision}),
  };
}
