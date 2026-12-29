/**
 * iNaturalist ingest — functional core (epic salishsea-io-89d.2 / decision 011).
 *
 * Pure, runtime-agnostic transforms over iNaturalist's v2 `/observations` and
 * `/taxa` JSON. No I/O, no DB, no Node APIs, so vitest exercises it directly. All effects (fetch, paginate, retry,
 * persist, log) live in the imperative shell; everything here is data-in,
 * data-out and exhaustively unit-tested.
 *
 * Boundary discipline (decision 008): this validates and translates *upstream*
 * iNaturalist records into our normalized shape. Upstream field semantics stop
 * here.
 *
 * The two hard parts of iNat ingest (decision 011) both reduce to pure helpers
 * this module owns; the loops/effects around them are the shell's job:
 *
 *   1. Pagination completeness — the shell sweeps the window by ASCENDING id
 *      (id-keyset/cursor pagination, decision 018), not by page number. A fetch is
 *      COMPLETE once a TERMINAL page returns fewer than `per_page` rows: iNat
 *      returns exactly `per_page` rows for every page but the last, so a short (or
 *      empty) page cannot be followed by more. `isTerminalPage` is that stop
 *      signal; `isPaginationComplete` is the post-hoc invariant (every page but the
 *      last full, the last terminal). An empty first page is terminal — an
 *      authoritative empty window. `total_results` is no longer load-bearing:
 *      immutable ids give a consistent forward snapshot even as the live window
 *      mutates mid-sweep. Any missing/failed page → not complete → write nothing.
 *
 *   2. Taxon-ancestor closure — `referencedTaxonIds` extracts the taxon ids an
 *      observation batch needs (self + ancestors); `missingTaxonIds` diffs that
 *      against what's already stored; `parseInatTaxa` + `referencedTaxonIdsFromTaxa`
 *      let the shell expand newly-fetched taxa and recompute the still-missing set.
 *      The shell loops fetch → recompute until the set is empty (closure), all
 *      BEFORE opening the persist transaction. A taxon-API failure counts against
 *      fetch-completeness (shell aborts, writes nothing).
 *
 * Persist-time resolutions Postgres's ingest kept in SQL (decision 011; its persist.ts
 * retired with Postgres, salish-9uu.11):
 *   - provider_id     — column DEFAULT (3 = iNaturalist).
 *   - collection_id   — column DEFAULT (8 = iNaturalist).
 *   - contributor_id  — inaturalist.mint_contributor(login, orcid), a DB upsert
 *                       against public.contributors (a relational lookup, not a
 *                       transform, exactly like maplify.resolve_collection).
 */

import { z } from 'zod';
import { acartiaExtent, extentContains, salishSeaExtent } from '../../src/extents.ts';

/**
 * The fetch bbox — central California to northern BC, the same extent the Maplify
 * fetch uses, and the southern end of the Southern Resident range (decision 036:
 * the width is what holds the Residents on their winter coast run). The shell
 * passes it to the query.
 *
 * It was called `SALISH_SEA_BBOX` until decision 044, which is not what it is and
 * had already misled decision 036's first draft. The box itself is `acartiaExtent`
 * in [src/extents.ts](../../src/extents.ts) — one definition, shared with Maplify —
 * and this is only its corner-named projection for iNat's query parameters.
 */
const [FETCH_SW_LNG, FETCH_SW_LAT, FETCH_NE_LNG, FETCH_NE_LAT] = acartiaExtent;
export const FETCH_BBOX = {
    swLng: FETCH_SW_LNG, swLat: FETCH_SW_LAT, neLng: FETCH_NE_LNG, neLat: FETCH_NE_LAT,
} as const;

/** iNaturalist's taxon for Cetacea, the infraorder of whales, dolphins and porpoises. */
export const INAT_CETACEA_TAXON_ID = 152871;

/** In-scope root taxa: Cetacea, Phocoidea (pinnipeds), Lutrinae (otters). */
export const INAT_ROOT_TAXON_IDS: readonly number[] = [INAT_CETACEA_TAXON_ID, 372843, 526556];

