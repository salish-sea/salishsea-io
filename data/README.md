# Reference data

Mostly external reference sources we **mirror** here so that changes are diffable and
seeding is reproducible. Three kinds of file are ours instead, and are the source of what
they hold: `maplify-unnamed.tsv`, the reference tables under `reference/`, and the
catalogue under `catalogue/` ([decision 064](../docs/decisions/064-what-users-do-not-write-leaves-postgres-first.md)).

## `reference/` — providers, organizations, collections, Maplify's collection rules, enum orders, hydrophones, landmarks

Ours, and the source the read-path build reads ([decision 064](../docs/decisions/064-what-users-do-not-write-leaves-postgres-first.md), `salish-9uu.2.1`): who a sighting is attributed to ([decision 006](../docs/decisions/006-provenance-graph.md)), the rules that file a Maplify sighting under a collection by the bracketed source in its comment, the declared order of the enums the derivation compares by, and how far each Orcasound hydrophone can hear, which is a bout's ring on the map until Orcasound states one per bout ([decision 077](../docs/decisions/077-a-ring-shows-where-the-animal-may-have-been.md); our estimate is 6 km, except at Orcasound Lab and Beach Camp at Sunset Bay, where the sightings made while each was hearing whales gave 5 km and 10 km; decision 077 has the measurements). [`reference.ts`](../scripts/read-path/reference.ts) loads them into the build under their Postgres names; the format is described there. Whitespace is kept exactly, so a quoted value with a leading space means it.

[`hydrophone-names.json`](reference/hydrophone-names.json) is the one file here that is not a table: the forms in which reporters write each hydrophone's name, which the reader of sighting text matches ([decision 128](../docs/decisions/128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)); a test requires every hydrophone of `hydrophones.tsv` to have forms in it.

Migrations wrote these tables once; Postgres is retired, so these files are their only copy. `landmarks.tsv` is newer: the names reporters use for places on the shore, which a card writes after a sighting's water region ([decision 100](../docs/decisions/100-a-sightings-landmark-is-a-name-reporters-use.md)). [scripts/propose-landmarks.ts](../scripts/propose-landmarks.ts) proposes its rows from the Maplify reports and a pull request reviews them; `says` is what a card writes, and an empty one strikes the name out. A gazetteer row has a position, and so does a small community's from GNIS, or an island's or a bay's that the basemap's lists lack (`gnis`, [decision 119](../docs/decisions/119-the-parks-and-small-communities-reporters-watch-from-are-landmarks.md)); an OpenStreetMap row has none, so that the file stays out of the ODbL, and the build places it from the basemap's OpenStreetMap list, as it places a shore park's row (`parks`) from the basemap's list of shore parks. A park's `says` is what reporters call it, which can differ from its name: Charles Richey Senior Viewpoint says *Constellation Park*, and that row was added by hand, since no report uses its official name.

### `collections.tsv`'s `maplify_placement` — who placed a Maplify report's point

Says how the points of the Maplify reports filed under a collection are placed: `staff` when the reporting organization's staff place them at the animals (Orca Network's on the Cascadia Web Map, Cascadia Research Collective's, and the small groups'), `public` when they come from the public's phones (Whale Alert, Whale Alert (Global) and Whale Alert (Alaska)). It is empty for a collection no Maplify report is filed under (iNaturalist, SalishSea.io Direct). Orcasound has a value because a report tagged `[Orcasound]` reaches Maplify, while its own bouts and detections use the hydrophones' hearing range. A test requires every collection the Maplify rules name to have one. The placement of some collections is unconfirmed: nothing here says what the one tagged `[WA]` is, so it is `staff`, and the narrow value for it (1,500 m) is right only if staff place those points. Peter has been asked what `WA` is; a reviewed edit of this file changes it when someone who knows says otherwise.

The uncertainty a Maplify occurrence states follows from it, and is **our estimate**, not a value Maplify or the reporter gave, since none of them says how far the animals were. The values are constants beside their reasons in [`uncertainty-floor.ts`](../scripts/read-path/uncertainty-floor.ts), so that all of them, an iNaturalist cetacean's too, are in one file:

