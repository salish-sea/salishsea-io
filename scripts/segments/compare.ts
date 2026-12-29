/**
 * Compare the travel-segment rules in `rules.ts` over real days from the
 * published read-path files (#445, decision 062).
 *
 *   pnpm exec tsx scripts/segments/compare.ts                 # measures since 2022
 *   pnpm exec tsx scripts/segments/compare.ts --since 2025-01-01
 *   pnpm exec tsx scripts/segments/compare.ts --day 2026-09-03 --rules current,nearestEcotype
 *   WATER_MASK=/path/to/water-mask pnpm exec tsx scripts/segments/compare.ts --rules current,seaDistance
 *   pnpm exec tsx scripts/segments/compare.ts --refresh       # re-read the files
 *   pnpm exec tsx scripts/segments/compare.ts --from ~/salishsea-export   # a local build
 *
 * It reads what the map reads (decision 056) through `published.ts`: the calendar's month files for
 * which days have sightings, each such day's file for the sightings, and every
 * individual's links file (the profile page's map of its sightings) for which
 * registered animals a sighting names. `--from` is salishsea.io's read-path
 * directory by default, or a build's export directory on disk. It caches what it
 * read under the system temp directory, so later runs are offline; the first
 * run against salishsea.io makes a few thousand requests.
 *
 * Days are Pacific calendar days, as the map draws them, with no region filter.
 * A sighting names an animal when the animal's page links to it: a code on the
 * sighting or an identification of the animal, or of a matriline it is a living
 * member of (profile-links.sql's individual_occurrences).
 *
 * WHAT THE MEASURES MEAN
 *
 * There is no ground truth, so every measure is a proxy. Where they disagree,
 * look at the days with `--day`.
 * - stranded: a sighting drawn alone although a same-species sighting within
 *   3 km and an hour of it is on a track. The #445 failure.
 * - mixed: tracks containing both a resident and a Bigg's report.
 *   Most reports name neither, so this is a floor.
 * - held-out disagree: links between two sightings that both name registered
 *   animals but share none, counted only between sightings in the half that
 *   the identity rule is never shown (the identityHalfNames row), nor the
 *   branching rules: for these columns they run again, told the animals only
 *   of the sightings in the other half.
 *   Groups join and split, so some of these links are right.
 * - links: for the rules that make chains, each sighting and the one before it
 *   on its track; for the branching rules, each `follows` and `meets` within a
 *   group, which is where they draw the line.
 * - days changed: days whose tracks differ from `previous`, the map's rule
 *   before decision 063.
 * - seaDistance is `current` with the distance by sea (it needs WATER_MASK); to see
 *   which days differ from `current`, run with `--changed`.
 * - branching is the rule that lets tracks branch, separate and meet (decision 134), by sea
 *   (it needs WATER_MASK too), the rule the build runs since salish-2rki.12, given each
 *   sighting's registered animals as the build gives them, so names choose between a fork and a branch's newest report and bar a meet;
 *   branchingNames adds its optional separation by registered animals.
 *   Its groups are the tracks the table measures, and a second table compares it with seaDistance,
 *   today's rule, which the build ran before it: how many days change, its forks (and how many hold one
 *   report), its meets inside a track and joining two, its separations, and how many pairs of
 *   reports on one group both name registered animals and share none.
 *
 *   WATER_MASK=scripts/read-path/fixtures/water-mask/water-mask pnpm exec tsx scripts/segments/compare.ts --rules seaDistance,branching,branchingNames
 */
import {parseArgs} from 'node:util';
import {travelSpeedFor} from '../../src/constants.ts';
import {calendarDate, DEFAULT_FROM, loadRows} from './published.ts';
import {RULES, branchingRule, ecotypesOf, groupsOf, identityPreferred, km, seaDistanceRule, type Rule, type Sighting, type Track} from './rules.ts';
import type {BranchingTracks} from '../../src/segments.ts';

const hour = 60 * 60 * 1000;

const {values: args} = parseArgs({options: {
  since: {type: 'string', default: '2022-01-01'},
  day: {type: 'string'},
  rules: {type: 'string'},
  refresh: {type: 'boolean', default: false},
  changed: {type: 'boolean', default: false},
  from: {type: 'string', default: DEFAULT_FROM},
}});
calendarDate('since', args.since);
if (args.day) calendarDate('day', args.day);

const rows = await loadRows(args.since, {from: args.from, refresh: args.refresh});
const meta = new Map(rows.map(r => [r.id, r]));
const days = new Map<string, Sighting[]>();
for (const r of rows) {
  const s: Sighting = {...r, animals: new Set(r.animals)};
  days.set(r.day, [...(days.get(r.day) ?? []), s]);
}