/** iNat page-based pagination page size; also its per-page cap. */
export const PER_PAGE = 200;

/** public.license enum values (introspected 2026-07-05). */
export const LICENSE_CODES = [
    'cc0', 'cc-by', 'cc-by-nc', 'cc-by-sa', 'cc-by-nd', 'cc-by-nc-sa', 'cc-by-nc-nd', 'none',
] as const;

/** inaturalist.rank enum values (introspected 2026-07-05). */
export const TAXON_RANKS = [
    'infrahybrid', 'form', 'variety', 'subspecies', 'hybrid', 'species', 'complex',
    'subsection', 'section', 'subgenus', 'genushybrid', 'genus', 'subtribe', 'tribe',
    'supertribe', 'subfamily', 'family', 'epifamily', 'superfamily', 'zoosubsection',
    'zoosection', 'parvorder', 'infraorder', 'suborder', 'order', 'superorder',
    'subterclass', 'infraclass', 'subclass', 'class', 'superclass', 'subphylum',
    'phylum', 'kingdom', 'stateofmatter',
] as const;

/** '' or absent → null; otherwise the value validated against the license enum. */
const licenseSchema = z.preprocess(
    (v) => (v === '' || v == null ? null : v),
    z.enum(LICENSE_CODES).nullable(),
);

const blankToNull = (s: string | null | undefined): string | null => {
    const t = s?.trim();
    return t ? t : null;
};

// --------------------------------------------------------------------------
// Upstream schemas. Strict enough that a malformed record fails the WHOLE
// response (see parseInatResponse) rather than being silently dropped — a
// dropped record would otherwise become a reconcile delete-candidate, risking
// data loss on a transient upstream glitch (same rationale as Maplify).
// --------------------------------------------------------------------------

const InatPhotoSchema = z.object({
    id: z.number().int(),
    attribution: z.string(),
    hidden: z.boolean(),
    license_code: licenseSchema,
    // iNaturalist returns null dimensions for some early photos (first seen on a
    // 2013 observation during the history backfill, decision 041). The columns
    // have always been nullable; only this schema insisted otherwise.
    original_dimensions: z.object({ height: z.number().int().nullable(), width: z.number().int().nullable() }),
    url: z.string(),
});

const InatObservationPhotoSchema = z.object({
    id: z.number().int(),
    position: z.number().int(),
    photo: InatPhotoSchema,
});

const InatGeojsonSchema = z.object({
    // GeoJSON Point: [lon, lat]. Tuple (not array) so the two coords narrow to
    // `number` under noUncheckedIndexedAccess.
    coordinates: z.tuple([z.number(), z.number()]),
});

const InatUserSchema = z.object({
    id: z.number().int(),
    login: z.string(),
    name: z.string().nullish(),
    orcid: z.string().nullish(),
});

const InatTaxonRefSchema = z.object({
    id: z.number().int(),
    // ancestor_ids is the full root→self chain and INCLUDES self as the last
    // element (verified against live data 2026-07-05).
    ancestor_ids: z.array(z.number().int()),
});

// Who wrote an identification or a comment. Nullable: the schema checks a whole page at
// once, so a strict author would let one entry from a deleted account refuse the page,
// and the backfill would meet that page on every run (as null photo dimensions once
// stopped the history backfill, decision 041).
const InatAuthorSchema = z.object({
    id: z.number().int(), login: z.string(), name: z.string().nullish(), orcid: z.string().nullish(),
}).nullish();

// One identification of an observation: who said which taxon, when, whether it is still
// theirs, and what they wrote with it (decision 075; rights-policy §5.5). REQUIRED on the
// observation, never defaulted to empty: every observation with a taxon has at least one,
// so an absent list means the field selection drifted, and "nobody identified it" would
// be written on no evidence. iNaturalist's `category` (its standing against the
// community taxon, a derived value 075 doesn't adopt) is not asked for.
const InatIdentificationSchema = z.object({
    id: z.number().int(),
    body: z.string().nullish(),
    created_at: z.string(),
    current: z.boolean(),
    own_observation: z.boolean(),
    // null when the identification agrees with, or precedes, what the observation said
    disagreement: z.boolean().nullable(),
    hidden: z.boolean(),
    // whether the identifier took the computer-vision suggestion
    vision: z.boolean(),
    user: InatAuthorSchema,
    taxon: z.object({id: z.number().int()}),
});