- **`staff`:** 1,500 m wherever the point is, whatever the taxon. This is Peter's judgement (2026-11-30) that Orca Network's staff place points with good judgement and context. It is not a measurement. It replaces 5,000 m, which came from how far their points sit from a place the report's text names, which is not their error, and in central Puget Sound a 5 km circle reaches both shores.
- **`public`:** by the point's position, with the function an iNaturalist cetacean's floor uses. On land, or in water within 500 m of land, the point is most likely the observer's: for a cetacean the animals are placed in the water 700 to 1,100 m seaward of it (about 900 m; `scripts/read-path/seaward.ts`: one band, a swim of at most 1,500 m, and no unbroken stretch of land longer than 150 m on the straight line to it, the cell farthest from land and at least 200 m from it), with 3,000 m, the reported point kept as the occurrence's `observed_from`. Where the animals are not placed the point keeps 6,000 m: the animal is not a cetacean; an iNaturalist point states an accuracy over 3,000 m (obscured or coarse); the point is on land with no water within 1,100 m, or outside the water mask (an iNaturalist point there keeps the accuracy iNaturalist states, which is the floor function returning nothing for it); no cell 700 to 1,100 m out passes the limits on crossing land (a swim of at most 1,500 m, and no unbroken stretch of land longer than 150 m on the straight line) and is 200 m from land (a creek, a waterfront, a dead-end bay); or the build has no mask. In water farther out, 1,500 m. Known exception: the water mask counts the Columbia as sea up to its east edge and the basemap's regions name channels there, so a killer whale reported from a phone on its bank would be placed in the river; nothing in the build tells a river from the sea. The 3,000 m and the 900 m come from 183 pairs of a point and the same track's sightings within ten minutes: the animals a median 1.34 km from the point, nine in ten within 3.0 km, mostly where people watch (decision 124, third amendment, `salish-quqf.12`). The mask counts a beach as water, so a phone on a beach near the water reads as in the water, which is why 500 m counts as near. On 2026-11-30, in the past 12 months of published day files, 28% of Whale Alert's points were on land, a median 105 m from water ([research note](../docs/research/placing-reports-from-their-text.md), "What our own data shows").
- **A report filed under no collection** follows the `public` rule, by position. We don't know who placed such a point, the archive already labels these records Whale Alert (Global), and about a third are on land, so the cautious rule fits. Every Maplify occurrence states a value.

The archive publishes the occurrence's value as `coordinateUncertaintyInMeters` (and, for a record placed seaward, the placed position as `decimalLatitude` and `decimalLongitude` with the reported point in `verbatimLatitude` and `verbatimLongitude`), with `georeferenceProtocol` and `georeferenceRemarks` saying it is ours and which case applied; the occurrence carries it as `accuracy`, and the map draws no ring for it ([decision 124](../docs/decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md), [077](../docs/decisions/077-a-ring-shows-where-the-animal-may-have-been.md)). It is the radius we expect to hold the animals nine times in ten, and it is never zero. The values are judgements until independent positions can measure them (`salish-quqf.4`). A change to a collection's placement is a reviewed edit of this file; a change to a value is a reviewed edit of `uncertainty-floor.ts`.

## `catalogue/` — the individuals, their designations and nicknames, the social groups, the parties, the haul-out sites

Ours, and the source the read-path build reads (`salish-9uu.2.3`): what the profile pages show of each animal, group and site. Exported on 2026-10-05 from what production held, which was seeded from the Bigg's sheet below and the 2000 WDFW haul-out atlas and corrected since by hand. [`catalogue.ts`](../scripts/read-path/catalogue.ts) loads them, in the reference tables' format; a haul-out site's location is its `lat` and `lon` (the atlas's, converted from its 1927 datum, or for a site that is a charted buoy the position on NOAA's charts, as its `story` says: [decision 040](../docs/decisions/040-haul-out-sites-list-first.md)), and its atlas species a comma-separated list.

The files hold what is ours and nothing derived. The build computes the rest as Postgres did: the folded designation codes (`src/fold.ts`), and an individual's sex, birth years and life status, which are the register's ([decision 051](../docs/decisions/051-group-hierarchy-is-the-registers.md)) — so a correction to those is a register edit, not an edit here. The rights policy's withheld columns are not here at all (D-21): the sheet's notes on an individual and the story behind a nickname.

These files hold the Bigg's. The Southern Residents' rows aren't here: the build generates them from the register edition it holds (individuals, primary designations, mothers, the community, pods and matrilines with their matriarchs), every build, and holds them to the same rules together with these ([decision 070](../docs/decisions/070-southern-residents-are-generated-from-the-register.md); `GENERATED_POPULATIONS` in `catalogue.ts`). A wrong fact about one is fixed in the register. Postgres has no copy of them.

