/**
 * Finds the places a sighting's text names, from the lists of places it is given: the basemap's
 * place lists (src/places.ts), small communities and shore parks, confirmed abbreviations and
 * ferry routes (salish-quqf.8). It reads no files, so the build, the browser and the Facebook demo
 * can share it; their loaders read the lists and pass them in.
 *
 * Moved here from the Facebook demo (tools/facebook-demo/places.mjs), and changed since one scored
 * step at a time; src/place-finder.test.ts records how it scores, and src/place-finder.rules.test.ts
 * tests its rules.
 */

import { placeHref, type Place } from './places.ts';

/** A place the finder can find: a listed place, or a small community or a shore park. */
export type FinderPlace = Place & {
    /** A small community from GNIS (decision 119): found only after a word that places something. */
    community?: boolean,
    /** A shore park (decision 119), with the short forms of its name reporters use. */
    park?: boolean,
    shortNames?: string[],
};

/**
 * An abbreviation a person has confirmed (data/abbreviations.tsv): one for a place, or a word
 * that places what follows it, as "near" does ("IVO", in the vicinity of).
 */
export type Abbreviation = {abbreviation: string, place: string, terminal: boolean} | {abbreviation: string, placing: true};

/** A ferry route reporters name by one of its terminals (data/ferry-routes.tsv). */
export type FerryRoute = {name: string, route: string, terminals: string[], /** The boat's own name ("Coho"), which names the route without "ferry". */ boat?: boolean};

/** A place the text names: a listed one with its position, a ferry route, or a name no list holds. */
export type Found = {
    name: string,
    kind?: string,
    lon?: number,
    lat?: number,
    href?: string,
    /** How many listed places have this name. */
    alike?: number,
    route?: string,
    line?: [number, number][],
    abbreviation?: string,
    /** How the text spelled a name it read as a listed one ("Elliot Bay"). */
    written?: string,
    unknown?: true,
    /** Where the text mentions it, as [start, end) offsets, in text order. */
    spans: [number, number][],
    /** The role the place plays at each mention, in the order of `spans` (salish-i1a.3.13). */
    roles: Role[],
    /**
     * Every listed place of the name, the first of which gives `kind`, `lon` and `lat`: two Stuart
     * Islands, or Orcas Island the island and the ferry terminal. Which the text means is not chosen
     * here (salish-i1a.3.6).
     */
    places?: readonly FinderPlace[],
};

// Words a sighting uses for something else: "Orcas" is the whales far more often than Orcas Island.
// Words that are left when "Island" or "Passage" is dropped but that a report uses as words:
// "from Boston Harbor" is not Harbor Island, "East of mid" is not East Passage.
const COMMON_WORDS = new Set(['harbor', 'harbour', 'sea', 'east', 'west', 'north', 'south', 'mid', 'middle', 'main', 'long', 'big', 'little',
  'sand', 'rock', 'center', 'centre', 'port', 'bay', 'point', 'head', 'river', 'lake', 'deer', 'bird', 'seal', 'orca', 'whale', 'sunset', 'twin', 'false']);

// Organisations whose names hold place-like words: "Puget Sound Express" is a whale-watching
// company (and a ferry terminal in OpenStreetMap), "Pacific Whale Watch Association" is not Pacific.
const ORGANISATIONS = ['Puget Sound Express', 'Pacific Whale Watch Association', 'Orca Network', 'Orca Behavior Institute', 'Center for Whale Research', 'Sound Action', 'Puget Sound Whale Watchers', 'Island Adventures', 'San Juan Safaris'];

const NOT_PLACES = new Set(['orca', 'orcas', 'whale', 'whales', 'humpback', 'humpbacks', 'gray', 'grey', 'minke', 'transient', 'transients', 'resident', 'residents']);

const words = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Words that say where on a place, not another place: "Dana Passage Mid Channel".
const WHERE_ON = new Set(['mid', 'middle', 'center', 'centre', 'channel', 'side', 'shore', 'end', 'north', 'south', 'east', 'west']);
// A listed name made only of such words is not read as a name, because a report that writes them
// means part of some other place. The basemap lists a water "South End" on the outer coast, and
// "the south end of Fox Island" is not about it; "Middle Channel" is likewise the middle of
// whichever channel the report is about.
const saysOnlyWhere = (key: string) => key.split(' ').every((w) => WHERE_ON.has(w));

// The generic words a park's name leaves when shortened, which are no park's short name: "Marine"
// for Marine Park would be "of Marine Mammals".
const PARK_WORDS = new Set(['state', 'county', 'beach', 'waterfront', 'marine', 'overlook', 'memorial', 'regional', 'city', 'park']);