// A comment on an observation, by anyone (rights-policy §5.5). REQUIRED, for the same
// reason as identifications, though an empty list is ordinary here.
const InatCommentSchema = z.object({
    id: z.number().int(),
    // nullish: a hidden comment may come without its text, and must not refuse the page
    body: z.string().nullish(),
    created_at: z.string(),
    hidden: z.boolean(),
    user: InatAuthorSchema,
});

// One person's answer to one of iNaturalist's data-quality questions about an observation
// (is the organism wild, does the location seem accurate, ...): `metric` names the
// question. REQUIRED, like identifications: an empty list is ordinary, an absent one means
// the field selection drifted, and decision 081 hides an observation by these votes.
const InatQualityMetricSchema = z.object({
    id: z.number().int(),
    metric: z.string(),
    agree: z.boolean(),
});

// An annotation: an answer to one of iNaturalist's controlled questions, such as "Alive or
// Dead" (attribute 17: Alive 18, Dead 19, Cannot Be Determined 20), with the net score of
// the votes on it (salish-1y8). OPTIONAL, unlike the quality metrics: iNaturalist leaves the
// field out of an observation nobody has annotated, so absent is read as none.
const InatAnnotationSchema = z.object({
    uuid: z.string(),
    controlled_attribute_id: z.number().int(),
    controlled_value_id: z.number().int(),
    vote_score: z.number().int(),
});

export const InatObservationSchema = z.object({
    id: z.number().int(),
    description: z.string().nullish(),
    geojson: InatGeojsonSchema,
    license_code: licenseSchema,
    // NULLABLE, not required: a record with time_observed_at === null is VALID
    // upstream but out of scope for us — parseInatResponse SKIPS it (mirrors the
    // live `WHERE time_observed_at IS NOT NULL`). It is not a malformed record.
    time_observed_at: z.string().nullish(),
    uri: z.string(),
    public_positional_accuracy: z.number().int().nullish(),
    updated_at: z.string(),
    observation_photos: z.array(InatObservationPhotoSchema),
    taxon: InatTaxonRefSchema,
    user: InatUserSchema,
    identifications: z.array(InatIdentificationSchema),
    comments: z.array(InatCommentSchema),
    quality_metrics: z.array(InatQualityMetricSchema),
    // Absent, not empty, on an observation nobody has annotated, at least among older ones:
    // requiring it failed every page holding one (heartbeat issue #750).
    annotations: z.array(InatAnnotationSchema).optional(),
});

export const InatResponseSchema = z.object({
    // Live API returns these as genuine ints (NOT strings, unlike Maplify's
    // `count`). total_results drives pagination completeness.
    total_results: z.number().int(),
    page: z.number().int().nullish(),
    per_page: z.number().int().nullish(),
    results: z.array(InatObservationSchema),
});

export const InatTaxonSchema = z.object({
    id: z.number().int(),
    ancestor_ids: z.array(z.number().int()),
    parent_id: z.number().int().nullish(),
    rank: z.enum(TAXON_RANKS),
    name: z.string(),
    preferred_common_name: z.string().nullish(),
    // REQUIRED, not defaulted. The shell asks for is_active explicitly and every
    // taxon carries it (verified against 30 live records 2026-08-29), so its
    // absence means the field selection drifted — and defaulting to `true` would
    // write "active" into the mirror on no evidence, the silent drift migration
    // 20260828000000 exists to end. A parse failure is loud and the next cron retries.
    is_active: z.boolean(),
    // Null for an active taxon; an array (usually of one) for a retired one.
    current_synonymous_taxon_ids: z.array(z.number().int()).nullish(),
});

export const InatTaxaResponseSchema = z.object({
    results: z.array(InatTaxonSchema),
});

