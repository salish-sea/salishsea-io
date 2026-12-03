/**
 * Orcasound's detections — functional core (salish-fizm.1, salish-fizm.5.4, decision 122).
 *
 * Pure transforms over the JSON:API pages of orcasite's `/api/json/detections/changes`;
 * the fetch is scripts/ingest/fetch-orcasound-detections.ts and the mirror
 * scripts/read-path/ingest-orcasound-detections.ts.
 *
 * What a detection is here: the moment a listener pressed the button, or the moment
 * OrcaHello's model heard a call, at one hydrophone, marked whale, vessel or other. A
 * machine detection is OrcaHello's: its `idempotency_key` is OrcaHello's id for it, which
 * is how the derivation joins the two (the mirror calls it `orcahello_id`). A detection
 * reaches its hydrophone through `feed_id`, so the page includes each feed only for its
 * name and position.
 *
 * A detection a moderator has hidden reaches a reader who isn't a moderator as a tombstone:
 * its id, `feed_id`, `timestamp`, `updated_at` and `visible: false`, and nothing else
 * (orcasite PR #1102). It is kept as just that, so the mirror holds no more of a hidden
 * detection than orcasite now publishes.
 *
 * Not read, on purpose: `description` (a listener's free text, or OrcaHello's moderator's
 * comment copied over; decision 122 shows neither) and `source_ip` (not public). The
 * fetch asks for sparse fieldsets that leave both out, and this schema would not carry
 * them if they came.
 */

import { z } from 'zod';

export const DETECTION_CATEGORIES = ['whale', 'vessel', 'other'] as const;
export type DetectionCategory = (typeof DETECTION_CATEGORIES)[number];

/**
 * When orcasite last changed a detection: always six decimals and a Z, so that the text
 * compares as the time does, which the fetch's check and the mirror's max(updated_at) rely on.
 * Another form fails the page.
 */
const UpdatedAt = z.iso.datetime().regex(/\.\d{6}Z$/, 'not six decimals and a Z');

/** orcasite's prefixed ids. */
const DETECTION_ID = /^det_[0-9A-Za-z]+$/;

/**
 * A detection as orcasite shows it to anyone. Strict enough that a malformed one fails the
 * whole page rather than being dropped, so the run writes nothing and the next one asks
 * again. A category outside the three fails the page too, as an unknown bout category does.
 */
const ShownAttributes = z.object({
    timestamp: z.iso.datetime(),
    updated_at: UpdatedAt,
    source: z.enum(['human', 'machine']),
    category: z.enum(DETECTION_CATEGORIES).nullish(),
    listener_count: z.number().int().nullish(),
    visible: z.boolean(),
    idempotency_key: z.string().nullish(),
    feed_id: z.string(),
    candidate_id: z.string().nullish(),
});

/**
 * A hidden detection's tombstone: no source. A detection that is visible, or that has a
 * source, must parse as ShownAttributes, so one that is malformed fails the page rather
 * than passing as a tombstone with its bad fields dropped.
 */
const TombstoneAttributes = z.object({
    timestamp: z.iso.datetime(),
    updated_at: UpdatedAt,
    visible: z.literal(false),
    feed_id: z.string(),
    source: z.undefined().optional(),
});

export const DetectionResourceSchema = z.object({
    type: z.literal('detection'),
    id: z.string().regex(DETECTION_ID, 'not an orcasite detection id'),
    attributes: z.union([ShownAttributes, TombstoneAttributes]),
});

/** A feed (hydrophone) as included by `include=feed`. GeoJSON: [lon, lat]. */
export const FeedResourceSchema = z.object({
    type: z.literal('feed'),
    id: z.string(),
    attributes: z.object({
        name: z.string(),
        location_point: z.object({
            type: z.literal('Point'),
            coordinates: z.tuple([z.number(), z.number()]),
        }),
    }),
});

export const DetectionsPageSchema = z.object({
    data: z.array(DetectionResourceSchema),
    included: z.array(FeedResourceSchema).default([]),
    links: z.object({ next: z.string().nullish() }).default({}),
});

/** Our normalized detection. A tombstone has nulls for everything orcasite left out. */
export type NormalizedDetection = {
    readonly id: string;
    readonly feedId: string;
    /** ISO-8601 UTC, as orcasite sends it. */
    readonly timestamp: string;
    /** When orcasite last changed the detection: the order `/changes` reads in. */
    readonly updatedAt: string;
    readonly source: 'human' | 'machine' | null;
    readonly category: DetectionCategory | null;
    readonly listenerCount: number | null;
    /** orcasite's own flag for whether to show the detection; decision 122 shows only those it keeps visible. */
    readonly visible: boolean;
    /** OrcaHello's id for a machine detection: orcasite's idempotency key. Null for a listener's. */
    readonly orcahelloId: string | null;
    readonly candidateId: string | null;
};

export type NormalizedFeed = {
    readonly id: string;
    readonly name: string;
    readonly lon: number;
    readonly lat: number;
};

export type ParseResult =
    | { readonly ok: true; readonly detections: readonly NormalizedDetection[]; readonly feeds: readonly NormalizedFeed[];
        readonly next: string | null }
    | { readonly ok: false; readonly error: string };

/**
 * Validate and normalize one page. Returns ok:false if the envelope or ANY detection is
 * malformed, or a detection's feed is missing from `included` — the shell then aborts
 * and writes nothing.
 */
export function parseDetectionsPage(raw: unknown): ParseResult {
    const parsed = DetectionsPageSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };

    const feeds = new Map<string, NormalizedFeed>();
    for (const f of parsed.data.included) {
        const [lon, lat] = f.attributes.location_point.coordinates;
        feeds.set(f.id, { id: f.id, name: f.attributes.name, lon, lat });
    }

    const detections: NormalizedDetection[] = [];
    for (const d of parsed.data.data) {
        const a = d.attributes;
        if (!feeds.has(a.feed_id)) return { ok: false, error: `detection ${d.id}: feed ${a.feed_id} is not in included` };
        const shown = a.source !== undefined ? a : null;
        detections.push({
            id: d.id,
            feedId: a.feed_id,
            timestamp: a.timestamp,
            updatedAt: a.updated_at,
            source: shown?.source ?? null,
            category: shown?.category ?? null,
            listenerCount: shown?.listener_count ?? null,
            visible: a.visible,
            // Only a machine detection's key is OrcaHello's; a listener's would be the app's own.
            orcahelloId: shown?.source === 'machine' ? (shown.idempotency_key ?? null) : null,
            candidateId: shown?.candidate_id ?? null,
        });
    }
    return { ok: true, detections, feeds: [...feeds.values()], next: parsed.data.links.next ?? null };
}
