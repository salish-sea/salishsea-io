/**
 * The day in brief (day-brief.ts, decision 138): its lines from a day's reports and the build's
 * month file, by hand-made cases for each rule and on one real day.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { regionBySlug } from './regions.ts';
import { dayBrief, lineFor, lineText, NEW_AFTER_DAYS, restText, type BriefLine, type BriefReport } from './day-brief.ts';
import { withinRegion } from './read-path.ts';
import type { BriefMonth, BriefThing } from './types.ts';

const KW = 'SSA:0000900', HW = 'SSA:0000901', SEAL = 'SSA:0000904';
const BIGGS = 'SSA:0000002', RES = 'SSA:0000003', SRC = 'SSA:0000010', JPOD = 'SSA:0000020';
const T65S = 'SSA:0002100', T65AS = 'SSA:0002101';
const DATE = '2026-07-18';

const THINGS: Record<string, BriefThing> = {
  [KW]: {kind: 'species', label: 'Killer whale', under: []},
  [HW]: {kind: 'species', label: 'Humpback whale', under: []},
  [SEAL]: {kind: 'species', label: 'Harbour seal', under: []},
  [BIGGS]: {kind: 'ecotype', label: "Bigg's", under: [KW]},
  [RES]: {kind: 'ecotype', label: 'Resident', under: [KW]},
  [SRC]: {kind: 'community', label: 'Southern Resident', under: [RES, KW]},
  [JPOD]: {kind: 'pod', label: 'J pod', under: [SRC, RES, KW]},
  [T65S]: {kind: 'matriline', label: 'T65s', under: [BIGGS, KW]},
  [T65AS]: {kind: 'matriline', label: 'T65As', under: [T65S, BIGGS, KW]},
};

const TAXA = {
  orca: {entity_id: KW, scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521},
  humpback: {entity_id: HW, scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41536},
  seal: {entity_id: SEAL, scientific_name: 'Phoca vitulina', vernacular_name: 'Harbour seal', species_id: 41755},
} as const;

function report(id: string, time: string, taxon: keyof typeof TAXA, extra: Partial<BriefReport> = {}): BriefReport {
  return {
    id, taxon: TAXA[taxon] as BriefReport['taxon'], identifiers: [], observed_at: `${DATE}T${time}:00-07:00`,
    place: 'Haro Strait', location: {lon: -123.17, lat: 48.55}, confirmation: 'confirmed', provider_slug: 'maplify', ...extra,
  } as BriefReport;
}

/** A month file for the day: what each report names, and the Salish Sea's gaps. */
function month(reports: Record<string, string[]>, gaps: Record<string, number | null>): BriefMonth {
  return {things: THINGS, days: {[DATE]: {reports, gaps: {'salish-sea': gaps}}}};
}

const brief = (rows: BriefReport[], m: BriefMonth | null) => dayBrief(rows, m, DATE, 'salish-sea');
const texts = (lines: BriefLine[]) => lines.map(l => [lineText(l), l.reason]);

