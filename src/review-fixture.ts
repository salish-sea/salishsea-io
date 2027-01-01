/**
 * An invented day for the review page's tests and pictures: the people, what they wrote and the
 * reports are all made up; the places are real. Nothing here is from a real post.
 */

import type { AnimalName } from './catalog.ts';
import type { SeenComment, SeenLine, SeenPost } from './facebook-merged-post.ts';
import type { Occurrence } from './types.ts';

export const FIXTURE_DAY = '2026-11-12';

/** A time on the fixture's day, on Washington's clock, as the API writes it. */
export const at = (clock: string) => new Date(`${FIXTURE_DAY}T${clock}:00-08:00`).toISOString().replace('Z', '000Z');
const seenAt = (clock: string) => ({firstSeenAt: at(clock), lastSeenAt: at('16:00')});

export const line = (text: string, position: number, clock = '09:30'): SeenLine => ({...seenAt(clock), text, nth: 0, position});

export function comment(id: string, author: string, clock: string, text: string, extra: Partial<SeenComment> = {}): SeenComment {
  return {
    ...seenAt(clock), id, replyTo: null, replyToName: '', author, position: Number(id), postedAt: at(clock), exact: true, ago: '',
    media: [], texts: [{...seenAt(clock), text, cutShort: false}], ...extra,
  };
}

export const post = (postId: string, lines: SeenLine[], comments: SeenComment[]): SeenPost => ({
  ...seenAt('09:30'), postId, groupId: '1', media: [], linesSeenAt: at('16:00'), commentsSeenAt: at('16:00'), lines, comments,
});

export const FIXTURE_POSTS: SeenPost[] = [
  post('901', [
    line('Thursday, November 12th - ORCAS (Port Susan)', 0),
    line('10:05 - Orcas off Kayak Point heading south.', 1),
    line('EDIT W/ IDs - T137s', 2),
  ], [
    comment('1', 'Wren Example', '10:30', '10:25 they are passing Camano Head, heading north and milling'),
    comment('2', 'Orca Network', '10:31', 'Wren Example where are you watching from?', {replyTo: '1', replyToName: 'Wren Example'}),
    comment('3', 'Wren Example', '10:33', 'Orca Network from Mukilteo', {replyTo: '1', replyToName: 'Orca Network'}),
    comment('4', 'Robin Sample', '11:12', 'Blows off Hat Island at 11:05, heading south'),
    comment('5', 'Kit Placeholder', '12:40', 'Still visible off Clinton', {exact: false, ago: '1 hour ago'}),
    comment('6', 'Sam Invented', '12:45', 'Thank you for posting!'),
  ]),
  post('902', [
    line('Thursday, November 12th - GROUP TWO HUMPBACKS (Admiralty Inlet)', 0),
  ], [
    comment('11', 'Lee Fictional', '09:45', 'Humpback off Point No Point at 9:40, heading north'),
    comment('12', 'Ash Madeup', '11:30', '11:20 humpback breaching off Double Bluff'),
  ]),
];

const taxon = (scientific_name: string, vernacular_name: string, species_id: number, entity_id: string) =>
  ({scientific_name, vernacular_name, species_id, entity_id});
export const BIGGS = taxon('Orcinus orca rectipinnus', 'Bigg’s killer whale', 41521, 'SSA:0000002');
export const FIXTURE_SEAL = taxon('Phoca vitulina', 'Harbor seal', 41695, 'SSA:0000904');

export function published(id: string, clock: string, lon: number, lat: number, what: Occurrence['taxon'], extra: Partial<Occurrence> = {}): Occurrence {
  return {
    id, url: null, attribution: 'Example Observer on an example source', body: null, accuracy: null, certainty: null,
    collection: 'Orca Network', confirmation: 'confirmed', disagreements: null, vitality: null, contributor_id: null, count: null,
    direction: null, identifiers: [], location: {lon, lat}, observed_at: at(clock), observed_at_ms: Date.parse(at(clock)),
    observed_from: null, observed_until: null, observer: 'Pat Example', organization: null, organization_url: null, photos: [],
    provider: 'Maplify', provider_slug: 'maplify', source_url: null, taxon: what, segment: id, ...extra,
  };
}

export const FIXTURE_PUBLISHED: Occurrence[] = [
  published('maplify:1', '10:45', -122.36, 48.06, BIGGS, {body: 'Four orcas seen from the shore, heading south', identifiers: ['T137'], direction: 'south'}),
  published('maplify:2', '11:50', -122.37, 47.97, BIGGS, {body: 'Orcas off Clinton ferry', identifiers: ['T137']}),
  published('inaturalist:3', '08:15', -122.73, 48.11, FIXTURE_SEAL, {body: 'Harbor seal hauled out', collection: null, provider: 'iNaturalist', provider_slug: 'inaturalist'}),
];

const name = (entity_id: string, common_name: string, inaturalist_scientific_name: string, species_id: number): AnimalName =>
  ({entity_id, common_name, taxon_entity_id: null, taxon_common_name: null, inaturalist_scientific_name, species_id});

export const FIXTURE_NAMES: AnimalName[] = [
  name('SSA:0000900', 'Killer whale', 'Orcinus orca', 41521),
  name('SSA:0000002', 'Bigg’s killer whale', 'Orcinus orca rectipinnus', 41521),
  name('SSA:0000901', 'Humpback whale', 'Megaptera novaeangliae', 41444),
  name('SSA:0000904', 'Harbor seal', 'Phoca vitulina', 41695),
];
