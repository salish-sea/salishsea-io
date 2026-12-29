/**
 * The gold set (scripts/read-path/fixtures/gold/, decision 102) as the readers and the
 * scorer see it: each row's labels, and the text a reader is given.
 */

import { readFileSync } from 'node:fs';

export type GoldRow = {
    row: number;
    maplify_id: number;
    stratum: string;
    maplify_name: string | null;
    number_sighted: number;
    collection_tag: string | null;
    comment: string;
    text: string;
    codes_present: string[];
    codes_absent: string[];
    codes_hedged: string[];
    hedge_level: 'probable' | 'possible' | null;
    pods: string[];
    ecotype: string | null;
    nicknames: string[];
    certainty: string | null;
    direction: string | null;
    direction_before: string | null;
    direction_also: string | null;
    count_min: number | null;
    count_text: string | null;
    extra_unidentified: boolean;
    calf: boolean;
    behaviour: string[];
    places: string[];
    identifier_named: boolean;
    later_edit: boolean;
    known_by: 'heard' | 'seen-and-heard' | 'not-heard' | 'unclear';
    hydrophones: string[];
    own_position: boolean;
    notes: string | null;
};

export const GOLD_PATH = new URL('../read-path/fixtures/gold/sighting-text.json', import.meta.url);

export const HEARD_PATH = new URL('../read-path/fixtures/gold/heard.json', import.meta.url);

export function loadGold(): GoldRow[] {
    return JSON.parse(readFileSync(GOLD_PATH, 'utf8'));
}

export const KNOWN_BY = ['heard', 'seen-and-heard', 'not-heard', 'unclear'] as const;

/** How a report says the animals were known: the three labels, with the row they belong to. A row whose `known_by` is `unclear` is not scored. */
export type KnownByLabels = {
    row: number;
    known_by: (typeof KNOWN_BY)[number];
    hydrophones: string[];
    own_position: boolean;
};

/** A row of heard.json: the text columns and the three labels, read for nothing else. */
export type HeardRow = KnownByLabels & {
    maplify_id: number;
    stratum: string;
    maplify_name: string | null;
    number_sighted: number;
    collection_tag: string | null;
    comment: string;
    text: string;
    notes: string | null;
};

const HEARD_FIELDS: Record<Exclude<keyof HeardRow, never>, (v: unknown) => boolean> = {
    row: v => Number.isInteger(v),
    maplify_id: v => Number.isInteger(v),
    stratum: v => typeof v === 'string',
    maplify_name: v => v === null || typeof v === 'string',
    number_sighted: v => Number.isInteger(v),
    collection_tag: v => v === null || typeof v === 'string',
    comment: v => typeof v === 'string',
    text: v => typeof v === 'string',
    known_by: v => (KNOWN_BY as readonly unknown[]).includes(v),
    hydrophones: v => Array.isArray(v) && v.every(h => typeof h === 'string'),
    own_position: v => typeof v === 'boolean',
    notes: v => v === null || typeof v === 'string',
};

/** The rows of heard.json. Throws on a row that lacks a field, has an unknown one, or has a value of the wrong kind. */
export function loadHeard(): HeardRow[] {
    const rows: Record<string, unknown>[] = JSON.parse(readFileSync(HEARD_PATH, 'utf8'));
    for (const r of rows) {
        for (const [k, ok] of Object.entries(HEARD_FIELDS)) {
            if (!(k in r) || !ok(r[k])) throw new Error(`heard.json row ${r.row}: field ${k} is missing or wrong`);
        }
        for (const k of Object.keys(r)) if (!(k in HEARD_FIELDS)) throw new Error(`heard.json row ${r.row}: unknown field ${k}`);
    }
    return rows as unknown as HeardRow[];
}

/** The three labels for every row of both files, 202 from sighting-text.json then 151 from heard.json. */
export function loadKnownBy(): KnownByLabels[] {
    return [...loadGold(), ...loadHeard()].map(({row, known_by, hydrophones, own_position}) => ({row, known_by, hydrophones, own_position}));
}

/** The text a reader is given: src/sighting-text.ts's cut, which the fixture's `text` column was made with. */
export { reportText } from '../../src/sighting-text.ts';

/**
 * Which rows a reader may be developed against, and which it is judged on. The hard
 * strata and the first half of each random stratum are for development; the second half
 * of each random stratum is held out, so a reader tuned on the gold set still has rows
 * it never saw. The regex macros predate the gold set, so for them the split is moot.
 */
export function isHeldOut(row: GoldRow): boolean {
    return (row.stratum === 'random orca' && row.row > 50)
        || (row.stratum === 'random other species' && row.row > 120);
}