// --------------------------------------------------------------------------
// Normalized shapes — map 1:1 to the columns the shell persists.
// --------------------------------------------------------------------------

/** One normalized photo, child of an observation. */
export type NormalizedPhoto = {
    readonly id: number;
    readonly seq: number;
    readonly attribution: string;
    readonly hidden: boolean;
    readonly license: (typeof LICENSE_CODES)[number] | null;
    readonly height: number | null;
    readonly width: number | null;
    readonly url: string;
};

/** One normalized identification, child of an observation (decision 075). */
export type NormalizedIdentification = {
    readonly id: number;
    /** null, with login, when iNaturalist names no author (a deleted account). */
    readonly userId: number | null;
    readonly login: string | null;
    /** The display name the person gave iNaturalist; null when they gave none. */
    readonly name: string | null;
    readonly orcid: string | null;
    readonly taxonId: number;
    /** ISO8601 with offset, verbatim from created_at. */
    readonly createdAt: string;
    readonly current: boolean;
    readonly ownObservation: boolean;
    readonly disagreement: boolean | null;
    readonly hidden: boolean;
    readonly vision: boolean;
    /** What the identifier wrote with it; null when blank, or hidden by iNaturalist's moderators. */
    readonly body: string | null;
};

/** One normalized comment, child of an observation. */
export type NormalizedComment = {
    readonly id: number;
    /** null, with login, when iNaturalist names no author (a deleted account). */
    readonly userId: number | null;
    readonly login: string | null;
    /** The display name the person gave iNaturalist; null when they gave none. */
    readonly name: string | null;
    readonly orcid: string | null;
    /** null when hidden by iNaturalist's moderators: we keep that the comment existed, not what it said. */
    readonly body: string | null;
    /** ISO8601 with offset, verbatim from created_at. */
    readonly createdAt: string;
    readonly hidden: boolean;
};

/** One normalized observation; photos and identifications travel with their parent. */
export type NormalizedObservation = {
    readonly id: number;
    readonly description: string | null;
    readonly lon: number;
    readonly lat: number;
    /** ISO8601 with offset, verbatim from time_observed_at (cast to timestamptz at persist). */
    readonly observedAt: string;
    readonly licenseCode: (typeof LICENSE_CODES)[number] | null;
    readonly uri: string;
    readonly login: string;
    /** The display name the person gave iNaturalist; null when they gave none. */
    readonly name: string | null;
    readonly orcid: string | null;
    readonly taxonId: number;
    /** Full root→self ancestor chain, for taxon-closure resolution. */
    readonly ancestorIds: readonly number[];
    readonly publicPositionalAccuracy: number | null;
    /** ISO8601 with offset, verbatim from updated_at (cast to timestamp at persist). */
    readonly updatedAt: string;
    readonly photos: readonly NormalizedPhoto[];
    readonly identifications: readonly NormalizedIdentification[];
    readonly comments: readonly NormalizedComment[];
    /** Every vote on iNaturalist's data-quality questions, by id. */
    readonly qualityMetrics: readonly {readonly id: number, readonly metric: string, readonly agree: boolean}[];
    /** Every annotation, as iNaturalist states it: the question, the answer, the votes' net score. */
    readonly annotations: readonly NormalizedAnnotation[];
};

export type NormalizedAnnotation = {
    readonly uuid: string, readonly attribute: number, readonly value: number, readonly voteScore: number,
};

/** One normalized taxon row (the taxa closure the shell resolves before persist). */
export type NormalizedTaxon = {
    readonly id: number;
    readonly parentId: number | null;
    readonly scientificName: string;
    readonly vernacularName: string | null;
    readonly rank: (typeof TAXON_RANKS)[number];
    /** Full root→self ancestor chain; lets the shell expand the closure. */
    readonly ancestorIds: readonly number[];
    /** iNaturalist `is_active`: false once the taxon has been retired. */
    readonly isActive: boolean;
    /**
     * The taxon that supersedes a retired one, or null. Never set for an active
     * taxon (`inaturalist.taxa` CHECKs that), and null when iNaturalist named
     * several — see normalizeTaxon.
     */
    readonly currentTaxonId: number | null;
};

