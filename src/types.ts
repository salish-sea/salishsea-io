/**
 * The shapes the site reads and writes, written out by hand since Postgres stopped being
 * their source (salish-9uu.10): a day file's occurrence as the read-path build writes it
 * (scripts/read-path/derive/occurrences.sql, ported from Postgres's public.occurrences),
 * and a sighting as the write API takes it (api/sightings.ts). The vocabularies are the
 * ones checked in at data/reference/enums.tsv (decision 064).
 */

import type { GroupPart } from './behaviour.ts';

export type License = 'cc0' | 'cc-by' | 'cc-by-nc' | 'cc-by-sa' | 'cc-by-nd' | 'cc-by-nc-sa' | 'cc-by-nc-nd' | 'none';
export type TravelDirection = 'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';
export type IdentificationCertainty = 'possible' | 'probable' | 'certain';
/**
 * Whether anyone but its reporter agrees with what a sighting is shown as (decision 080).
 * Disputed is an iNaturalist observation whose identifications disagree.
 */
export type Confirmation = 'confirmed' | 'unconfirmed' | 'disputed';
export type Vitality = 'alive' | 'dead' | 'undetermined';

/** Who is signed in, as GET /api/me names their contributor (decision 065). */
export type Contributor = {id: number, name: string, picture: string | null, editor: boolean, orcid: string | null,
  /** The latest version of the terms of use they agreed to, or null (#739, src/terms.ts). */
  terms_version: number | null};