/** A function from a text to the places it names, from the places, abbreviations and ferry routes given. */
export function placeFinder(places: readonly FinderPlace[], abbreviations: readonly Abbreviation[] = [], ferryRoutes: readonly FerryRoute[] = []): (text: string) => Found[] {
  const byName = new Map<string, FinderPlace[]>();
  const theKeys = new Set<string>();
  for (const p of places) {
    for (const name of [p.name, ...p.otherNames]) {
      // Reporters drop the generic word: "Camano" for Camano Island, "Saratoga" for Saratoga Passage.
      // Only from a place's own name, never a ferry terminal's (its other names include whole
      // island names: "San Juan Island"), and never when what is left is an ordinary word.
      const short = name === p.name && p.kind !== 'ferry_terminal' ? /^(.+) (island|passage)$/i.exec(name)?.[1] : null;
      // and "The": "Narrows" for The Narrows, a water, but only standing alone (theKeys)
      const the = name === p.name && p.kind === 'water' ? /^the (.+)$/i.exec(name)?.[1] : null;
      if (the && !COMMON_WORDS.has(words(the))) theKeys.add(words(the));
      for (const key of [words(name), short && !COMMON_WORDS.has(words(short)) && words(short), the && !COMMON_WORDS.has(words(the)) && words(the)]) {
        if (!key || NOT_PLACES.has(key) || saysOnlyWhere(key)) continue;
        const list = byName.get(key) ?? [];
        if (!list.includes(p)) list.push(p);
        byName.set(key, list);
      }
    }
  }
  // A park's short forms ("stamm", "constellation"), where no listed place already has the name.
  const shortKeys = new Set<string>();
  // "Alki" is Alki Point's, though only islands' and passages' short names are found: a park may not take it.
  const stems = new Set(places.filter((p) => !p.park).map((p) => words(p.name).split(' ').slice(0, -1).join(' ')).filter(Boolean));
  for (const p of places.filter((p) => p.park))
    for (const n of p.shortNames ?? []) {
      const key = words(n);
      if (NOT_PLACES.has(key) || saysOnlyWhere(key) || COMMON_WORDS.has(key) || PARK_WORDS.has(key) || DIRECTION_WORDS.has(key) || stems.has(key) || (byName.has(key) && !shortKeys.has(key))) continue;
      const list = byName.get(key) ?? [];
      if (!list.includes(p)) list.push(p);
      byName.set(key, list);
      shortKeys.add(key);
    }
  // Each name's places, those it is the name of before those that only list it, and a terminal
  // last: "San Juan Island" is the island before Friday Harbor's terminal, which lists the island
  // among its other names, and "Orcas Island" the island before its terminal.
  for (const [key, list] of byName) {
    const rank = (p: FinderPlace) => (key === words(p.name) || key === words(p.name).replace(/ (?:island|passage)$/, '').replace(/^the /, '') || shortKeys.has(key) ? 0 : 2)
      + (p.kind === 'ferry_terminal' ? 1 : 0);
    list.sort((a, b) => rank(a) - rank(b));
    // A town or village named for the island it stands on gives way to the island: "Vashon" in a
    // report is Vashon Island far more often than the town on it, and so for Mayne, Galiano, Guemes
    // and Gabriola. Not a city ("Vancouver"), and not one far from the island (Newcastle).
    const town = list[0];
    const island = town && TOWNS.has(town.kind) ? list.find((p) => p.kind === 'island' && roughKm(town, p) <= ISLAND_TOWN_KM) : undefined;
    if (island && town)
      list.splice(list.indexOf(island), 1), list.unshift(island);
  }
  const keys = [...byName.keys()].sort((a, b) => b.length - a.length);
  const parkName = (key: string) => !shortKeys.has(key) && !!byName.get(key)?.every((p) => p.park);
  // A ferry route as a line between its terminals, found among the places listed as ferry terminals.
  const terminal = (name: string) => places.find((p) => p.kind === 'ferry_terminal' && p.name === name);
  const routes = ferryRoutes.map((f) => ({ ...f, ends: f.terminals.map(terminal) }))
    .filter((f): f is FerryRoute & {ends: FinderPlace[]} => f.ends.length >= 2 && f.ends.every(Boolean));

  // A listed name that an unknown one is a spelling of: the same word for a kind of place
  // ("Pt" is "Point"), and the words before it the same but for one letter added, dropped,
  // changed or swapped, in a name of five letters or more ("Harsteine Island", "Elliot Bay").
  // Only when exactly one listed name is that close.
  const byKind = new Map<string, FinderPlace[]>();
  for (const p of places.filter((p) => / /.test(p.name) && !p.community && !p.park && !saysOnlyWhere(words(p.name)))) {
    const k = kindWord(p.name);
    (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(p);
  }
  // A small community's name is often a person's ("Thanks Eldon!", "Victor saw them"), so it
  // counts only when capitalised and after a word that places something: "toward Eglon", "at Richmond beach".
  const community = (key: string) => !!byName.get(key)?.every((p) => p.community);
  const spelledAlike = (written: string): FinderPlace | null => {
    const kind = kindWord(written);
    const rest = words(written).split(' ').slice(0, -1).join(' ');
    const near = (byKind.get(kind) ?? []).filter((p) => {
      const r = words(p.name).split(' ').slice(0, -1).join(' ');
      return rest === r || (r.length >= 5 && withinOneEdit(rest, r));
    });
    const names = new Set(near.map((p) => p.name));
    // the first of that name's places, in the order every name's places are ranked above
    return names.size === 1 ? byName.get(words(near[0]!.name))?.[0] ?? near[0]! : null;
  };

  // The confirmed placing words ("IVO"): one in capitals as written, one with lower case in any case.
  const placingWords = abbreviations.filter((a) => 'placing' in a).map((a) => ({
    size: a.abbreviation.split(/\s+/).length,
    word: new RegExp(`^${escape(a.abbreviation).replace(/\s+/g, '[ \\t]+')}$`, /\p{Ll}/u.test(a.abbreviation) ? 'iu' : 'u'),
    before: new RegExp(`(?:^|[^\\p{L}])${escape(a.abbreviation)}[ \\t]+(?:the[ \\t]+)?$`, /\p{Ll}/u.test(a.abbreviation) ? 'iu' : 'u'),
  }));
  const placingWord = (w: string) => placingWords.some((p) => p.word.test(w));
  // How many of a name's first words are a placing word or phrase ("IVO", "vicinity of"), or 0.
  const placingAt = (name: readonly string[]) => placingWords.find((p) => p.word.test(name.slice(0, p.size).join(' ')))?.size ?? 0;
  // Within this distance, a town or city named right after a place is the town that place is in.
  const LOCALITY_KM = 15;

  return (text: string): Found[] => {
    const placed = (i: number) => {
      if (!/\p{Lu}/u.test(text[i] ?? '')) return false;
      const before = text.slice(Math.max(0, i - 40), i);
      return PLACING.test(before) || placingWords.some((p) => p.before.test(before));
    };
    // Whether a listed name at this point of the text counts: a community's only where placed,
    // and so is a park's short form ("from Stamm").
    // "Narrows" is The Narrows only standing alone: "Tacoma Narrows" and "Washington Narrows" are names of their own.
    const named = (i: number) => { const w = /(\p{Lu}[\p{L}'’]*)[ \t]+$/u.exec(text.slice(Math.max(0, i - 30), i))?.[1]; return !!w && !LEADING.has(w.toLowerCase()) && !MORE_PLACING.has(w.toLowerCase()) && !placingWord(w); };
    const counts = (key: string, i: number) => (!(community(key) || shortKeys.has(key)) || placed(i)) && !(theKeys.has(key) && named(i));
    const hay = ` ${words(text)} `;
    // a place's roles are given once all its mentions are found
    type Finding = Omit<Found, 'roles'> & {key: string, roles?: Role[]};
    const found: Finding[] = [];
    // A mention of a place already found adds to its spans.
    const mention = (f: Finding, spans: [number, number][]) => { f.spans.push(...spans); };
    const taken: [number, number][] = []; // [start, end) of each mention already accounted for
    const overlaps = (a: number, b: number) => taken.some(([s, e]) => a < e && s < b);
    // An organisation's name is not a place; hide it first.
    for (const o of ORGANISATIONS)
      for (const m of text.matchAll(new RegExp(`(?<![\\p{L}])${escape(o)}(?![\\p{L}])`, 'giu'))) taken.push(span(m));
    // An observer's name in the credits is not a place: "(Marla Smith)" is not Smith Island, nor
    // "(Clinton Duckworth)" Clinton. Nearly all of Orca Network's reports end with their credits in
    // parentheses, and a commenter on Facebook puts places there too: "(Whidbey)", "(off Camano)",
    // "(Point No Point Lighthouse)". So nothing in parentheses is hidden as a whole. A one-word name
    // found there is a person's when a capitalised word that is no place's name stands next to it,
    // as a first name or a surname does. A group a cut-off text leaves open ends at the line.
    const groups = [...text.matchAll(/\([^()\n]*(?:\)|(?=\n)|$)/g)].map(span);
    const personWord = (w: string | undefined) => !!w && (/\p{Ll}/u.test(w) || /^\p{Lu}\.?$/u.test(w)) && !byName.has(words(w))
      && !KIND_WORD.test(w) && !LEADING.has(w.toLowerCase());
    const inCredits = (a: number, b: number) => {
      const g = groups.find(([s, e]) => s < a && b <= e);
      if (!g) return false;
      const before = /(\p{Lu}[\p{L}\p{M}'’.]*)[ \t-]+$/u.exec(text.slice(g[0] + 1, a))?.[1];
      const after = /^[ \t-]+(\p{Lu}[\p{L}\p{M}'’.]*)/u.exec(text.slice(b, g[1]))?.[1];
      // initials before a surname, "(MC Spencer)", but not a direction after a place, "(Camano NB)"
      const initials = !!before && /^\p{Lu}{2,3}$/u.test(before) && !COMPASS.test(before);
      return personWord(before) || initials || personWord(after);
    };
    const known = (p: FinderPlace, where: readonly FinderPlace[], spans: [number, number][], extra: Partial<Found> = {}): Omit<Found, 'roles'> =>
      ({ name: p.name, kind: p.kind, lon: p.lon, lat: p.lat, href: placeHref(p), alike: where.length, ...extra, spans: [...spans], places: [p, ...where.filter((x) => x !== p)] });
    // "Kingston ferry" is the boat on the Edmonds–Kingston route, so somewhere along that
    // crossing, not the town; "Kingston ferry terminal" or "dock" is the terminal itself. Another
    // name of the same route beside it is part of the mention: "Mukilteo/Clinton ferry lanes",
    // "Kingston Edmonds ferry run", "Edmonds to Kingston ferry" (salish-i1a.3.18.4). A name of two
    // routes ("Vashon", at each end of the island) names one only beside the other's: "Vashon
    // ferry" alone is read as the island, whose area takes in both crossings.
    for (const f of routes) {
      const others = routes.filter((g) => g.route === f.route && g.name !== f.name).map((g) => escape(g.name)).join('|');
      const twoRoutes = routes.some((g) => g.name === f.name && g.route !== f.route);
      const join = `[ \\t]*(?:[/&–-]|and(?![\\p{L}])|to(?![\\p{L}]))?[ \\t]*`;
      const pair = others ? `(?:(?:${others})${join}${escape(f.name)}|${escape(f.name)}${join}(?:${others}))` : escape(f.name);
      const names = twoRoutes ? pair : others ? `(?:${pair}|${escape(f.name)})` : pair;
      const re = new RegExp(`(?<![\\p{L}])${names}[ \\t]+ferr(?:y|ies)(?![ \\t]+(?:terminal|dock)(?![\\p{L}]))(?![\\p{L}])`, 'giu');
      // A boat's own name ("the Coho", "Black Ball") names its route without "ferry" after it:
      // written as a name ("Coho" or "COHO", not "coho"), and not the salmon ("Coho salmon"), the
      // start of a longer name ("Coho Point"), or part of a ferry phrase already found (salish-i1a.3.18.6).
      const boat = f.boat
        ? [...text.matchAll(new RegExp(`(?<![\\p{L}])${escape(f.name)}(?![\\p{L}])`, 'giu'))].filter((m) =>
          /^\p{Lu}/u.test(m[0]) && !startsLongerName(text, m.index! + m[0].length, NOT_BOATS)) : [];
      const spans: [number, number][] = [];
      for (const [a, b] of [...text.matchAll(re), ...boat].map(span))
        if (!overlaps(a, b) && !spans.some(([c, d]) => a < d && c < b)) spans.push([a, b]);
      if (!spans.length) continue;
      taken.push(...spans); // every mention, even of a route already found by its other terminal
      const had = found.find((x) => x.route === f.route);
      if (had) { mention(had, spans); continue; }
      const lon = f.ends.reduce((a, e) => a + e.lon, 0) / f.ends.length, lat = f.ends.reduce((a, e) => a + e.lat, 0) / f.ends.length;
      found.push({ key: `route:${f.route}`, name: `${f.route} ferry`, kind: 'ferry route', route: f.route, line: f.ends.map((e): [number, number] => [e.lon, e.lat]),
        lon, lat, href: placeHref({ lon, lat, zoom: 11 }), alike: 1, spans: [...spans] });
    }
    // "Kingston Ferry Terminal" or "dock": the terminal, before it can look like an unknown name.
    for (const t of places.filter((p) => p.kind === 'ferry_terminal')) {
      const re = new RegExp(`(?<![\\p{L}])${escape(t.name)}[ \\t]+ferr(?:y|ies)[ \\t]+(?:terminal|dock)(?![\\p{L}])`, 'giu');
      const spans = [...text.matchAll(re)].map(span).filter(([a, b]) => !overlaps(a, b));
      if (!spans.length) continue;
      taken.push(...spans);
      const key = words(t.name);
      const had = found.find((x) => x.key === key || x.places?.[0] === t);
      if (had) mention(had, spans);
      else found.push({ key, ...known(t, byName.get(key) ?? [t], spans) });
    }
    // An abbreviation that is also how a word of a name or a time zone is written is not the place
    // there: "PT DEFIANCE" and "OFF PT. WILSON" (reports in capitals) are the points, and "1pm PT"
    // is Pacific Time. None of Maplify's 21,605 published reports wrote PT so (2026-12-02): all 16
    // are Port Townsend, mostly its hydrophone.
    const namesAWord = (abbreviation: string, from: number, to: number): boolean => {
      const word = NAME_WORDS[abbreviation.toLowerCase()];
      if (word) {
        const next = /^[ \t]*\.?[ \t]*((?:\p{L}+[ \t]*){1,3})/u.exec(text.slice(to))?.[1]?.trim().split(/[ \t]+/) ?? [];
        if (next.some((_, i) => byName.has(words(`${word} ${next.slice(0, i + 1).join(' ')}`)))) return true;
      }
      return TIME_ZONES.has(abbreviation) && CLOCK_TIME_BEFORE.test(text.slice(Math.max(0, from - 16), from));
    };
    // A confirmed abbreviation, in capitals as written: "PNP" for Point No Point.
    // A code in capitals must be written so ("LPZ"); one with lower case is a phrase, in any case ("the hook").
    for (const a of abbreviations) {
      if ('placing' in a) continue;
      const { abbreviation, place, terminal } = a;
      const where = byName.get(words(place));
      // A terminal's code means the terminal, not the town or island of its name.
      // An entry is one name, so a later plain "Orcas Island" adds its span to the terminal's entry
      // found here; `places` holds both, and which the text means is salish-i1a.3.6's to choose.
      const p = terminal ? where?.find((x) => x.kind === 'ferry_terminal') : where?.[0];
      if (!p) continue;
      const flags = /\p{Ll}/u.test(abbreviation) ? 'giu' : 'gu';
      const spans = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escape(abbreviation)}(?![\\p{L}\\p{N}])`, flags))]
        .filter((m) => !namesAWord(abbreviation, m.index, m.index + m[0].length))
        .map(span).filter(([a, b]) => !overlaps(a, b));
      if (!spans.length) continue;
      taken.push(...spans);
      const had = found.find((x) => (x.key === words(place) && x.kind === p.kind) || x.places?.[0] === p);
      if (had) mention(had, spans);
      else found.push({ key: words(place), ...known(p, where!, spans, { abbreviation }) });
    }
    // A name the text gives that ends in a word for a kind of place ("Richmond Beach") but
    // that the gazetteers lack is shown as unknown, not as a shorter name inside it ("Richmond").
    for (const m of text.matchAll(NAMED_PLACE)) {
      const name: string[] = m[0].replace(/\s+/g, ' ').split(' ');
      // A known name at its end is the place, and the words before it are the sentence's:
      // "Hugging Camano Island", "North Pender Island". The known names are found below.
      const runAt = starts(m[0], name).map((o) => m.index + o);
      if (name.some((_, i) => byName.has(words(name.slice(i).join(' '))) && counts(words(name.slice(i).join(' ')), runAt[i]!))) continue;
      // Nor is it unknown when it begins with a whole known name of a kind of place and the
      // rest only says where on it ("Dana Passage Mid Channel"); "Elliott Bay Marina" is another place.
      if (name.some((_, i) => i >= 1 && i < name.length - 1 && KIND_WORD.test(name[i]!) && byName.has(words(name.slice(0, i + 1).join(' ')))
        && name.slice(i + 1).every((w) => WHERE_ON.has(w.toLowerCase())))) continue;
      if (overlaps(m.index, m.index + m[0].length)) continue; // a route or an abbreviation already found there
      // The listed name it may be: with its first words in lower case before the run ("port
      // Angeles harbor"), or a tail of the run after the sentence's words ("Hugging Camamo
      // Island"), and written a little differently ("Alki Pt", "Elliot Bay"). The longest wins.
      const before = text.slice(0, m.index).match(/(?:\p{L}+[ \t]+){1,2}$/u)?.[0] ?? '';
      const lower = before.trim().split(/\s+/).filter(Boolean);
      const lowerAt = starts(before, lower).map((o) => m.index - before.length + o);
      const tails = [...lower.map((_, i) => ({ said: [...lower.slice(i), ...name], at: lowerAt[i] })),
        ...name.slice(0, -1).map((_, j) => ({ said: name.slice(j), at: runAt[j] }))];
      let reading: 'listed' | {alike: FinderPlace, written: string, at: number} | null = null;
      for (const { said, at } of tails) {
        const w = said.join(' ');
        if (byName.has(words(w)) && counts(words(w), at!)) { reading = 'listed'; break; } // found as a listed name below
        if (byName.has(words(w))) continue; // a community not placed: an unknown name, as before it was listed
        const alike = spelledAlike(w);
        // not where an abbreviation or a route already took part of it
        if (alike && !overlaps(at!, m.index + m[0].length)) { reading = { alike, written: w, at: at! }; break; }
      }
      if (reading === 'listed') continue;
      if (reading) {
        const at: [number, number] = [reading.at, m.index + m[0].length];
        taken.push(at);
        const k = words(reading.alike.name);
        const had = found.find((f) => f.key === k);
        if (had) mention(had, [at]);
        else found.push({ key: k, ...known(reading.alike, byName.get(k) ?? [reading.alike], [at], { written: reading.written }) });
        continue;
      }
      // A capitalised word before an unknown name is often the start of a sentence: "Off Richmond Beach".
      let dropped = 0;
      for (;;) {
        const n = LEADING.has(name[0]!.toLowerCase()) ? 1 : placingAt(name);
        if (!n || name.length - n < 2) break;
        name.splice(0, n); dropped += n;
      }
      const written = name.join(' ');
      const key = words(written);
      const at: [number, number] = [runAt[dropped]!, m.index + m[0].length];
      taken.push(at);
      const had = found.find((f) => f.key === key);
      if (had) mention(had, [at]);
      else found.push({ key, name: written, unknown: true, spans: [at] });
    }
    for (const key of keys) {
      if (!hay.includes(` ${key} `)) continue;
      // A mention counts unless a longer name already covers it ("Camano" in "Camano Head",
      // "Richmond" in "Richmond Beach"); another mention of it elsewhere in the text still counts.
      // One word must be capitalised in the text, as a name is: "Camano", not "point".
      const spans = [...text.matchAll(mentionOf(key))]
        // A park's full name is capitalised as written ("Marine Park", not "a marine park"); a short form after a placing word needn't be.
        .filter((m) => ((key.includes(' ') && !parkName(key)) || /\p{Lu}/u.test(m[0][0]!)) && counts(key, m.index)
          // and a short form may be the start of a longer name: "Lions Gate".
          && !(shortKeys.has(key) && startsLongerName(text, m.index + m[0].length, undefined, PARK_WORDS)))
        .map(span)
        .filter(([a, b]) => !overlaps(a, b) && (key.includes(' ') || !inCredits(a, b)));
      if (!spans.length) continue;
      taken.push(...spans); // a mention of a name already found still covers its shorter names ("Lopez" in "Lopez Island")
      const where = byName.get(key)!;
      // A name shown as unknown where it wasn't placed is known once a later mention places it.
      const had = found.findIndex((f) => f.key === key);
      // The same place under another of its names ("Maury" in "Maury side" after "Maury Island").
      // Either way round: an alias read first gives one Stuart Island, the full name read after it both.
      const same = found.find((f) => !f.unknown && (f.places?.includes(where[0]!) || where.includes(f.places?.[0]!)));
      if (had >= 0 && found[had]!.unknown && same) { mention(same, [...found[had]!.spans, ...spans]); found.splice(had, 1); }
      else if (had >= 0 && found[had]!.unknown) found[had] = { key, ...known(where[0]!, where, [...found[had]!.spans, ...spans]) };
      else if (had >= 0) mention(found[had]!, spans);
      else if (same) {
        // its places are those of both names: one Stuart Island under an alias, both under the name
        mention(same, spans);
        same.places = [...same.places!, ...where.filter((p) => !same.places!.includes(p))];
        same.alike = same.places.length;
      }
      else found.push({ key, ...known(where[0]!, where, spans) });
    }
    // A town or city named right after a place within it says where that place is, and is not a
    // second place: "Constellation Park West Seattle" is the park, not Seattle as well. Only a
    // comma or a compass word may come between, and only a mention so placed is dropped.
    for (let i = found.length - 1; i >= 0; i--) {
      const town = found[i]!;
      if (!town.kind || !LOCALITIES.has(town.kind) || town.lon === undefined || town.lat === undefined) continue;
      const within = found.filter((f) => f !== town && !f.unknown && f.kind && !LOCALITIES.has(f.kind) && f.lon !== undefined && f.lat !== undefined
        && roughKm({lon: f.lon, lat: f.lat}, {lon: town.lon!, lat: town.lat!}) <= LOCALITY_KM);
      town.spans = town.spans.filter(([a]) => !within.some((f) => f.spans.some(([, e]) => e <= a && LOCALITY_GAP.test(text.slice(e, a)))));
      if (!town.spans.length) found.splice(i, 1);
    }
    // In the order the text first mentions them, each with its mentions in text order.
    for (const f of found) f.spans.sort((a, b) => a[0] - b[0]);
    return found.sort((a, b) => a.spans[0]![0] - b.spans[0]![0])
      .map(({ key: _, ...rest }) => ({ ...rest, roles: rest.spans.map(([a, b]) => roleAt(text, a, b)) }));
  };
}

// The text's mentions of a name, as words() reads it: any punctuation between its words,
// and an apostrophe allowed inside one ("Smiths" is "Smith's").
function mentionOf(key: string): RegExp {
  const word = (w: string) => [...w].map(escape).join("['’]?");
  // Between its words, anything but a line break or the end of a sentence; a full stop only after
  // the short words of names, as in "St. Helens" or "Pt. Defiance", so "Back in Port. Angeles was next" is not Port Angeles.
  const between = (w: string) => /^(?:st|pt|mt|ft)$/.test(w) ? '\\.?[^\\p{L}\\p{N}\\n\\r.!?]+' : '[^\\p{L}\\p{N}\\n\\r.!?]+';
  const ws = key.split(' ');
  return new RegExp(`(?<![\\p{L}\\p{N}])${ws.map((w, i) => word(w) + (i < ws.length - 1 ? between(w) : '')).join('')}(?![\\p{L}\\p{N}])`, 'giu');
}

// One to three capitalised words, then a word for a kind of place: capitalised, or in lower
// case if it nearly always ends a name ("Boston harbor"), but not "ferry" or "dock", which
// often follow a town's name ("Clinton ferry").
const KINDS = 'Beach|Point|Pt|Bay|Park|Head|Harbor|Harbour|Island|Spit|Reef|Rocks?|Light|Lighthouse|Pass|Passage|Narrows|Cove|Inlet|Landing|Marina|Pier|Dock|Creek|River|Lagoon|Ferry|Terminal|Sound|Channel|Strait|Lake';
const LOWER_KINDS = 'beach|point|bay|head|harbor|harbour|island|spit|reef|passage|narrows|cove|inlet|lagoon|sound|channel|strait';
// A full stop ends a sentence, so it can't join two names ("Richmond Beach. Alki Point."),
// except in "St.".
// Nor can a line break: each line of a post is its own report.
const NAMED_PLACE = new RegExp(`(?<![\\p{L}])(?:(?:St\\.|\\p{Lu}[\\p{L}'’]*)[ \\t]+){1,3}(?:${KINDS}|${LOWER_KINDS})(?![\\p{L}])`, 'gu');

const LEADING = new Set(['off', 'at', 'near', 'in', 'on', 'from', 'by', 'of', 'the', 'to', 'past', 'around', 'toward', 'towards', 'between', 'just', 'north', 'south', 'east', 'west', 'heading', 'headed', 'passing', 'leaving', 'entering', 'inside', 'outside', 'and', 'still', 'now']);

// Where each of a string's words starts in it, taking them in order.
const starts = (str: string, ws: string[]) => { let o = 0; return ws.map((w) => (o = str.indexOf(w, o), o += w.length, o - w.length)); };
// A word that places what follows it, then perhaps "the", at the end of the text before a name.
// "And" places only in "between X and": "Thanks Pat and Eldon" names people.
const PLACING = /(?:^|[^\p{L}])(?:off|near|at|from|past|by|of|around|rounding|between|to|toward|towards|outside|passing|passed|abeam|in|into|across|between[ \t]+\S+(?:[ \t]+\S+){0,2}[ \t]+and)[ \t]+(?:the[ \t]+)?$/iu;
const DIRECTION_WORDS = new Set(['north', 'south', 'east', 'west', 'upper', 'lower', 'old', 'new']);
const TOWNS = new Set(['town', 'village', 'hamlet']);
// The kinds of place that a place named before them can lie within, and what may come between:
// "Alki Point, Seattle", "Constellation Park West Seattle". The word for the place's kind may
// come first, where the place was found by a short form: "Constellation" in "Constellation Park".
const LOCALITIES = new Set(['city', 'town', 'village', 'hamlet', 'community']);
const LOCALITY_GAP = new RegExp(`^(?:[ \\t]+(?:${KINDS}))?[ \\t]*,?[ \\t]*(?:(?:north|south|east|west|n|s|e|w)[ \\t]+)?$`, 'iu');
// Placing words that may start a sentence before a name, beyond LEADING's: "Into Narrows".
const MORE_PLACING = new Set(['into', 'abeam', 'rounding', 'passed', 'across', 'towards', 'toward']);
const ISLAND_TOWN_KM = 10;
// Distance in km on a plane, close enough to tell 5 km from 200.
const roughKm = (a: {lon: number, lat: number}, b: {lon: number, lat: number}) =>
  Math.hypot((a.lon - b.lon) * 111.2 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180), (a.lat - b.lat) * 111.2);
const COMPASS = /^(?:[NSEW]|NE|NW|SE|SW|NB|SB|EB|WB|NNE|NNW|SSE|SSW|ENE|ESE|WNW|WSW)$/;
const KIND_WORD = new RegExp(`^(?:${KINDS})$`, 'i');
// Words that may follow a name without being part of a longer one: where the animals went or how.
const TRAVEL = new Set([...LEADING, ...MORE_PLACING, ...DIRECTION_WORDS, 'moving', 'travelling', 'traveling', 'going', 'swimming', 'milling', 'northbound',
  'southbound', 'eastbound', 'westbound', 'side', 'shore', 'end', 'mid', 'channel', 'area', 'with', 'was', 'is', 'are', 'were', 'reported', 'today', 'this']);
// What a fish or its season is called, which a boat named for it is not: "Coho salmon", "the coho run".
const NOT_BOATS = /^(?:salmon|run|runs|ferry|ferries)$/i;

/**
 * Whether the word after a short name continues it into a longer one, as "Gate" does "Lions"
 * (a park's short name) and "Point" does "Coho" (a boat's): a word for a kind of place in any case
 * ("Coho point"), one of `also`, or a capitalised word that is no compass point, direction or word
 * of travel ("Coho NB" and "Coho heading north" are the boat). In a line written in capitals,
 * where every word is capitalised, only a word for a kind of place or one of `also` counts. A word
 * of the place's own name (`own`: a park's "park" in "Emma Schmitz park") continues nothing.
 */
function startsLongerName(text: string, end: number, also?: RegExp, own?: ReadonlySet<string>): boolean {
  const next = /^(?:[ \t]+|-)([\p{L}'’]+)/u.exec(text.slice(end))?.[1]; // "Coho Point" or "Coho-Point"
  if (!next || own?.has(next.toLowerCase())) return false;
  if (KIND_WORD.test(next) || also?.test(next)) return true;
  const line = text.slice(text.lastIndexOf('\n', end - 1) + 1, (text.indexOf('\n', end) + 1 || text.length + 1) - 1);
  const capitals = !/\p{Ll}/u.test(line);
  return !capitals && /^\p{Lu}/u.test(next) && !COMPASS.test(next) && !TRAVEL.has(next.toLowerCase());
}
// The word for a kind of place that ends a name, as one spelling: "Pt" and "Pt." are "point".
const kindWord = (name: string) => { const w = words(name).split(' ').at(-1)!; return w === 'pt' ? 'point' : w === 'harbour' ? 'harbor' : w; };

/** Whether two words differ by one letter added, dropped, changed, or two neighbours swapped. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return a === b;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// Where a match starts and ends in the text it was found in.
const span = (m: RegExpMatchArray): [number, number] => [m.index!, m.index! + m[0].length];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');


/**
 * The role a place plays where the text names it (salish-i1a.3.13): where the animals were, where
 * they were heading, where they came from, where the observer, a webcam or a hydrophone was, a
 * place a direction or distance is measured from ("N of Clinton"), or one end of a spread group.
 *
 * 'offset' also covers the place a report compares the animals' position with: in "closer to PT than
 * Whidbey" the animals are nearer PT, and Whidbey only says how near, so it claims no area for them.
 * That is the same use as "N of Clinton", a place the position is given relative to, so no sixth
 * role was added (salish-i1a.3.27). Scored against hand-labelled mentions in scripts/read-path/fixtures/place-roles/.
 */
export type Role = 'animals' | 'destination' | 'origin' | 'observer' | 'offset' | 'extent';

const DIRECTION = String.raw`(?:north|south|east|west|northeast|northwest|southeast|southwest|n|s|e|w|ne|nw|se|sw|nne|nnw|sse|ssw|ene|ese|wnw|wsw)`;
const DISTANCE = String.raw`(?:\d+(?:[.,/]\d+)?|a|one|two|three|half\s+a)\s*(?:-\s*\d+\s*)?(?:miles?|mi|nm|nautical\s+miles?|km|kilometers?|kilometres?|meters?|metres?|m|yards?|yds?)`;

// Words before a mention that give it a role, in the order they are tried at each place in the
// clause; the one that ends last before the mention wins, so "headed south from Hunter Point" is an origin
// and "towards Bangor out from Hazel Point" leaves Hazel Point an origin too.
const ROLE_CUES: [Role, RegExp][] = [
  ['observer', new RegExp(String.raw`\b(?:view(?:ing|ed)?|seen|seeing|see|visible|visual|watch(?:ing|ed)?|look(?:ing|ed)?|film(?:ing|ed)|photograph(?:ing|ed)|audible|heard|hearing|listening|blows|calls)\b(?:\s+(?!travel|head|mov|swim|go|com)\w+){0,6}?\s+(?:from|on|at|via)\b|\bnear\s+(?:us|me)\s+(?:on|at|in)\b|\b(?:hydrophones?|webcams?|cams?|cameras?)\s+(?:at|on|in|off)\b|\b(?:i'?m|i\s+am|we'?re|we\s+are)\s+(?:at|on|in)\b`, 'giu')],
  ['offset', new RegExp(String.raw`(?:\b${DISTANCE}\s+)?\b${DIRECTION}\.?\s+of\b|\b${DISTANCE}\s+(?:${DIRECTION}\.?(?:\s+of)?|off|from)(?=\s)`, 'giu')],
  ['destination', new RegExp(String.raw`\b(?:towards?|aim(?:ing|ed)\s+(?:for|at|towards?)|(?:heading|headed|going|bound|on\s+(?:their|its|the)\s+way)\s+(?:\w+\s+)?(?:to|for|into)|approach(?:ing|ed)?|nearing|trending\s+to|back\s+to(?:wards?)?|could\s+head\s+between|(?:moving|travell?ing|swimming)\s+(?:\w+\s+){0,4}?(?<!close\s|closer\s)to)\b`, 'giu')],
  ['origin', new RegExp(String.raw`\b(?:from|out\s+of|exit(?:ing|ed)?|leaving|left|via|earlier\s+in)\b`, 'giu')],
  // where the animals are, when it comes after any of those: "towards Y, now in X"
  ['animals', new RegExp(String.raw`\b(?:at|in|into|near|off|past|passing|passed|between|by|along|on|hugging|around|entering|inside|outside|close\s+to|closer\s+to|in\s+front\s+of)\b`, 'giu')],
];

// Words of names that reports shorten, and the time zones written as letters an abbreviation may share.
const NAME_WORDS: Record<string, string> = { pt: 'Point', mt: 'Mount', st: 'Saint', ft: 'Fort' };
const TIME_ZONES = new Set(['PT', 'PST', 'PDT']);
// A clock time just before: "1pm ", "3:15 PM ", "14:30 ", but not a designation such as "J35 ".
const CLOCK_TIME_BEFORE = /(?:\b\d{1,2}(?::\d{2})?[ \t]*[ap]\.?m\.?|\b\d{1,2}:\d{2})[ \t]*$/i;

// The end of a clause that holds a comparison with a place still to come, allowing "the" or a
// preposition between: "closer to PT than Whidbey", "than to Whidbey". Only the forms Maplify's
// reports use are read (closer, nearer, rather than, instead of, vs; 2026-12-02). "More slowly than
// at Point No Point" compares no places. "Further from Kingston than Edmonds" isn't read either, so
// Edmonds takes the role of the cue before it, "from", and is wrongly an origin; no report writes it.
const COMPARED_WITH = /\b(?:(?:closer|nearer|closest|nearest)\b.*\bthan|rather\s+than|instead\s+of|versus|vs\.?)\s+(?:(?:to|off|at|near|by)\s+)?(?:the\s+)?$/i;

/** Two places a text says the animals were between: "between Point No Point and South Whidbey" (salish-i1a.3.18.3). */
export type Between = {a: Found, b: Found};

// "between" and up to two words without digits before the first place ("between S Bainbridge",
// "between the", but not "between 3-4pm off"); and
// "and" or "&" between the two, with up to two words on either side: the rest of the first place's
// name, which the finder may read in part ("Tolmie state Park and"), and words before the second
// ("and South Whidbey", "& the")
const BETWEEN_BEFORE = /\bbetween[ \t]+(?:[^\s\d.,;!?()]+[ \t]+){0,2}$/i;
const BETWEEN_JOIN = /^(?:[ \t]+[^\s.,;!?()]+){0,2}[ \t]*(?:and|&)[ \t]+(?:[^\s.,;!?()]+[ \t]+){0,2}$/i;

/**
 * The pairs of places the text says the animals were between: two mentions, one after the other,
 * as "between X and Y", both read as where the animals were or both as the ends of a spread ("spread
 * between Camano Head and Hat Island"). A heading between two places is not one ("could head between
 * X and Y" makes them destinations), nor two places joined by "and" with no "between" ("Kingston and
 * Edmonds"). Only places the finder read are paired, so in "between
 * the buoy and Kingston" nothing is.
 */
export function pairsBetween(text: string, found: readonly Found[]): Between[] {
  const mentions = found.flatMap((f) => f.spans.map((span, i) => ({f, span, role: f.roles[i]})))
    .sort((x, y) => x.span[0] - y.span[0]);
  const pairs: Between[] = [];
  for (let k = 0; k + 1 < mentions.length; k++) {
    const first = mentions[k]!, second = mentions[k + 1]!;
    if (first.f === second.f || first.role !== second.role || (first.role !== 'animals' && first.role !== 'extent')) continue;
    if (!BETWEEN_BEFORE.test(text.slice(Math.max(0, first.span[0] - 40), first.span[0]))) continue;
    if (!BETWEEN_JOIN.test(text.slice(first.span[1], second.span[0]))) continue;
    pairs.push({a: first.f, b: second.f});
    k++; // the second place ends this pair; it starts no other ("between Kingston and Edmonds and later off Point No Point")
  }
  return pairs;
}

/** The role of the place named at `start` in `text`, from the words before it in its clause and the word after it. */
export function roleAt(text: string, start: number, end: number): Role {
  const after = text.slice(end, end + 40);
  if (/^[ \t]*(?:hydrophones?|webcams?|cams?|cameras?)\b/i.test(after)) return 'observer';
  // the clause the mention is in: from the last sentence break, comma, bracket or dash, though not
  // a bracket just before the place ("seen from (Carkeek)"), the full stop of a direction ("N. of")
  // or of "vs." ("Narrows vs. Carr")
  const before = text.slice(0, start).replace(/[([]\s*$/, '');
  const clauseStart = Math.max(...[...before.matchAll(/\.(?<!\b(?:[NSEW]|NE|NW|SE|SW)\.(?=\s*of\b))(?<!\b[vV][sS]\.)|[;!?\n,()[\]]|\s[-–—]\s/g)]
    .map((m) => m.index! + m[0].length), 0);
  const clause = before.slice(clauseStart);
  // "closer to PT than Whidbey", "Camano side rather than Whidbey": the place after the "than" is
  // what the position is compared with, not where the animals were. "than" needs a comparative before
  // it in the clause, as "more than 5 orcas" and "less than 3 mph" aren't comparisons of places. Before
  // the spread's ends, since "spread out closer to PT than Whidbey" compares, and names no end.
  if (COMPARED_WITH.test(clause)) return 'offset';
  // a spread names its ends: "spread from Clinton to Hat Island", "spread S Bainbridge to south of Blake"
  // but not a place after the spread's ends that the clause says the animals were passing or at
  const spread = /\bspread\b(?<rest>.*)$/i.exec(clause)?.groups!.rest;
  const ends = spread === undefined ? -1 : Math.max(...[...spread.matchAll(/\b(?:from|to|between|back)\b/gi)].map((m) => m.index!), -1);
  if (spread !== undefined && !/\b(?:towards?|heading|headed)\b/i.test(spread)
    && (ends >= 0 || /^\s*(?:to|and)\b/i.test(after))
    && !/\b(?:passing|past|passed|at|off|near)\b/i.test(spread.slice(Math.max(ends, 0)))) return 'extent';
  // a clause that starts "From X," gives where the observer stood: "From Green Point, beyond
  // midchannel"; "From Kingston heading south" is where the animals came from
  if (/^\s*f[re]om\s+(?:the\s+)?(?:\S+\s+){0,3}$/i.test(clause) && /^[^,.;\n]{0,30}(?:[,.;]|$)/.test(after)
    && !/\b(?:heading|headed|moving|travell?ing|swimming|going)\b/i.test(after.split(/[,.;]/)[0]!)) return 'observer';
  let last: {role: Role, at: number} = {role: 'animals', at: -1};
  for (const [role, re] of ROLE_CUES) for (const m of clause.matchAll(re)) {
    const at = m.index! + m[0].length;
    if (at > last.at) last = {role, at}; // at a tie, the role tried first: "viewed from" is the observer's, not an origin
  }
  return last.role;
}