function normalizePhoto(p: z.infer<typeof InatObservationPhotoSchema>): NormalizedPhoto {
    return {
        id: p.photo.id,
        seq: p.position,
        attribution: p.photo.attribution,
        hidden: p.photo.hidden,
        license: p.photo.license_code,
        height: p.photo.original_dimensions.height,
        width: p.photo.original_dimensions.width,
        url: p.photo.url,
    };
}

/** Normalize one validated observation. Precondition: time_observed_at is present. */
export function normalizeObservation(
    r: z.infer<typeof InatObservationSchema>,
    observedAt: string,
): NormalizedObservation {
    return {
        id: r.id,
        description: blankToNull(r.description),
        lon: r.geojson.coordinates[0],
        lat: r.geojson.coordinates[1],
        observedAt,
        licenseCode: r.license_code,
        uri: r.uri,
        login: r.user.login,
        name: blankToNull(r.user.name),
        orcid: blankToNull(r.user.orcid),
        taxonId: r.taxon.id,
        ancestorIds: r.taxon.ancestor_ids,
        publicPositionalAccuracy: r.public_positional_accuracy ?? null,
        updatedAt: r.updated_at,
        photos: r.observation_photos.map(normalizePhoto),
        identifications: r.identifications.map(i => ({
            id: i.id, userId: i.user?.id ?? null, login: i.user?.login ?? null, name: blankToNull(i.user?.name),
            orcid: blankToNull(i.user?.orcid),
            taxonId: i.taxon.id, createdAt: i.created_at, current: i.current,
            ownObservation: i.own_observation, disagreement: i.disagreement, hidden: i.hidden,
            vision: i.vision, body: i.hidden ? null : blankToNull(i.body),
        })),
        comments: r.comments.map(c => ({
            id: c.id, userId: c.user?.id ?? null, login: c.user?.login ?? null, name: blankToNull(c.user?.name),
            orcid: blankToNull(c.user?.orcid),
            body: c.hidden ? null : blankToNull(c.body), createdAt: c.created_at, hidden: c.hidden,
        })),
        qualityMetrics: r.quality_metrics.map(q => ({id: q.id, metric: q.metric, agree: q.agree})),
        annotations: (r.annotations ?? []).map(a => ({
            uuid: a.uuid, attribute: a.controlled_attribute_id, value: a.controlled_value_id, voteScore: a.vote_score,
        })),
    };
}

/**
 * Normalize one validated taxon. Pure.
 *
 * A replacement is recorded only when iNaturalist named exactly one. Several means
 * it SPLIT the taxon, and choosing among them would be a guess about which animal
 * was seen; the row stays inactive with no replacement, visible to anyone looking
 * for retirements nobody could repoint. The read-path build's rolling taxa refresh
 * (read-path/ingest-inaturalist.ts) applies it to rows this ingest never revisits.
 */
export function normalizeTaxon(t: z.infer<typeof InatTaxonSchema>): NormalizedTaxon {
    const replacements = t.current_synonymous_taxon_ids ?? [];
    return {
        id: t.id,
        parentId: t.parent_id ?? null,
        scientificName: t.name,
        vernacularName: blankToNull(t.preferred_common_name),
        rank: t.rank,
        ancestorIds: t.ancestor_ids,
        isActive: t.is_active,
        // Guarded on is_active as well as on the list, because
        // `taxa_replacement_implies_inactive` rejects a replacement on an active
        // taxon: an upstream row that is active AND names a synonym would otherwise
        // abort the whole persist transaction rather than just being ignored.
        currentTaxonId: !t.is_active && replacements.length === 1 ? replacements[0]! : null,
    };
}

export type InatParseResult =
    | {
          readonly ok: true;
          readonly observations: readonly NormalizedObservation[];
          /** iNat's reported total; informational only under id-keyset pagination (decision 018). */
          readonly totalResults: number;
          /** Raw page result count BEFORE null-time skipping — drives terminal-page detection. */
          readonly recordCount: number;
          /**
           * Max raw observation id on the page (the next `id_above` cursor), or null
           * for an empty page. Computed over RAW results so the cursor still advances
           * past out-of-scope null-time records the shell skips.
           */
          readonly maxId: number | null;
      }
    | { readonly ok: false; readonly error: string };