/** Half the sightings, chosen by a hash of the id, so the split is the same on every run. */
const shown = (s: Sighting) => {
  let h = 0;
  for (const c of s.id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (h & 1) === 0;
};

const rules: Record<string, Rule> = {...RULES, identityHalfNames: identityPreferred(shown)};
// `seaDistance` needs the basemap's water mask: WATER_MASK=<path without .png/.json>.
// The branching rule's whole answer for each day, worked out once for the table and the comparison after it.
const answers = new Map<string, Map<Sighting[], BranchingTracks>>();
const remembered = (name: string, rule: (sightings: Sighting[]) => BranchingTracks) => (sightings: Sighting[]) => {
  const mine = answers.get(name) ?? answers.set(name, new Map()).get(name)!;
  if (!mine.has(sightings)) mine.set(sightings, rule(sightings));
  return mine.get(sightings)!;
};
// For the held-out columns each branching rule runs again, told only the shown half's animals.
const heldOut = new Map<string, (sightings: Sighting[]) => BranchingTracks>();
if (process.env['WATER_MASK']) {
  rules['seaDistance'] = seaDistanceRule(process.env['WATER_MASK']);
  for (const [name, namesSeparation] of [['branching', false], ['branchingNames', true]] as const) {
    const answer = remembered(name, branchingRule(process.env['WATER_MASK'], {animals: (s: Sighting) => s.animals, namesSeparation} as never));
    rules[name] = sightings => groupsOf(sightings, answer(sightings));
    heldOut.set(name, remembered(`${name} held out`, branchingRule(process.env['WATER_MASK'], {animals: (s: Sighting) => shown(s) ? s.animals : [], namesSeparation} as never)));
  }
}
else console.log('seaDistance and branching skipped: set WATER_MASK=<path to water-mask, without .png or .json> to measure by sea');
const selected = args.rules?.split(',') ?? Object.keys(rules);
for (const name of selected) if (!(name in rules)) throw new Error(`No rule "${name}". Rules: ${Object.keys(rules).join(', ')}`);

if (args.day) {
  const day = days.get(args.day);
  if (!day) throw new Error(`No sightings of tracked species on ${args.day}`);
  const label = (s: Sighting) => {
    const {time} = meta.get(s.id)!;
    const said = s.identifiers.length ? s.identifiers.join(',') : (s.taxon.scientific_name.split(' ')[2] ?? '·');
    return `${time} ${said} (${s.location.lon.toFixed(3)},${s.location.lat.toFixed(3)})`;
  };
  for (const name of selected) {
    console.log(`\n${name}`);
    for (const track of rules[name]!(day).toSorted((a, b) => a[0]!.observed_at_ms - b[0]!.observed_at_ms))
      console.log(`  ${track.map(label).join(' → ')}`);
  }
  process.exit(0);
}

function stranded(tracks: Track[]) {
  const onTracks = tracks.filter(t => t.length > 1).flat();
  return tracks.filter(t => t.length === 1).map(t => t[0]!).filter(s =>
    s.taxon.species_id && travelSpeedFor(s.taxon.scientific_name) &&
    onTracks.some(o => o.taxon.species_id === s.taxon.species_id &&
      Math.abs(o.observed_at_ms - s.observed_at_ms) <= hour && km(o, s) <= 3)).length;
}
const mixed = (t: Track) => {
  const e = new Set(t.flatMap(s => [...ecotypesOf(s)]));
  return e.has('resident') && e.has('biggs');
};
/** The links a branching rule draws within its groups: each sighting with what it `follows` and `meets`, the earlier first. */
const linksOf = (sightings: Sighting[], answer: BranchingTracks): [Sighting, Sighting][] => {
  const byId = new Map(sightings.map(s => [s.id, s]));
  return sightings.flatMap(s => {
    const {segment, follows, meets} = answer.reports.get(s.id)!;
    return [follows, meets].filter(id => id !== undefined && answer.reports.get(id)!.segment === segment).map(id => [byId.get(id!)!, s] as [Sighting, Sighting]);
  });
};
const membership = (tracks: Track[]) =>
  new Map(tracks.flatMap(t => { const key = t.map(s => s.id).sort().join('|'); return t.map(s => [s.id, key] as const); }));

const table: Record<string, Record<string, number | string>> = {};
for (const name of selected) {
  const m = {stranded: 0, mixed: 0, 'links >6h': 0, 'links >10km': 0, tracks: 0, alone: 0, 'held-out agree': 0, 'held-out disagree': 0, 'days changed': 0};
  for (const day of days.values()) {
    const tracks = rules[name]!(day);
    m.stranded += stranded(tracks);
    const before = membership(RULES.previous(day)), after = membership(tracks);
    if (day.some(s => before.get(s.id) !== after.get(s.id))) m['days changed']++;
    for (const t of tracks) {
      if (t.length === 1) {
        if (travelSpeedFor(t[0]!.taxon.scientific_name)) m.alone++;
        continue;
      }
      m.tracks++;
      if (mixed(t)) m.mixed++;
    }
    const answer = answers.get(name)?.get(day);
    const chains = (ts: Track[]) => ts.flatMap(t => t.slice(1).map((b, i) => [t[i]!, b] as [Sighting, Sighting]));
    for (const [a, b] of answer ? linksOf(day, answer) : chains(tracks)) {
      if (b.observed_at_ms - a.observed_at_ms > 6 * hour) m['links >6h']++;
      if (km(a, b) > 10) m['links >10km']++;
    }
    for (const [a, b] of answer ? linksOf(day, heldOut.get(name)!(day)) : chains(tracks))
      if (!shown(a) && !shown(b) && a.animals.size && b.animals.size)
        m[[...a.animals].some(x => b.animals.has(x)) ? 'held-out agree' : 'held-out disagree']++;
  }
  table[name] = m;
}
console.log(`${rows.length.toLocaleString()} sightings over ${days.size.toLocaleString()} days since ${args.since}`);
console.table(table);

// The branching rules against today's (seaDistance), as decision 134's acceptance counts them.
const branchings = selected.filter(name => answers.has(name));
if (branchings.length && rules['seaDistance']) {
  const pairs = (tracks: Track[]) => {
    const out = new Map<string, boolean>();
    for (const t of tracks) {
      const named = t.filter(s => s.animals.size);
      for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
        const [a, b] = [named[i]!, named[j]!];
        out.set(a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`, ![...a.animals].some(x => b.animals.has(x)));
      }
    }
    return out;
  };
  const byGroup = (tracks: Track[]) => tracks.map(t => t.map(s => s.id).sort().join()).sort().join('|');
  const comparison: Record<string, Record<string, number | string>> = {};
  for (const name of ['seaDistance', ...branchings]) {
    const m: Record<string, number | string> = {'days that change': 0, forks: 0, 'forks of one report': 0, 'meets inside a track': 0, 'meets joining two': 0,
      'meets where the branch resumes': 0, 'separated by distance': 0, 'separated by names': 0, 'forks undone (ecotypes)': 0, 'tracks of 2+': 0,
      'named pairs': 0, 'named pairs sharing none': 0, 'newly sharing pairs': 0, 'of them sharing none': 0, 'days with those': 0, 'groups naming both ecotypes': 0};
    const add = (k: string, n: number) => { m[k] = (m[k] as number) + n; };
    for (const day of days.values()) {
      const today = rules['seaDistance']!(day), tracks = rules[name]!(day);
      const answer = answers.get(name)?.get(day);
      if (answer) {
        if (answer.forks.length || answer.meets.length || byGroup(today) !== byGroup(tracks)) add('days that change', 1);
        add('forks', answer.forks.length);
        add('forks of one report', answer.forks.filter(f => f.reports === 1).length);
        add('meets inside a track', answer.meets.filter(x => !x.joinsTracks).length);
        add('meets joining two', answer.meets.filter(x => x.joinsTracks).length);
        add('meets where the branch resumes', answer.meets.filter(x => x.resumes).length);
        add('separated by distance', answer.separations.filter(x => x.why === 'distance').length);
        add('separated by names', answer.separations.filter(x => x.why === 'names').length);
        add('forks undone (ecotypes)', answer.unlinked.length);
      }
      add('tracks of 2+', tracks.filter(t => t.length > 1).length);
      add('groups naming both ecotypes', tracks.filter(mixed).length);
      const before = pairs(today), after = pairs(tracks);
      let newlyNone = 0;
      for (const [k, none] of after) {
        add('named pairs', 1);
        if (none) add('named pairs sharing none', 1);
        if (!before.has(k)) { add('newly sharing pairs', 1); if (none) { add('of them sharing none', 1); newlyNone++; } }
      }
      if (newlyNone) add('days with those', 1);
    }
    comparison[name] = m;
  }
  console.log('\nthe branching rules against seaDistance, the rule the build ran before them (decision 134)');
  console.table(comparison);
}

// The days whose tracks differ between the first selected rule and the second (--changed).
if (args.changed && selected.length >= 2) {
  const [a, b] = [selected[0]!, selected[1]!];
  console.log(`\ndays whose tracks differ between ${a} and ${b}: day, segments (${a} -> ${b}), reports moved`);
  let changed = 0;
  for (const [day, sightings] of [...days].toSorted(([x], [y]) => x < y ? -1 : 1)) {
    const before = rules[a]!(sightings), after = rules[b]!(sightings);
    const was = membership(before), now = membership(after);
    const moved = sightings.filter(s => was.get(s.id) !== now.get(s.id)).length;
    if (!moved) continue;
    changed++;
    console.log(`${day}  ${before.length} -> ${after.length}  ${moved}`);
  }
  console.log(`${changed} days differ`);
}