describe('a killer whale group', () => {
  test('is a line named as the map names its track, where it was last reported, with the most specific news', () => {
    const rows = [
      report('a', '09:00', 'orca', {segment: 'a', identifiers: ["Bigg's", 'T65A5'], place: 'Haro Strait'}),
      report('b', '11:00', 'orca', {segment: 'a', identifiers: ['T65A5'], place: 'Boundary Pass'}),
    ];
    // The T65As and the T65s both away long enough: the T65As are the more specific.
    const m = month({[KW]: ['a', 'b'], [BIGGS]: ['a', 'b'], [T65S]: ['a', 'b'], [T65AS]: ['a', 'b']},
      {[KW]: 1, [BIGGS]: 1, [T65S]: 30, [T65AS]: 30});
    const {groups} = brief(rows, m);
    expect(texts(groups)).toEqual([["Bigg's killer whales (T65A5) in Boundary Pass", 'the T65As: the first in 30 days']]);
    expect(groups[0]!.key).toBe('group:a');
    expect(groups[0]!.ids).toEqual(['a', 'b']);
  });

  test('a thing never reported before is the news, ahead of any gap', () => {
    const rows = [report('a', '09:00', 'orca', {identifiers: ['J pod']})];
    const {groups} = brief(rows, month({[KW]: ['a'], [JPOD]: ['a'], [SRC]: ['a']}, {[KW]: 40, [JPOD]: null, [SRC]: 40}));
    expect(groups[0]!.reason).toBe('J pod: the first on record');
  });

  test(`is not news under ${NEW_AFTER_DAYS} days, and a thing outside the region's box gives no reason`, () => {
    const rows = [report('a', '09:00', 'orca', {identifiers: ['J pod']})];
    expect(brief(rows, month({[KW]: ['a'], [JPOD]: ['a']}, {[KW]: 2, [JPOD]: NEW_AFTER_DAYS - 1})).groups[0]!.reason).toBeNull();
    expect(brief(rows, month({[KW]: ['a'], [JPOD]: ['a']}, {})).groups[0]!.reason).toBeNull();
    expect(brief(rows, month({[KW]: ['a'], [JPOD]: ['a']}, {[JPOD]: NEW_AFTER_DAYS})).groups[0]!.reason).toBe('J pod: the first in 14 days');
  });

  test('a month file missing a part gives no reasons, and breaks nothing', () => {
    const rows = [report('a', '09:00', 'orca')];
    const partial = {things: THINGS, days: {[DATE]: {reports: {[KW]: ['a']}}}} as unknown as BriefMonth;
    expect(texts(brief(rows, partial).groups)).toEqual([['Killer whales in Haro Strait', null]]);
    expect(texts(brief(rows, {things: {}, days: {}} as BriefMonth).groups)).toEqual([['Killer whales in Haro Strait', null]]);
    const notAList = {things: THINGS, days: {[DATE]: {reports: {[KW]: ['a']}, gaps: {'salish-sea': 14}}}} as unknown as BriefMonth;
    expect(texts(brief(rows, notAList).groups)).toEqual([['Killer whales in Haro Strait', null]]);
  });

  test('without a month file there are lines but no reasons', () => {
    const rows = [report('a', '09:00', 'orca'), report('s', '10:00', 'humpback')];
    const b = brief(rows, null);
    expect(texts(b.groups)).toEqual([['Killer whales in Haro Strait', null]]);
    expect(b.novel).toEqual([]);
    expect(b.rest.map(l => l.title)).toEqual(['Humpback']);
  });

  test('groups of one name last reported in the same waters are one line; 15 km apart or more, two', () => {
    // 2026-08-12: five killer whales in north Carr Inlet kept apart from a group off Fox Island, 13 km away.
    const carr = {place: 'Carr Inlet', location: {lon: -122.70, lat: 47.33}};
    const fox = {place: 'Carr Inlet', location: {lon: -122.62, lat: 47.23}};
    const far = {place: 'Carr Inlet', location: {lon: -122.70, lat: 47.50}};
    const one = brief([report('a', '17:27', 'orca', {segment: 'a', ...fox}), report('b', '18:00', 'orca', {segment: 'b', ...carr})], null);
    expect(one.groups.map(l => [lineText(l), l.ids])).toEqual([['Killer whales in Carr Inlet', ['a', 'b']]]);
    const two = brief([report('a', '17:27', 'orca', {segment: 'a', ...far}), report('b', '18:00', 'orca', {segment: 'b', ...fox})], null);
    expect(two.groups).toHaveLength(2);
  });

  test('two groups naming the same animals in another order are one name', () => {
    const rows = [
      report('a', '09:00', 'orca', {segment: 'a', identifiers: ["Bigg's", 'T65As', 'T109s']}),
      report('b', '10:00', 'orca', {segment: 'b', identifiers: ["Bigg's", 'T109s', 'T65As']}),
    ];
    expect(brief(rows, null).groups.map(l => l.ids)).toEqual([['a', 'b']]);
  });

  test('two groups each naming two pods, in another order, are one line', () => {
    const rows = [
      report('a', '09:00', 'orca', {segment: 'a', identifiers: ['J pod', 'K pod']}),
      report('b', '10:00', 'orca', {segment: 'b', identifiers: ['K pod', 'J pod']}),
    ];
    expect(brief(rows, null).groups.map(l => l.ids)).toEqual([['a', 'b']]);
  });

  test('a place that already says where is not given "in"', () => {
    const off = {place: 'off Vancouver Island'};
    expect(lineText(brief([report('a', '09:00', 'orca', off)], null).groups[0]!)).toBe('Killer whales off Vancouver Island');
    const seals = brief([report('s1', '09:00', 'seal', off), report('s2', '10:00', 'seal', off)], null).rest;
    expect(seals[0]!.where).toBe('2 reports, the latest off Vancouver Island');
  });

  test('a group only heard is at its hydrophone', () => {
    const rows = [report('orcasound:bout_1', '09:00', 'orca', {identifiers: ['J pod'], place: 'Andrews Bay', provider_slug: 'orcasound'})];
    expect(lineText(brief(rows, null).groups[0]!)).toBe('J pod heard at Andrews Bay');
  });

  test('a report with no place names none', () => {
    expect(lineText(brief([report('a', '09:00', 'orca', {place: null})], null).groups[0]!)).toBe('Killer whales');
  });
});