type LonLat = {lat: number; lon: number;};
export type OccurrencePhoto = {
  src: string;
  thumb: string | null;
  attribution: string | null;
  mimetype: string | null;
  license: License | null;
};
type Taxon = {
  scientific_name: string | null;
  vernacular_name: string | null;
  species_id: number | null;
  entity_id: string | null;
};
export type Occurrence = {
  id: string;
  url: string | null;
  attribution: string | null;
  body: string | null;
  accuracy: number | null;
  certainty: IdentificationCertainty | null;
  collection: string | null;
  confirmation: Confirmation;
  /** How many other people's identifications name another branch; null for a source without identifications (decision 080). */
  disagreements: number | null;
  /** Whether the animal was alive, from iNaturalist's annotation; null when no annotation counts, none made or all voted down (salish-1y8). */
  vitality: Vitality | null;
  contributor_id: number | null;
  /**
   * On a sighting reported here, the store's number for its current state, which changes
   * whenever the sighting does (decision 158). Absent from other sources' reports, and from
   * files built before it.
   */
  revision?: number;
  count: number | null;
  direction: TravelDirection | null;
  /**
   * The codes its text names as present: 'T65A5', 'J27s', one the reporter only says was
   * possibly there marked 'T65A?' (decision 054, 109); a bout's tags, likewise.
   */
  identifiers: string[] | null;
  /**
   * The codes its text says were absent: "T46s (-D)" makes it ['T46D'] (decision 109).
   * Empty for a bout; absent from a sighting the build hasn't seen yet.
   */
  absent?: string[];
  /**
   * What its text says the animals were doing, in the reporters' own words: 'milling',
   * 'spread out', 'hunting' (decision 116). A tag the reporter hedged ends in '?', as an
   * identifier does: 'foraging?' (decision 054). Absent from a sighting the build hasn't seen yet.
   */
  behaviour?: string[];
  /**
   * The part of a spread group its text puts at its position, when the text says so
   * ("leaders here"), else null (decision 116). Absent from a sighting the build hasn't seen yet.
   */
  group_part?: GroupPart | null;
  location: LonLat;
  observed_at: string;
  observed_from: LonLat | null;
  observed_until: string | null;
  observer: string | null;
  /**
   * The travel segment the build put this report in (decision 111): the id of the
   * segment's oldest report, the same on every report of the segment. Absent from a
   * sighting the build hasn't seen yet, and from a day file written before this.
   */
  segment?: string;
  /**
   * The id of the report this one follows on its track (decisions 111 and 134): the track's
   * line is drawn along these links. Under today's join rule it is the report before this one
   * in its segment, oldest first and then by id; under the branching rule it may be an
   * earlier report of another branch, or of another group. Bouts and relayed reports carry
   * it too. Absent on a track's first report, from a sighting the build hasn't seen yet, and
   * from a day file written before this, which is drawn in time order.
   */
  follows?: string;
  /** Where two branches meet at this sighting (decision 134): the id of the second report it follows. Written by the branching rule only. */
  meets?: string;
  /**
   * How the animals got here from the sighting before this one, when the straight line
   * between the two crosses land (decision 113): the route by sea, `[lon, lat]` from that
   * sighting to this one, both ends included. That sighting is the nearest one back along
   * `follows`, past any bout or relayed report (decision 134). The build writes it only for
   * such a leg; absent for a straight leg, for a segment's first report, and from a sighting
   * the build hasn't seen yet.
   */
  leg?: [number, number][];
  /** The same from the nearest sighting back along `meets` (decision 134). */
  meet_leg?: [number, number][];
  /**
   * There is no line from the sighting before this one (decision 126): a bout between the two
   * says the animals were in its range, and the route by sea, or the straight line, does not
   * pass through that range, so the track's line is in two pieces here. An absent `leg` means a
   * straight hop, so a gap needs its own mark. Written by the build; absent on a bout and on a
   * sighting the build hasn't seen yet.
   */
  gap?: true;
  /**
   * How far the animals may have been from this report's point, in metres, when the report
   * is an area and not a point (decision 126): an Orcasound bout is, by its hydrophone's
   * hearing range. A track's line runs through its sightings, not through areas. Written
   * by the build (src/segments.ts, `areaRadiusM`); absent for a sighting, and from a day
   * file written before this, whose reports are all points.
   */
  area_m?: number;
  /**
   * The slug of the Orcasound hydrophone this report only relays (decision 128): its text says
   * the animals were heard on that hydrophone and not seen, and gives no position or direction
   * of its own, so its point is where a person guessed they were. It stays in its track, which
   * counts it, but the track's line runs through the other sightings as if it were not there.
   * Written by the build (src/relayed.ts, `relaysHydrophone`); absent for any other report,
   * and from a day file written before this.
   */
  relays?: string;
  /**
   * A track's tie at its end, on the area report that ends it (decision 126, `tieAreas` in
   * src/segments.ts says which): the route by sea, `[lon, lat]`, from the track's last
   * sighting to the nearest point of the edge of this report's range. Both ends included; the
   * end at the range's edge is in water. Written by the build only where the sighting is
   * outside the range, and the track has two sightings.
   */
  tie?: [number, number][];
  /** The same at a track's start, on the area report that begins it: from a point of the edge of its range to the track's first sighting. */
  tie_start?: [number, number][];
  /**
   * The water region its point is in, as a card says it ("Haro Strait", "off Vancouver
   * Island"), named by the read-path build from the basemap's regions (salish-fwyt.2).
   * Null where no region is; absent from a sighting the build hasn't seen yet.
   */
  place?: string | null;
  /**
   * The name reporters use nearest its point, in that region, as a card writes it after
   * "off" ("Lime Kiln Point", "Mukilteo"), named by the build from data/reference/landmarks.tsv
   * (decision 100). Null where none is within 5 km or there is no place; absent likewise.
   */
  landmark?: string | null;
  /**
   * What people said on an iNaturalist observation, as its card shows it (decision 107):
   * each comment, and each identification with a remark, oldest first. Empty for every
   * other source; absent from a sighting the build hasn't seen yet.
   */
  activity?: ActivityEntry[];
  /** How many people identified an iNaturalist observation as each taxon, most first (decision 107). */
  identified_as?: IdentifiedAs[];
  organization: string | null;
  organization_url: string | null;
  photos: OccurrencePhoto[];
  provider: string | null;
  provider_slug: string | null;
  source_url: string | null;
  taxon: Taxon;
} & {
  observed_at_ms: number;
} & SegmentPlacement;

/**
 * Where an occurrence sits in its travel segment, set by
 * {@link placeInSegment} and read by the style.
 *
 * It is not part of the record. A sighting has no intrinsic "last": the same
 * occurrence is a segment head on a day's map and a mid-track point once the
 * next sighting arrives.
 *
 * The head is the LAST point, not the first — the most recent place the animal
 * was, which is what a reader is looking for and what the label speaks for.
 */
