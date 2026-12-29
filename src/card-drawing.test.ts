/**
 * The preview card draws each track as the map does (decisions 126 and 134). The card's bundle
 * cannot import src/segments.ts, so infra/lib/card-renderer/caption.ts repeats the drawing;
 * test/track-drawing.json holds hand-made cases both run, and this gives the two whole days.
 *
 * The days are the hand-labelled ones (scripts/read-path/fixtures/tracks/), written on the fixture
 * water mask as the build writes them (`withSegments`, the branching rule of decision 134), and
 * under today's rule before it (`todaysPlaces`), which files written before the switch hold. The
 * map and the card must agree on every track, and every leg the build writes must be drawn.
 *
 * With FOLLOWS_DAYS naming a directory of day files written by the build (a year of them, say),
 * those are compared too, and each report's `follows` and `meets` must name an older report of its day.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { withSegments, withTracks } from '../scripts/read-path/occurrence-days.ts';
import { loadWaterGrid } from '../scripts/read-path/water-mask.ts';
import { markedReport } from './day-tracks.ts';
import { seaDistanceFor, seaLegFor, seaTieFor } from './sea-distance.ts';
import { daySegments, placeInSegment, segment2ties, segment2travelLine, sightingBefore, todaysPlaces, tracksFrom } from './segments.ts';
import type { Occurrence } from './types.ts';

const at = (name: string) => fileURLToPath(new URL(`../scripts/read-path/fixtures/${name}`, import.meta.url));
const grid = loadWaterGrid(at('water-mask/water-mask.png'), at('water-mask/water-mask.json'));
const [bySea, legOf, tieOf] = [seaDistanceFor(grid), seaLegFor(grid), seaTieFor(grid)];
const labelled = fs.readdirSync(at('tracks')).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
  .map(f => ({day: f.slice(0, -5), rows: JSON.parse(fs.readFileSync(at(`tracks/${f}`), 'utf-8')) as Record<string, unknown>[]}));

type Drawing = {lines: number[][][], ties: number[][][], head: {id: string, at?: number[]}};

// The card's modules are infra's, which this project's tsc would read as its own (and refuse:
// infra is CommonJS), so they are imported by a path it does not follow, with the types they have.
type LonLat = {lon: number, lat: number};
type CardDrawing = {lines: LonLat[][], ties: LonLat[][], head: {id: string, at?: LonLat}};
const CARD = '../infra/lib/card-renderer/';
const {segmentDrawings} = await import(`${CARD}caption.ts`) as {segmentDrawings: (occurrences: unknown[]) => Map<string, CardDrawing>};
const {toOccurrence} = await import(`${CARD}data.ts`) as {toOccurrence: (row: unknown) => unknown};

/** What the map draws of each track of a day file, by the track's segment. */
function onTheMap(rows: Record<string, unknown>[]): Map<string, Drawing> {
  const segments = daySegments(rows.map(r => ({...r, observed_at_ms: Date.parse(r['observed_at'] as string)}) as unknown as Occurrence));
  return new Map(segments.map(segment => {
    const line = segment2travelLine(segment);
    const head = placeInSegment(segment).find(o => o.isLast)!;
    return [segment.occurrences[0]!.segment!, {
      lines: !line ? [] : line.geometry.type === 'MultiLineString' ? line.geometry.coordinates : [line.geometry.coordinates],
      ties: segment2ties(segment).map(f => f.geometry.coordinates),
      head: {id: head.id, ...(head.headAt && {at: head.headAt})},
    }];
  }));
}

/** What the preview card draws of each track of the same file. */
function onTheCard(rows: Record<string, unknown>[]): Map<string, Drawing> {
  const lonLat = (p: LonLat) => [p.lon, p.lat];
  return new Map([...segmentDrawings(rows.map(toOccurrence))].map(([id, d]) => [id, {
    lines: d.lines.map(piece => piece.map(lonLat)),
    ties: d.ties.map(t => t.map(lonLat)),
    head: {id: d.head.id, ...(d.head.at && {at: lonLat(d.head.at)})},
  }]));
}

/** Whether `run` appears in one of `pieces`, point after point. */
const drawnIn = (pieces: readonly number[][][], run: readonly number[][]): boolean =>
  pieces.some(piece => piece.some((_, i) => run.every((p, j) => piece[i + j]?.[0] === p[0] && piece[i + j]?.[1] === p[1])));

/**
 * Every `leg` and `meet_leg` the build wrote is drawn, by the map and by the card: the hop from
 * the sighting it follows (or meets) through each of the leg's inner points to the report, in
 * one piece of the report's track. A report whose leg is not drawn so is listed, with which
 * drawing left it out.
 */