describe('other animals', () => {
  test('a new one is a line with its reason; the rest are counted by reports', () => {
    const rows = [
      report('h1', '09:00', 'humpback', {place: 'Haro Strait'}), report('h2', '12:00', 'humpback', {place: 'Rosario Strait'}),
      report('s1', '10:00', 'seal'), report('s2', '10:30', 'seal'), report('s3', '11:00', 'seal'),
    ];
    const b = brief(rows, month({[HW]: ['h1', 'h2'], [SEAL]: ['s1', 's2', 's3']}, {[HW]: 54, [SEAL]: 1}));
    expect(texts(b.novel)).toEqual([['Humpbacks 2 reports, the latest in Rosario Strait', 'the first in 54 days']]);
    expect(b.rest.map(restText)).toEqual(['harbour seals (3 reports)']);
  });

  test('only the species counts as news for them, not a killer whale group a claim names', () => {
    const rows = [report('h1', '09:00', 'humpback')];
    expect(brief(rows, month({[HW]: ['h1'], [JPOD]: ['h1']}, {[HW]: 1, [JPOD]: 40})).novel).toEqual([]);
  });
});

describe('lineFor, which reads b=', () => {
  const rows = [
    report('a', '09:00', 'orca', {segment: 'a'}), report('b', '10:00', 'orca', {segment: 'a'}),
    report('s1', '10:00', 'seal'),
  ];
  const b = brief(rows, null);

  test("finds a group's line by any of its reports, as its first report changes when an earlier one arrives", () => {
    expect(lineFor(b, 'group:a')?.ids).toEqual(['a', 'b']);
    expect(lineFor(b, 'group:b')?.ids).toEqual(['a', 'b']);
  });

  test("finds another animal's line by its name, and nothing for a key that names no line", () => {
    expect(lineFor(b, 'species:Harbour seal')?.ids).toEqual(['s1']);
    expect(lineFor(b, 'group:s1')).toBeNull();
    expect(lineFor(b, 'species:Minke whale')).toBeNull();
  });
});

describe('a real day: 2026-08-12 in the Salish Sea', () => {
  const at = (name: string) => fileURLToPath(new URL(`../scripts/read-path/fixtures/brief/${name}`, import.meta.url));
  const rows = JSON.parse(readFileSync(at('2026-08-12.day.json'), 'utf8')) as BriefReport[];
  const m = JSON.parse(readFileSync(at('2026-08.json'), 'utf8')) as BriefMonth;
  const b = dayBrief(withinRegion(rows as never, regionBySlug('salish-sea').area) as BriefReport[], m, '2026-08-12', 'salish-sea');

  test('reads as the prototype Peter agreed, with the two groups in Carr Inlet as one line', () => {
    expect(texts(b.groups)).toEqual([
      ['Killer whales in Admiralty Inlet', null],
      ['Southern Residents', null],
      ['Southern Residents in Haro Strait', null],
      ['Killer whales in Carr Inlet', null],
      ["Bigg's killer whales (T2B, T73As, T73A2) in Northumberland Channel", 'the T73As: the first in 21 days'],
      ['Killer whales in Puget Sound', null],
      ["Bigg's killer whales (T2B, T73As, T101B, T101) in Stuart Channel", 'the T73As: the first in 21 days'],
      ['Killer whales in Hood Canal', null],
    ]);
    expect(b.groups.find(l => lineText(l) === 'Killer whales in Carr Inlet')?.ids).toHaveLength(4);
    expect(b.novel).toEqual([]);
    // Five more were on the outer coasts, in the box the region was until it became the sea's
    // watershed (decision 022): two seals and two sea otters round Barkley Sound, and a porpoise
    // off the Giants Graveyard. The month's file beside the day's was built with that box, so its
    // gaps for the Salish Sea still name sea otters; no line is made for a thing with no report.
    expect(b.rest.map(restText)).toEqual([
      'harbour seals (13 reports)', 'humpbacks (4 reports)', 'river otters (4 reports)', 'California sea lions (3 reports)',
      'gray whales (3 reports)', 'harbour porpoises (3 reports)', 'elephant seal (1 report)',
      'Steller sea lion (1 report)', 'white-sided dolphin (1 report)',
    ]);
  });
});