export type SegmentPlacement = {
  isFirst?: true;
  isLast?: true;
  /** On a head whose track's tie ends elsewhere than at the report: where the head is drawn, the tie's end. */
  headAt?: [number, number];
  /** Occurrences in the segment. 1 for a singleton, which is a segment of one. */
  segmentLength?: number;
  /** Identifiers pooled across the whole segment, deduplicated and sorted. */
  segmentIdentifiers?: string[];
  /** The identity line for the whole track — see `labelForSegment`. */
  segmentIdentity?: string;
  /** First sighting to last, in hours. 0 for a singleton. */
  segmentSpanHours?: number;
  /** The segment has no sighting: every report is a bout or relays what a hydrophone heard (decisions 126, 128). */
  segmentHeardOnly?: boolean;
};


/**
 * A sighting as the form saves it and the write API takes it (PUT /api/sightings/<id>,
 * decision 065). Named for the Postgres function it was first written for.
 */
export type UpsertObservationArgs = {
  id: string;
  body: string;
  count: number | null;
  direction: TravelDirection | null;
  entity_id: string;
  location: LonLat;
  observed_at: string;
  observed_from: LonLat | null;
  photos: OccurrencePhoto[];
  url: string;
  /** How far the animal may have been from `location`, in metres; null when the author didn't say (decision 077). */
  accuracy: number | null;
  /** The version of the terms of use the contributor agrees to with this save, if they haven't yet (#739). */
  agree_terms?: number;
};

/** A comment, or an identification with a remark, on an iNaturalist observation (decision 107). */
export interface ActivityEntry {
  kind: 'comment' | 'identification';
  /** iNaturalist's id for the comment or the identification. */
  id: number;
  /** When it was written, as an ISO 8601 instant. */
  at: string;
  /** Its author as iNaturalist credits them: their display name, else their login. */
  author: string;
  by_observer: boolean;
  /** The taxon an identification names; null for a comment. */
  taxon: string | null;
  body: string;
}

/** The people who identified an observation as one taxon. */
export interface IdentifiedAs {
  taxon: string;
  people: number;
}

/**
 * A Pacific day's Orcasound detections as the build publishes them, one file for each day
 * that has any: `stretches/<YYYY-MM-DD>.json` (decision 125, salish-fizm.4). It sits beside
 * `days/` rather than in it because the day file is a list of occurrences and a detection is
 * not one (122, 125). A day with no detections has no file, and reads as an empty list of
 * stretches (src/read-path.ts's fetchDayStretches).
 *
 * Conventions are the day file's, so the browser reads both alike:
 * - Times are ISO 8601 strings in UTC with a +00:00 offset, as an occurrence's `observed_at` is,
 *   and a day is the Pacific calendar day, which a stretch never crosses (it is cut at
 *   midnight). The one departure is `DetectionTick`'s time, in epoch seconds, because
 *   that is the only list that can run to hundreds of entries a day (812 on 2026-11-19)
 *   and a string of 29 characters is most of what each would weigh.
 * - Ids are the ones the rest of the site uses: a hydrophone is orcasite's feed id
 *   (`feed_…`, the id `build.detections` carries), and a taxon or species
 *   is a register entity id (`SSA:0000900`). A detection has no id here: nothing links to
 *   one, and a stretch is named by a hydrophone, a species and a time (125).
 * - Rejected detections are not in the file at all (122): they count for nothing.
 */
export type StretchDay = {
  /** Every hydrophone that has a detection on the day, sorted by name, then id. */
  hydrophones: StretchHydrophone[];
  /** Sorted by `started_at`, then hydrophone, then species. */
  stretches: Stretch[];
  /**
   * The species of each taxon a detection has on the day, taxon entity id to species entity
   * id, so the browser needs no register: `SSA:0000010` (Southern Resident) and
   * `SSA:0000002` (Bigg's) both map to the killer whale `SSA:0000900`; a taxon that is a
   * species maps to itself; `SSA:0000934` (Cetacea) maps to itself, the "species" a
   * detection of only a whale has, which belongs to no stretch of a species.
   */
  species: Record<string, string>;
};

