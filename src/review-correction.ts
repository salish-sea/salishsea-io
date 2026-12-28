/**
 * A corrected place as an approval keeps it (decision 154). The API builds an approval's place
 * with this from the correction it stores, and the page reads the same, so the two can't differ.
 * A point put by hand holds no words: the page adds them when showing it. No runtime imports,
 * so that the API can load it.
 */

import type { PlaceCorrection, ReadingPlace } from './review-decision.ts';

export function correctedPlace(correction: PlaceCorrection): ReadingPlace | null {
    if (correction.kind === 'none') return null;
    if (correction.kind === 'place') return correction.place;
    return {name: '', lon: correction.lon, lat: correction.lat, radiusKm: correction.radius_m / 1000, kind: null, role: null, byHand: true};
}