/** iNaturalist's genus *Orcinus*: the taxon every killer whale record sits under. */
export const ORCINUS_TAXON_ID = 41520;

/**
 * Whether an observation is a killer whale of any kind. Pure.
 *
 * Reads the record's own ancestry, which iNaturalist ships with every observation,
 * so it is exact where Maplify's `isKillerWhale` has to read the shape of a name:
 * the genus catches `Orcinus orca` and all three subspecies (`ater`, `orca`,
 * `rectipinnus`) without naming them, and a new one would be caught the day it is
 * coined. `ancestorIds` is root→self — upstream's `ancestor_ids` ends with the
 * observation's own taxon — so `includes` alone already catches a record filed at
 * the genus. The `taxonId` check is the cheap guard for the one shape that would
 * otherwise slip: an ancestry that arrives without self in it.
 *
 * A record filed under a RETIRED taxon is judged by the ancestry upstream shipped
 * with it, not by its replacement's. That is the [032](docs/decisions/032-retired-taxa-resolved-on-read.md)
 * posture — a stored id records what was claimed — and it is safe here because no
 * taxon in the mirror retires INTO Orcinus: the genus and all four descendants are
 * active, so a retirement could only move a record between orca taxa, never across
 * the boundary this predicate draws.
 */
export function isKillerWhale(o: NormalizedObservation): boolean {
    return o.taxonId === ORCINUS_TAXON_ID || o.ancestorIds.includes(ORCINUS_TAXON_ID);
}

/**
 * Whether an observation is in ingest scope. Pure.
 *
 * Decision 036's rule, extended to iNaturalist by [044](docs/decisions/044-inat-ingest-scope.md):
 * killer whales are kept from the whole fetch box — the Southern Resident range,
 * which is why the box reaches central California — and everything else only inside
 * `salishSeaExtent`. The map's Salish Sea region is another shape: the
 * outline of the sea's watershed, which reaches further inland and less far out to sea (decision 022).
 *
 * The fetch box does not narrow. Asking iNaturalist a narrower question would drop
 * the Californian orcas the width is there to hold, and it would make the ingest's
 * scope a property of a URL rather than of a predicate we can test.
 */
export function isIngestable(o: NormalizedObservation): boolean {
    return extentContains(salishSeaExtent, o.lon, o.lat) || isKillerWhale(o);
}

/**
 * Whether an upstream `time_observed_at` is the Unix epoch to the second.
 *
 * An observation dated to exactly 1970-01-01T00:00:00Z is not an observation
 * made at that instant; it is a missing date that a client stringified before
 * sending. iNaturalist keeps the observer's own words in `observed_on_string`,
 * and for the one record we hold that is `'Wed Dec 31 1969 16:00:00 GMT -0800
 * (PST)'` — `new Date(0).toString()` in Pacific time, submitted with a July 2026
 * photograph of an elephant seal at Pescadero. iNat believes the date and serves
 * it as observed (research grade, unflagged), so the artifact arrives as a value
 * rather than as the `null` the skip below already handles.
 *
 * Testing the INSTANT rather than the rendered local date catches every time
 * zone's rendering of the same zero: west of Greenwich it reads 1969-12-31, east
 * of it 1970-01-01, and both parse to 0.
 *
 * The cut is equality, deliberately, and not a plausibility floor. A floor would
 * have to guess where real history stops, and it would silently drop a genuine
 * scanned photograph of Namu or Moby Doll — the 1960s captures are exactly the
 * pre-epoch records someone might one day upload. Equality can only ever drop a
 * record dated to the one second that is indistinguishable from the artifact.
 */
export function isEpochZeroObservedAt(observedAt: string): boolean {
    return Date.parse(observedAt) === 0;
}