export type StretchHydrophone = {
  /** orcasite's feed id. */
  id: string;
  /** Its slug in data/reference/hydrophones.tsv, which the site's links to it use (live.orcasound.net/listen/<slug>). */
  slug: string;
  name: string;
  location: LonLat;
  /** How far it can hear, in metres (data/reference/hydrophones.tsv, decision 077). */
  hearing_range_m: number;
  /**
   * The ids of the other hydrophones in this file whose hearing range overlaps this one's:
   * those whose distance from it by sea (src/sea-distance.ts, on the build's water mask, so
   * land between them counts) is less than the sum of their ranges. Only hydrophones that have
   * detections on the day are in the file, so one that heard nothing is not named: it has no
   * strip to draw. Sorted by id.
   */
  overlaps: string[];
  /**
   * Every detection at it that day, oldest first, for the card's 24-hour strip. Kept to a
   * tuple, since this is the one list that is long.
   */
  detections: DetectionTick[];
};

/**
 * One detection: when (UNIX epoch seconds, whole, as the bounds of a stretch are), its taxon as
 * decision 122 settles it (a register entity id, the detector's claim until someone's answer or
 * a confirmed bout settles it), whether that is confirmed (1) or not (0), and the index into
 * `StretchDay.stretches` of the stretch it belongs to or, for a detection of only a whale, was
 * counted on, so the browser never has to find the nearest stretch itself. Its species is
 * `StretchDay.species[taxon]`.
 */
export type DetectionTick = [at: number, taxon: string, confirmed: 0 | 1, stretch: number];

/**
 * One species' detections at one hydrophone, broken wherever two are more than 30 minutes
 * apart and cut at midnight Pacific (125). Its species is the killer whale for a Southern
 * Resident, a Bigg's and a killer whale of no stated ecotype alike; a detection of only a
 * whale (Cetacea) has no species, so it is counted on the nearest species' stretch within 30
 * minutes (`whale_only`), and those with none that near form stretches of their own, whose
 * species is Cetacea.
 */
export type Stretch = {
  hydrophone: string;
  /** A register entity id: `SSA:0000900`, `SSA:0000901`, … or `SSA:0000934` (Cetacea) for a whale-only stretch. */
  species: string;
  /**
   * The first and the last detection of this species in it, not those counted in `whale_only`,
   * to the whole second (so a tick of the stretch is never outside them).
   */
  started_at: string;
  ended_at: string;
  /** How many detections it has, and how many of them are confirmed (80, 122). */
  detections: number;
  confirmed: number;
  /**
   * How many of its detections have each taxon, and how many of those are confirmed: the
   * ecotypes under a killer whale's species. Their `detections` add up to `detections`.
   */
  taxa: Record<string, {detections: number, confirmed: number}>;
  /**
   * The detections whose taxon is only a whale (Cetacea) counted here because this is the nearest
   * species' stretch at the hydrophone within 30 minutes (inside it counts as nearest), and how
   * many of those are confirmed. All of them, whoever made them: a listener's, a detector's,
   * or a moderator's answer of "whale". Not part of `detections`. Each is counted on one stretch only.
   * Always 0 on a whale-only stretch.
   */
  whale_only: {detections: number, confirmed: number};
};

/** What the day in brief can say is news about (decision 138). */
export type BriefKind = 'species' | 'ecotype' | 'community' | 'pod' | 'matriline';

/** What a month's brief file says of each entity named in its month. */
export type BriefThing = {
  kind: BriefKind,
  /** The register's name: a species' common name ("Humpback whale"), "Bigg's", "J pod", "T90s". */
  label: string,
  /** The other things it is part of, nearest first: a pod's community, ecotype and species. */
  under: string[],
};

/**
 * One month's file, `brief/<YYYY-MM>.json`, written by the build (scripts/read-path/brief.ts,
 * decision 138): for each Pacific day, what its reports name, and for each region the whole
 * days since each was last reported inside the region's box.
 */
export type BriefMonth = {
  /** Each entity named this month, by register id. */
  things: Record<string, BriefThing>,
  days: Record<string, {
    /** For each entity named that day, the ids of the reports that name it. */
    reports: Record<string, string[]>,
    /**
     * For each region, each entity named inside its box that day, and the whole days since
     * it was last named there; null when the build holds no earlier report of it there.
     */
    gaps: Record<string, Record<string, number | null>>,
  }>,
};
