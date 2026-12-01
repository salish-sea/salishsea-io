// Card composition: turn an occurrence (or a day of them) into JPEG bytes.

import sharp from 'sharp';
import { BASEMAP_ATTRIBUTION, renderBasemap } from './basemap.js';
import { CARD_HEIGHT, CARD_WIDTH, chromeSvg, type Marker } from './chrome.js';
import { isVisible, viewport, type LonLat, type Viewport } from './mercator.js';
import type { Occurrence } from './data.js';
import { animalsInFocus, placeInFocus, segmentHeads, travelLines } from './caption.js';

/**
 * Zoom for a single sighting. Nine is the app's own default view
 * (`src/obs-map.ts`) and the frame that read best in the renderer prototype:
 * enough coast to answer "where is this?" without becoming a continent.
 */
export const OCCURRENCE_ZOOM = 9;

/**
 * A day card frames the Salish Sea rather than fitting to its markers. Fitting
 * would be the obvious choice and the wrong one: 54% of recent sightings fall
 * outside the region, so a day's set routinely spans California to Alaska and
 * fitting it yields a continent with specks on it. See decision 020.
 */
export const SALISH_SEA_CENTER: LonLat = { lon: -123.2, lat: 48.5 };
export const DAY_ZOOM = 8;

const PACIFIC = 'America/Los_Angeles';

/** "June 3, 2025" in Pacific time — the timeline the site is organised around. */
function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: PACIFIC,
  }).format(new Date(normalizeInstant(iso)));
}

/**
 * Postgres hands back timestamps without a zone designator; JS would read those
 * as local time and silently shift the date. Treat a bare timestamp as UTC, which
 * is what it is.
 */
export function normalizeInstant(iso: string): string {
  return /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

/** A card's JPEG, and how many of its basemap tiles failed to arrive, leaving sea-coloured holes. */
export interface Card {
  jpeg: Buffer;
  failedTiles: number;
}

async function compose(v: Viewport, chrome: Parameters<typeof chromeSvg>[0]): Promise<Card> {
  const { image, failed } = await renderBasemap(v);
  const jpeg = await sharp(image)
    .composite([{ input: chromeSvg(chrome, v) }])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  return { jpeg, failedTiles: failed };
}

/**
 * A card for one sighting: the marker centred, at `z` when the link was shared from a
 * view of the map, and the species, where it was and the date beneath. The place is
 * said as a sighting's card on the site says it (src/place.ts, placeLine).
 */
export async function renderOccurrenceCard(occ: Occurrence, z = OCCURRENCE_ZOOM): Promise<Card> {
  if (!occ.location) throw new Error(`occurrence ${occ.id} has no location`);
  const v = viewport(occ.location, z, CARD_WIDTH, CARD_HEIGHT);
  const count = occ.count ?? 1;
  return compose(v, {
    title: count > 1 ? `${count} ${occ.species}s` : occ.species,
    detail: occ.place ? (occ.landmark ? `${occ.place}, off ${occ.landmark}` : occ.place) : null,
    subtitle: `${formatDate(occ.observedAt)} · SalishSea.io`,
    attribution: BASEMAP_ATTRIBUTION,
    markers: [{ at: occ.location, primary: true }],
  });
}

/** Where a card is centred and how far in it is zoomed, in 256-pixel tiles. */
export interface Frame {
  center: LonLat;
  z: number;
}

/**
 * A card for a day's sightings, framed on the Salish Sea, or on `frame` when the
 * link was shared from a particular view of the map.
 *
 * The caption counts *plotted* markers, never the total fetched. A viewer can
 * only see what is in frame, and a number that includes dots outside it would be
 * a caption that lies about its own picture.
 */
export async function renderDayCard(
  occurrences: Occurrence[], date: string,
  frame: Frame = { center: SALISH_SEA_CENTER, z: DAY_ZOOM },
): Promise<Card> {
  const v = viewport(frame.center, frame.z, CARD_WIDTH, CARD_HEIGHT);
  const inFrame = occurrences.filter(o => o.location && isVisible(o.location, v));
  const heads = segmentHeads(occurrences);
  const lines = travelLines(occurrences);
  // A head drawn at the end of a tie is a mark of its own there; the report's own dot stays ordinary (decision 126).
  const markers: Marker[] = inFrame.flatMap((o): Marker[] => {
    const headAt = heads.get(o.id);
    return headAt
      ? [{ at: o.location!, primary: false, head: false }, ...(isVisible(headAt, v) ? [{ at: headAt, primary: false, head: true }] : [])]
      : [{ at: o.location!, primary: false, head: heads.has(o.id) }];
  });

  // The caption names where the sightings in frame were and which animals, when the build
  // says; the count moves down beside the date when a place takes the title.
  const count = markers.length === 1 ? '1 sighting' : `${markers.length} sightings`;
  const place = placeInFocus(inFrame);
  const day = formatDate(`${date}T12:00:00Z`);
  return compose(v, {
    title: place ?? count,
    detail: animalsInFocus(inFrame),
    subtitle: place ? `${count} · ${day} · SalishSea.io` : `${day} · SalishSea.io`,
    attribution: BASEMAP_ATTRIBUTION,
    markers,
    // A track whose reports are all out of frame can still cross it, so every one is drawn; the card clips them.
    tracks: lines.lines,
    ties: lines.ties,
  });
}