/**
 * Validate and normalize ONE page of an iNat `/observations` response.
 *
 * Returns ok:false if the envelope or ANY record is malformed — the shell then
 * treats the fetch as not-complete and aborts (writes nothing), never reconciling
 * against a partially-trusted response (decision 011).
 *
 * Out-of-scope records are SKIPPED (not persisted) but still count toward
 * `recordCount`, because `total_results` counts them too — the completeness sum
 * must reconcile against the raw page size. Two rules drop a record here, and both
 * are pure predicates rather than clauses in this loop:
 *   - it has no date — `time_observed_at === null` OR the epoch-zero artifact
 *     below: one rule, two spellings of the same absence (decision 043);
 *   - it fails `isIngestable` — outside the Salish Sea and not a killer whale
 *     (decision 044).
 * Normalizing before the scope test is deliberate: `isIngestable` reads our own
 * normalized shape, so the predicate and its tests never touch upstream JSON.
 */
export function parseInatResponse(raw: unknown, {scoped = true}: {readonly scoped?: boolean} = {}): InatParseResult {
    const parsed = InatResponseSchema.safeParse(raw);
    if (!parsed.success) {
        return { ok: false, error: z.prettifyError(parsed.error) };
    }
    const observations: NormalizedObservation[] = [];
    for (const r of parsed.data.results) {
        const observedAt = r.time_observed_at;
        if (observedAt == null) continue; // out of scope; skip (mirrors live SQL)
        if (isEpochZeroObservedAt(observedAt)) continue; // a missing date wearing a timestamp
        const o = normalizeObservation(r, observedAt);
        // Outside the Salish Sea and not a killer whale (044). The read-path build's mirror
        // keeps these (`scoped: false`), since scope is its derivation's call (decision 061,
        // salish-xv35.8); an undated record stays out either way, since it isn't one.
        if (scoped && !isIngestable(o)) continue;
        observations.push(o);
    }
    const maxId = parsed.data.results.reduce<number | null>(
        (m, r) => (m == null || r.id > m ? r.id : m),
        null,
    );
    return {
        ok: true,
        observations,
        totalResults: parsed.data.total_results,
        recordCount: parsed.data.results.length,
        maxId,
    };
}

export type InatTaxaParseResult =
    | { readonly ok: true; readonly taxa: readonly NormalizedTaxon[] }
    | { readonly ok: false; readonly error: string };

/** Validate and normalize an iNat `/taxa` response. Malformed → ok:false. */
export function parseInatTaxa(raw: unknown): InatTaxaParseResult {
    const parsed = InatTaxaResponseSchema.safeParse(raw);
    if (!parsed.success) {
        return { ok: false, error: z.prettifyError(parsed.error) };
    }
    return { ok: true, taxa: parsed.data.results.map(normalizeTaxon) };
}

// --------------------------------------------------------------------------
// Taxon-ancestor closure (pure diffs). The shell drives the fetch loop.
// --------------------------------------------------------------------------

/**
 * Every taxon id an observation batch depends on: each observation's taxon plus
 * its full ancestor chain. Sorted & deduped. The observations' `ancestor_ids`
 * already include self, but taxonId is unioned in defensively.
 */
export function referencedTaxonIds(observations: readonly NormalizedObservation[]): number[] {
    const s = new Set<number>();
    for (const o of observations) {
        s.add(o.taxonId);
        for (const a of o.ancestorIds) s.add(a);
    }
    return [...s].sort((a, b) => a - b);
}

/**
 * Every taxon id a batch of *fetched taxa* references — self, ancestors, parent,
 * and a retired taxon's replacement. Used by the shell to expand the closure after
 * each `/taxa` fetch and recompute what's still missing.
 *
 * The replacement is a reference in the same sense the parent is: `current_taxon_id`
 * is a NOT DEFERRABLE foreign key back into the mirror, so recording a retirement
 * without its successor would fail the persist. Following it can cascade (the
 * successor drags in its own ancestors, and may itself be retired), which is bounded
 * the same way parents are — the shell only fetches ids it does not already hold.
 */
