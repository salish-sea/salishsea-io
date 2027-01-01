/**
 * A report's reading with a curator's corrections, as an approval keeps it (decision 154). The
 * API builds an approval with this from the corrections it stores, and the page reads the same,
 * so the two can't differ.
 * A point put by hand holds no words: the page adds them when showing it. No runtime imports,
 * so that the API can load it.
 */

import type { Corrections, PlaceCorrection, Reading, ReadingPlace } from './review-decision.ts';

/**
 * A short name for a text that doesn't hold it (32-bit FNV-1a): a line's in the page's address
 * (review-day.ts), and a wording's or a published report's text in what is kept with a change (api/export-corrections.ts).
 */
export function textHash(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Whether a published report's id is a hydrophone bout's, whose place and time can't be corrected (decision 160). */
export const isBout = (publishedId: string) => publishedId.startsWith('orcasound:');

/** What of a report a curator can correct. */
export const CORRECTED = ['place', 'time', 'animals', 'group'] as const;

export function correctedPlace(correction: PlaceCorrection): ReadingPlace | null {
    if (correction.kind === 'none') return null;
    if (correction.kind === 'place') {
        const {place, radius_m} = correction;
        return radius_m === undefined ? place : {...place, radiusKm: radius_m / 1000};
    }
    return {name: '', lon: correction.lon, lat: correction.lat, radiusKm: correction.radius_m / 1000, kind: null, role: null, byHand: true};
}

// A register entity among a reading's animals.
const ENTITY = /^SSA:\d{7}$/;

/** A move to another group changes nothing of the reading. Codes that name no species keep the reading's. */
export function correctedReading(reading: Reading, {place, time, animals}: Corrections): Reading {
    return {...reading,
        ...(place && {place: correctedPlace(place)}),
        ...(time && {time: {at: time.at, until: null, from: 'curator' as const, exact: !time.about}}),
        ...(animals && {animals: [...animals.identifiers,
            ...animals.entity ? [animals.entity] : animals.identifiers.length ? reading.animals.filter(a => ENTITY.test(a)) : []]})};
}
