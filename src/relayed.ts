/**
 * Which reports only relay what one of Orcasound's hydrophones heard (decision 128), and
 * which hydrophone. The one function that says so: the build asks it of each report and
 * writes the answer on the report as `relays`, which the map and the preview cards read
 * (decision 111), and the browser asks it of a signed-in tab's own sighting that the build
 * has not published yet, so that it is drawn the same before the build sees it.
 */

import { relayedHydrophone } from './heard.ts';
import { readSighting } from './sighting-text.ts';

/**
 * The slug of the Orcasound hydrophone a report relays, or null for a report that does not.
 * A report relays one when its text (src/heard.ts) says the animals were heard on the
 * hydrophone and not seen, and gives no position or direction of its own.
 *
 * Only a report whose position a person placed from what the text says is read: Maplify's,
 * and our own sightings. A sighting of our own that states an accuracy has been placed by its
 * author, on the animals, and is left alone, as is anything else (iNaturalist's descriptions,
 * Orcasound's own bouts, which are areas already).
 */
export function relaysHydrophone(report: {provider_slug?: unknown, accuracy?: unknown, body?: unknown}): string | null {
    const {provider_slug: provider, accuracy, body} = report;
    if (typeof body !== 'string' || body === '') return null;
    if (provider === 'direct') { if (accuracy != null) return null; }
    else if (provider !== 'maplify') return null;
    return relayedHydrophone(readSighting(body));
}