export function referencedTaxonIdsFromTaxa(taxa: readonly NormalizedTaxon[]): number[] {
    const s = new Set<number>();
    for (const t of taxa) {
        s.add(t.id);
        if (t.parentId != null) s.add(t.parentId);
        if (t.currentTaxonId != null) s.add(t.currentTaxonId);
        for (const a of t.ancestorIds) s.add(a);
    }
    return [...s].sort((a, b) => a - b);
}

/**
 * The referenced ids not yet present in the store. Pure diff — the shell loops
 * (fetch missing → parse → union new references → recompute missing) until this
 * returns empty (closure resolved) before opening the persist transaction.
 */
export function missingTaxonIds(
    referenced: Iterable<number>,
    present: Iterable<number>,
): number[] {
    const have = new Set(present);
    const out = new Set<number>();
    for (const id of referenced) if (!have.has(id)) out.add(id);
    return [...out].sort((a, b) => a - b);
}

// --------------------------------------------------------------------------
// Pagination completeness (the core safety predicate), id-keyset variant.
// See decision 018: the shell sweeps the window by ascending observation id
// (order_by=id&order=asc&id_above=<cursor>) rather than by page number, so
// live-window mutation no longer drifts a total_results-based completeness sum
// and iNat's page*per_page ≤ 10 000 cap no longer applies.
// --------------------------------------------------------------------------

/** Metadata the shell records for each keyset page it successfully fetched & parsed. */
export type FetchedPage = {
    /** Raw result count for this page (before null-time skipping). */
    readonly recordCount: number;
    /** Max raw observation id on the page (the cursor for the next fetch); null if empty. */
    readonly maxId: number | null;
};

/**
 * Whether a keyset page is the TERMINAL page — the stop signal the shell's sweep
 * loop watches for. iNat returns exactly `perPage` rows for every page except the
 * last, so a page with fewer rows (including zero) cannot be followed by more and
 * ends the ascending-id sweep. This replaces the old total_results cross-check.
 */
export function isTerminalPage(recordCount: number, perPage: number): boolean {
    return recordCount < perPage;
}

/**
 * Whether the accumulated keyset pages constitute a PROVABLY COMPLETE fetch
 * (decision 011's central invariant, revised for id-cursor pagination in 018).
 * Complete iff:
 *   - at least one page was fetched;
 *   - every page but the last returned a FULL `perPage` rows (no short page mid-sweep);
 *   - the last page is terminal (fewer than `perPage` rows).
 * An empty first page (recordCount 0) is itself terminal — an authoritative empty
 * window. The shell asserts this after its loop as a defensive invariant; the
 * loop's terminal-page exit already guarantees it.
 */
export function isPaginationComplete(pages: readonly FetchedPage[], perPage: number): boolean {
    if (pages.length === 0) return false;
    for (let i = 0; i < pages.length - 1; i++) {
        if (pages[i]!.recordCount !== perPage) return false;
    }
    return isTerminalPage(pages[pages.length - 1]!.recordCount, perPage);
}

// --------------------------------------------------------------------------
// Reconcile (the safety-critical diff — same shape as Maplify).
// --------------------------------------------------------------------------

export type ObservationReconcilePlan = {
    readonly upsert: readonly NormalizedObservation[];
    readonly delete: readonly number[];
};

/**
 * Compute the authoritative reconcile plan for a window, given the complete set
 * of fetched observations and the observation ids currently stored in that
 * window. Upsert everything fetched; delete stored ids the fetch no longer
 * contains. Photos travel inside each upserted observation and are reconciled
 * per-observation at persist time (a bounded SQL anti-join, like the live path).
 *
 * Precondition (enforced by the shell, not here): only call this with a fetch
 * that parsed ok AND is complete (isPaginationComplete) AND whose taxon closure
 * resolved. Given an empty `fetched`, every existing id is a delete — which is
 * why the shell must never reach this on a failed/incomplete fetch.
 */
export function reconcile(
    fetched: readonly NormalizedObservation[],
    existingWindowIds: readonly number[],
): ObservationReconcilePlan {
    const fetchedIds = new Set(fetched.map((o) => o.id));
    return {
        upsert: fetched,
        delete: existingWindowIds.filter((id) => !fetchedIds.has(id)),
    };
}
