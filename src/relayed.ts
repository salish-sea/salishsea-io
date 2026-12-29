/**
 * Which reports only relay what one of Orcasound's hydrophones heard (decision 128), and
 * which hydrophone. The one function that says so: the build asks it of each report and
 * writes the answer on the report as `relays`, which the map and the preview cards read
 * (decision 111), and the browser asks it of a signed-in tab's own sighting that the build
 * has not published yet, so that it is drawn the same before the build sees it.
 */

import { hasOnlyACollectionTag, relayedHydrophone } from './heard.ts';
import { plainBody, readText, reportText } from './sighting-text.ts';

/**
 * The slug of the Orcasound hydrophone a report relays, or null for a report that does not.
 * A report relays one when its text (src/heard.ts) says the animals were heard on the
 * hydrophone and not seen, and gives no position or direction of its own.
 *
 * Only a report whose position a person placed from what the text says is read: Maplify's,
 * and our own sightings. A sighting of our own that states an accuracy is left alone, as is
 * anything else (iNaturalist's descriptions, Orcasound's own bouts, which are areas already). A
 * report with a direction is left alone, and one whose point is more than 12 km from the hydrophone
 * (twice its hearing range) is not that hydrophone's.
 */
export function relaysHydrophone(report: {provider_slug?: unknown, accuracy?: unknown, body?: unknown, direction?: unknown, location?: unknown}): string | null {
    const {provider_slug: provider, accuracy, body, direction, location} = report;
    if (typeof body !== 'string' || body === '') return null;
    if (provider === 'direct') { if (accuracy != null) return null; }
    else if (provider !== 'maplify') return null;
    // our own sighting's direction is the one its author chose in the form; a Maplify report's is the text's
    if (typeof direction === 'string' && direction !== '') return null;
    const at = location as {lat?: unknown, lon?: unknown} | null | undefined;
    if (typeof at?.lat !== 'number' || typeof at.lon !== 'number') return null;
    // a body that begins with a bracket that is not a collection's tag ("[J pod seen] …") is not read
    if (!hasOnlyACollectionTag(plainBody(body))) return null;
    const text = reportText(body);
    // the direction the text gives, as the reader reads it, is a position of its own for any report
    const read = readText(text).direction;
    if (read !== null && read !== 'unknown' && read !== 'milling') return null;
    return relayedHydrophone(text, {at: {lat: at.lat, lon: at.lon}});
}