The build holds the files to what Postgres's schema enforced — required columns, unique codes and names, references between the tables, the enum vocabularies in `reference/enums.tsv`, a nickname belonging to exactly one individual or group, a haul-out radius of 50 to 5,000 metres — and a pull request that breaks one fails the build's catalogue task, naming the rows. The header row must name the columns in the order the loader declares them.

The sheet is no longer the catalogue's source; these files are. Postgres's copy is frozen and nothing reads it.

## `field-guide/` — the animals pages' field marks, photos and lengths

Ours, and the source the animals pages are built from ([decision 136](../docs/decisions/136-an-animals-page-and-a-page-for-each-group.md); [`field-guide.ts`](../scripts/read-path/field-guide.ts) reads them, and its test holds them to the rules below).

- [`entries.json`](field-guide/entries.json): an entry for each animal the pages show in full, keyed by register entity (a fish has none): how to tell it from its neighbours, its Encyclopedia of Puget Sound page, and four iNaturalist photos picked by hand (two where two say it all), each with what it shows, its observation, its photographer and its licence (CC0, CC BY, CC BY-SA or CC BY-NC). `group_photos` names the four photos each group shows on `/animals`. A photo of an observation the iNaturalist mirror holds is shown only while iNaturalist still carries it under one of those licences, with no photo of the observation taken down, and with the credit it gives now ([rights policy §7.5](../docs/rights-policy.md#75-the-animals-pages-photos-hand-picked-from-inaturalist-d-26)); the build's log names a photo it stopped showing, which wants a replacement here. A photo the mirror doesn't hold (a fish's, or one from outside the area it fetches) is shown as it was checked in, and the log lists them.
- [`lengths.tsv`](field-guide/lengths.tsv): adult lengths by sex, keyed by the entity measured (a species, or the Southern Residents for the resident killer whale), each row with the words of its source and a link to it. The site serves the file at `/field-guide/lengths.tsv`, and the chart's key links it.

## `reading.json` — articles and news about the animals

Each item names the register entities it is about, its title, its address, who published it, the day it was published where the page says, and a sentence of our own on what it is about; the animals pages show it as cards under each animal's photos ([decision 137](../docs/decisions/137-further-reading-is-a-checked-in-list-of-cards-keyed-by-register-entity.md)). Give an article the address it answers at without a redirect. Nothing from the page itself is copied here, so an item needs no one's permission.

## `organizations/` — what an organisation's page says

One file per organisation, named by its slug. An organisation has a page when it has a file here ([decision 153](../docs/decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md)); the build writes it at `/organizations/<slug>` ([`organizations.ts`](../scripts/read-path/organizations.ts)). Nothing on the site links to the page yet.

The words are ours. `id` and `name` are the organisation's in [`reference/organizations.tsv`](reference/organizations.tsv); a name that disagrees fails the build. `about`, each program's `text`, `programsNote` and `reporting` are Markdown, for a link inside a sentence; `summary` is what a link preview says. `logo` names a file under `public/`, its size in pixels, and where it came from. `staff` lists the names that get the staff mark when the page lists them, spelled as the page shows them. The figures and the people's names are not here: the build counts them from the data download.

## `credit-corrections.json` — what an organisation page corrects when it counts credited names

The download's `recordedBy` column is wrong in places (bd `salish-ilbp`). `spellings` maps another spelling of a person's name to the one to show, and `notPeople` lists credits that are not a person, such as `WSF` (Washington State Ferries). Names that differ only in letter case or spacing are already taken as one and need no entry. Add a spelling only when it is plainly the same person, and only for a person credited on 50 reports or more, the ones a merge could put on a page: every entry is a guess that two names are one person (bd `salish-8fm`), so the list holds no more of them than the page needs. Only the page applies these: the download and each sighting keep the credit as it was written.

## `maplify-unnamed.tsv` — Maplify names a curator has accepted as un-named

Unlike the rest of this directory, ours: a decision record in table form. A Maplify sighting carries a common name and a scientific name, and the map shows it under the register entity those resolve to ([decision 049](../docs/decisions/049-maplify-keyed-on-the-register.md)). A register edition that stops naming a pair would silently drop every sighting carrying it, so two checks refuse such an edition — the read-path build's register fetch before it adopts one, and its gate before it derives — unless the pair is listed here ([decision 061](../docs/decisions/061-ingest-and-derivation-move-into-the-build.md), `salish-xv35.9.2`). A row says: these sightings are *meant* to show under no animal from now on, and why. An empty `name` means the sighting carries none. Add a row in the same pull request as the register release that needs it, and leave it: the pair may come back.

## `abbreviations.tsv` — abbreviations in sighting reports, confirmed by a person

Ours: the abbreviations Orca Network's staff and observers use in reports (*PNP* for Point No Point), each with what it means, its kind (`place`, `ferry terminal`, `species` or `placing word`), the place an abbreviation stands for, by its name in the site's place lists or the basemap's list of shore parks (a `ferry terminal` row means the terminal of that name, not the town or island: *LPZ* is the Lopez Island ferry terminal), who confirmed it and when, and the evidence they saw. A code in capitals matches only as written; one with lower case is a phrase and matches in any case (*the hook*, Ediz Hook). A `placing word` names no place: it places the name after it as *near* does, so the finder reads a small community after it (*IVO*, in the vicinity of: *southbound IVO Frost Island*). A park's short form is a row too when it is unambiguous, appearing after *from*, *off* and the like only near its park (*stamm*, Stamm Overlook Park; [decision 119](../docs/decisions/119-the-parks-and-small-communities-reporters-watch-from-are-landmarks.md)). A row is added only when a person who knows has confirmed it: an abbreviation that could mean two things stays out. Candidates were drawn from a year of Orca Network's published reports (bd `salish-i1a.3.10`). The place finder ([`src/place-finder.ts`](../src/place-finder.ts)) reads it, through [`scripts/read-path/finder-lists.ts`](../scripts/read-path/finder-lists.ts); today only its tests and the Facebook demo use the finder.

## `ferry-routes.tsv` — the ferry route a reporter means by "X ferry"

Ours: reporters name a ferry by one of its terminals, and mean the boat on that route, so somewhere along the crossing, not the terminal or the town ("Kingston Ferry" is the Edmonds–Kingston route; Peter, 2026-11-15). Each row is a name as reporters write it, the route, its terminals by their names in the site's gazetteers (separated by `|`), and the source. A name that fits more than one route ("Seattle", "Anacortes") is left out. Today only the Facebook demo reads it.

## `biggs-ids.tsv` — Bigg's killer whale designations & nicknames

- **Source:** [Bigg's Orca/Killer Whale Nick Names](https://docs.google.com/spreadsheets/d/1fj3sA2R8LGw68-Rxb0dL6jwTKkc4AkhGKuk-jt9zmis/edit?gid=0) (Google Sheet, `gid=0`)
- **Maintained by:** `vitalocean@gmail.com` — the curator behind the community
  "Transient/Bigg's Orca Nick Naming Page" that recurs in the *Who Nicknamed* column.
- **Retrieved:** 2026-07-07. Sheet last modified 2025-07-01 (slowly curated, not a live feed).
- **Columns:** deceased flag (`D`/`PD`) · Local ID (BC/WA) · Additional Designations
  (Alaska/California) · Gender · Birth Year · Nicknames · Story Behind the Nickname ·
  Who Nicknamed · Notes.

### Why it's committed

We have no visibility into the sheet's edit history. Committing a byte-for-byte
mirror establishes a **baseline**: re-export and diff to detect upstream changes,
then decide per-change whether to re-seed. Refresh is periodic, not automated.

### Rights

The **factual** content is not subject to copyright and is what we use:
designations, genealogy, birth years, gender, deceased status, which authority
named an animal, and the *etymological facts* in the story column (e.g. "named for
Pedder Bay, where the T2s were held captive in 1970"). A minority of story cells
contain genuinely creative prose; where we surface those, we state the fact rather
than reproduce the passage verbatim. The compilation's selection/arrangement
belongs to its maintainer and is credited, not claimed. Policy of record:
[../docs/rights-policy.md](../docs/rights-policy.md) §7.1 (decision D-21).

### Refreshing

```bash
# Re-export the sheet as CSV and diff against this baseline (columns only, delimiter-agnostic).
# Auth via the Drive integration or a shared export link; compare cell-by-cell keyed on Local ID.
```