function legsDrawn(rows: Record<string, unknown>[]): string[] {
  const [map, card] = [onTheMap(rows), onTheCard(rows)];
  const unused: string[] = [];
  for (const segment of daySegments(rows.map(r => ({...r, observed_at_ms: Date.parse(r['observed_at'] as string)}) as unknown as Occurrence)))
    for (const report of segment.occurrences) for (const [via, leg] of [['follows', report.leg], ['meets', report.meet_leg]] as const) {
      if (!leg) continue;
      const {from} = sightingBefore(report, segment.links!, via);
      if (!from) { unused.push(`${report.id} (${via}): no sighting before it`); continue; }
      const hop = [[from.location.lon, from.location.lat], ...leg.slice(1, -1), [report.location.lon, report.location.lat]];
      for (const [name, drawings] of [['map', map], ['card', card]] as const)
        if (!drawnIn(drawings.get(report.segment!)?.lines ?? [], hop)) unused.push(`${report.id} (${via}): not on the ${name}`);
    }
  return unused;
}

/** The day's rows as the build writes them under today's rule (decision 063). */
function todays(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const reports = rows.map(markedReport);
  return withTracks(rows, tracksFrom(reports, todaysPlaces(reports, bySea)), legOf, tieOf);
}

/** The day's rows as the build writes them: the branching rule (decision 134). */
const branching = (rows: Record<string, unknown>[]) => withSegments(rows, bySea, legOf, tieOf);

describe('the card draws each track of a day as the map does', () => {
  for (const {day, rows} of labelled) {
    test(`${day}, under today's rule`, () => {
      const written = todays(rows);
      expect(onTheCard(written)).toEqual(onTheMap(written));
      expect(legsDrawn(written)).toEqual([]);
    });
    test(`${day}, under the branching rule (decision 134), as the build writes it`, () => {
      const written = branching(rows);
      expect(onTheCard(written)).toEqual(onTheMap(written));
      expect(legsDrawn(written)).toEqual([]);
    });
  }

  test('the build\'s days fork and meet: it draws something time order would not', () => {
    const written = new Map(labelled.map(({day, rows}) => [day, branching(rows)]));
    // the days on which some report is a fork: two reports follow it within an hour (src/segments.ts, makeLinks)
    const forked = [...written].filter(([, rows]) => {
      const at = new Map(rows.map(r => [r['id'] as string, Date.parse(r['observed_at'] as string)]));
      const soon = new Map<string, number>();
      for (const r of rows) {
        const target = r['follows'];
        if (typeof target === 'string' && at.get(r['id'] as string)! - at.get(target)! <= 3_600_000) soon.set(target, (soon.get(target) ?? 0) + 1);
      }
      return [...soon.values()].some(n => n > 1);
    }).map(([day]) => day);
    expect(forked).toEqual(['2025-07-14', '2026-09-03', '2026-11-10', '2026-12-07']);
    // and the days on which some sighting meets another branch
    expect([...written].filter(([, rows]) => rows.some(r => typeof r['meets'] === 'string')).map(([day]) => day)).toEqual(['2026-03-29', '2026-09-03', '2026-12-07']);
  });
});

const yearDir = process.env['FOLLOWS_DAYS'];
describe.skipIf(!yearDir)('the day files in FOLLOWS_DAYS', () => {
  const files = yearDir ? fs.readdirSync(yearDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : [];
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(yearDir!, f), 'utf-8')) as Record<string, unknown>[];

  test('names a directory that holds day files', () => {
    expect(files.length, `FOLLOWS_DAYS (${yearDir}) holds no YYYY-MM-DD.json files, so nothing would be compared`).toBeGreaterThan(0);
  });

  test('every follows and meets names an older report of the day, oldest first and then by id', () => {
    const wrong: string[] = [];
    for (const f of files) {
      const rows = read(f);
      const key = (r: Record<string, unknown>) => [Date.parse(r['observed_at'] as string), r['id'] as string] as const;
      const byId = new Map(rows.map(r => [r['id'] as string, r]));
      const older = (a: Record<string, unknown>, b: Record<string, unknown>) => { const [x, y] = [key(a), key(b)]; return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); };
      for (const r of rows) for (const via of ['follows', 'meets'] as const) {
        if (r[via] === undefined) continue;
        const target = byId.get(r[via] as string);
        if (!target || !older(target, r)) wrong.push(`${f} ${r['id'] as string} ${via} ${String(r[via])}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('the card draws each track as the map does, and every leg is drawn', () => {
    const differ: string[] = [];
    for (const f of files) {
      const rows = read(f);
      const [card, map] = [onTheCard(rows), onTheMap(rows)];
      for (const [id, drawing] of map) if (JSON.stringify(card.get(id)) !== JSON.stringify(drawing)) differ.push(`${f} ${id}`);
      if (card.size !== map.size) differ.push(`${f}: ${card.size} tracks on the card, ${map.size} on the map`);
      differ.push(...legsDrawn(rows).map(r => `${f} leg of ${r}`));
    }
    expect(differ).toEqual([]);
  }, 600_000);
});
