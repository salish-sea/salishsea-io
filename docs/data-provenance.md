# Data provenance & attribution

How a sighting reaches SalishSea.io, and how its provenance is expressed in the
public **DarwinCore Archive (DwC-A)** that we regenerate as new sightings arrive and publish at
**<https://salishsea.io/dwca/>**, with a GeoParquet sidecar and sha256 checksums. The
archive's own page, **<https://salishsea.io/datasets/occurrences-v1>**, links them all.

This document is for **people who consume that archive** — researchers,
aggregators, and anyone deciding how to credit or cite our records. It explains
what each attribution field *means*. For the exact, current definitions it links
to the source of truth (SQL views, the field list, the EML builder) rather than
restating volatile specifics that drift over time.

> SalishSea.io aggregates cetacean sightings for the Salish Sea from several
> upstream sources. We are an **aggregator/publisher**, not the originator of
> most records — the model below exists so that credit lands in the right place.

## Citing the dataset

We recommend this citation ([decision 104](decisions/104-the-dataset-is-cited-as-salishsea-io-at-its-datasetid.md)), with the day you downloaded the archive, because the
archive changes as sightings arrive:

> SalishSea.io (*year*). SalishSea.io Marine Mammal Occurrences (v1.3). Darwin Core
> Archive, version of *date*. https://w3id.org/salish-sea/datasets/occurrences-v1

The address is the `datasetID` every record carries, a [w3id.org](https://w3id.org/)
address that redirects to the archive's own page, so it keeps working if the site moves.
The page gives the same citation. Each archive's `eml.xml` carries the citation filled in with the
day that archive was built, in the GBIF block after the dataset description; it is
written by `datasetCitation` in [`scripts/dwca/eml.ts`](../scripts/dwca/eml.ts), from the
dataset row in [`scripts/read-path/derive/dwc.sql`](../scripts/read-path/derive/dwc.sql).

Citing the dataset credits SalishSea.io as its publisher. Most records came to us
through another organization, which each record names in `datasetName` (below); when you
use their records, credit those organizations as well.

## The aggregator pattern

Every exported record carries the same publisher identity:

- `institutionCode = "SalishSea"`
- `rightsHolder = "SalishSea.io"`

This is the standard pattern for community aggregators on GBIF (e.g.
Happywhale→OBIS-SEAMAP, iNaturalist, eBird). **Upstream organizations and
observers are credited elsewhere** (see the mapping below) — never by overwriting
`institutionCode` or `rightsHolder`. Treating SalishSea.io as the publisher is
what lets the archive be indexed without duplicating records that upstream
sources already publish themselves.

## Four provenance concepts

We model four independent things about every sighting. They answer different
questions and must not be conflated:

| Concept | Question | Notes |
|---|---|---|
| **Provider** | *How did this record reach us?* (the ingest API/pipeline) | Internal provenance. One per sighting. **Not** exported — GBIF treats SalishSea.io as the publisher. |
| **Collection** | *What channel did the observation come through?* (the venue/source) | One per sighting; **stable** even if the same channel were re-sourced through a different provider. Drives `datasetName`. |
| **Organization** | *What institution backs the channel?* | Optional, reached via the collection. Credited in EML, never via `institutionCode`. |
| **Contributor** | *Who observed it?* | Optional, per sighting. Drives `recordedBy`. |

**Why provider ≠ collection.** Consider `Orca Network Facebook group → Maplify /
conserve.io → SalishSea.io`: *Maplify* is the **provider** (how it reached us),
and *Orca Network* is the **collection** (the channel it came through). If that
same group were entered into SalishSea.io directly, the collection would be
unchanged and only the provider would flip. Provider is per-record provenance;
it is never a property of the collection.

The reference tables (`providers`, `organizations`, `collections`) are checked-in
data under [`data/reference/`](../data/reference/) (decision 064). They were first
defined in Postgres, in
[`20260619184037_reference_tables.sql`](https://github.com/salish-sea/salishsea-io/blob/6898775035909b56db557b529f939d3e8426965a/supabase/migrations/20260619184037_reference_tables.sql).

## How provenance appears in the DarwinCore Archive

This is the consumer-facing contract. The exact column list and term URIs live in
[`scripts/dwca/fields.ts`](../scripts/dwca/fields.ts); the projection that fills
them is `dwc.occurrences` in
[`scripts/read-path/derive/dwc.sql`](../scripts/read-path/derive/dwc.sql), which the
read-path build runs (decision 061; its Postgres original was last defined in
[`20260813200000_dwc_recorded_by_id.sql`](https://github.com/salish-sea/salishsea-io/blob/6898775035909b56db557b529f939d3e8426965a/supabase/migrations/20260813200000_dwc_recorded_by_id.sql));
the dataset-level metadata (`eml.xml`) is built by
[`scripts/dwca/eml.ts`](../scripts/dwca/eml.ts).

| DwC term | Value | Meaning |
|---|---|---|
| `institutionCode` | `SalishSea` (constant) | SalishSea.io is the publisher. |
| `rightsHolder` | `SalishSea.io` (constant) | Rights holder for the aggregated record — **not** the observer. |
| `datasetName` | `SalishSea.io — {collection}` | The channel the observation came through (e.g. `SalishSea.io — Orca Network`). Records with a known-trusted channel but no resolved collection fall back to a generic Whale Alert label. |
| `recordedBy` | observer's **name** (a human-readable string) | Who observed it. For aggregated records this is parsed from the source text where a name is present, and is **empty when no observer name is available** — it is never an opaque source code. |
| `recordedByID` | observer's **ORCID** as a full `https://orcid.org/…` URI | The same observer as `recordedBy`, as a resolvable identifier rather than a name. Empty unless we hold an ORCID for that contributor, which today is almost never — an identifier is never inferred from a name. |
| `locality` | the name of a water region, e.g. `Haro Strait` | The water region the record's position is in, from the SalishSea.io basemap's regions, which are built from US, Canadian and British Columbian government data ([rights policy §7.4](rights-policy.md)). Empty where the position is in no region: on land beyond the shore, in fresh water, or outside 42–51.5°N. |
| `occurrenceID` | `{source}:{id}` (e.g. `salishsea:…`, `maplify:whale_alert:228809`) | Stable per-record identifier; its prefix also encodes which source the row came from. A Maplify id is unique only within Maplify's own source (Whale Alert, WRAS, …), so a Maplify record's id carries that source too ([decision 112](decisions/112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)). Before registration with GBIF this was `maplify:{number}`. |
| `eventDate` | a time | In UTC, to the second (e.g. `2026-09-18T20:15:00Z`). For SalishSea.io's own sightings, when the animal was seen. For Maplify / Whale Alert records, the time the report's entry form held when it was saved: the reporter's or transcriber's stated time of the sighting, not a measured one, and it can be approximate. Most input systems fill the time in with the current time and let the person edit it, so a report from the public's phone (Whale Alert's) most likely carries the moment of reporting, close to the sighting. Where a collection's staff transcribe reports from elsewhere (Orca Network's), they type the time, and typed times are often rounded: in 2025 and 2026 every Orca Network time has 00 seconds and 37% fall on a minute that is a multiple of five, where chance gives 20%. Separately, a Whale Alert report reached Acartia a median of six minutes after it was made, and two days at worst ([decision 086](decisions/086-what-we-know-now-is-a-file-to-poll.md), measured 2026-10-21). Until 29 November 2026 a Maplify record carried only the day the report arrived, in Pacific time (in UTC until 30 October, which put about one report in six on the next day). |
| `license` | per record | **CC-BY 4.0** for every record: SalishSea.io's own sightings under the [terms of use](https://salishsea.io/terms.html) their contributors agreed to, and Maplify / Whale Alert records via the Acartia data cooperative. The dataset-level license in `eml.xml` is CC-BY 4.0 too. Until 30 October 2026 SalishSea.io's own were CC-BY-NC 4.0. |
| `coordinateUncertaintyInMeters` | present, sometimes empty | For SalishSea.io's own sightings, the radius its author stated, where one did. For Maplify / Whale Alert records, **SalishSea.io's own estimate**, because neither Maplify nor the reporter states one: 1,500 m for a point the reporting organization's staff placed; for a point from the public's phones (Whale Alert's collections) or a report under no collection, in water farther than 500 m from land 1,500 m, and on land or within 500 m of it, where the point is likely the observer's, **3,000 m round the position we place the animals at**, 700 to 1,100 m seaward of the point (about 900 m), when the animal is a cetacean and the rule can place it, and otherwise **6,000 m at the point** (the animal is not a cetacean; an iNaturalist point states an accuracy over 3,000 m (obscured or coarse); the point is on land with no water within 1,100 m, or outside the water mask; no cell 700 to 1,100 m out passes the limits on crossing land (a swim of at most 1,500 m, and no unbroken stretch of land longer than 150 m on the straight line) and is 200 m from land (a creek, a waterfront, a dead-end bay); or the build has no mask). Known exception: the water mask counts the Columbia as sea up to its east edge and the basemap's regions name channels there, so a killer whale reported from a phone on its bank would be placed in the river; nothing in the build tells a river from the sea. It is the radius we expect to hold the animals nine times in ten, and the values are judgements, to be checked once independent positions can measure them. Empty only for a record whose author stated none; every Maplify record states one. Never 0. |
| `georeferenceProtocol` | for a Maplify / Whale Alert record with an estimate, a sentence | Says the position is as the reporter or the reporting organization's staff gave it, and was not measured to the animals; or, for a record placed seaward, that SalishSea.io placed it a stated distance (to the nearest 100 m) seaward of the point the reporter gave. Empty for SalishSea.io's own sightings. |
| `georeferenceRemarks` | for a Maplify / Whale Alert record with an estimate, a paragraph | Says that `coordinateUncertaintyInMeters` is SalishSea.io's estimate, not a value the reporter or Maplify stated, what it means, and which case applied: a point the named collection's staff placed; a point from a reporter's phone on or near the shore, which is likely the observer's position, either as given or, where the position is placed seaward of it, at the distance the remarks state to the nearest 100 m, with the point given kept in `verbatimLatitude` and `verbatimLongitude`; one well out on the water; or one whose distance from the shore we could not tell; or a report that names no collection, whose point we treat as one from a reporter's phone. How it was set is explained below. Empty for SalishSea.io's own sightings. |
| `verbatimLatitude`, `verbatimLongitude`, `verbatimCoordinateSystem`, `verbatimSRS`, `georeferencedBy` | only for a Maplify / Whale Alert record whose position we placed seaward of the reported point | The point the reporter gave, which is likely the observer's position: the reported value as a number rounded to six decimal places and written without trailing zeros, as `decimalLatitude` and `decimalLongitude` are (`48.45`, `-122.914`); `decimal degrees`, `WGS84` and `SalishSea.io`. `decimalLatitude` and `decimalLongitude` are then the position we placed the animals at, and `georeferenceRemarks` says how far, to the nearest 100 m. Empty for every other record, and for SalishSea.io's own sightings. |

**iNaturalist records are not in this archive** (they are excluded above), so the archive carries no value for them. On the site's occurrences, an iNaturalist observation of a cetacean has an `accuracy` that is the larger of what iNaturalist states and a floor of ours by its distance from land: 3,000 m on land or in water within 500 m of land, where the point is most likely the observer's, on shore, and its location is then a water position about 900 m seaward of that point (6,000 m at the point where none can be placed, and where iNaturalist states an accuracy over 3,000 m, which is obscured or coarse and is not moved; and see the Columbia exception above); 1,500 m in water farther out, where it is most likely a boat near the animals or a point placed at them ([`scripts/read-path/uncertainty-floor.ts`](../scripts/read-path/uncertainty-floor.ts), [decision 124](decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)). A point outside the water mask's range, and seals, sea lions and otters, keep the value iNaturalist states. The map draws no ring for it. Should iNaturalist records join the archive, the floor would need `georeferenceProtocol` and `georeferenceRemarks` saying it is ours, as for Maplify.

**How the Maplify estimate was set.** It depends on who placed the point, which a column of [`data/reference/collections.tsv`](../data/reference/collections.tsv) says for each collection, and for a point from the public's phones on where it is, by the same rule an iNaturalist cetacean's floor uses; the values are in [`scripts/read-path/uncertainty-floor.ts`](../scripts/read-path/uncertainty-floor.ts) and explained in [`data/README.md`](../data/README.md) ([decision 124](decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)). The occurrences step works the value out once; it is the `accuracy` of the occurrence in the site's day files and the archive reads it from there. The map draws no ring for it ([decision 077](decisions/077-a-ring-shows-where-the-animal-may-have-been.md)). A report filed under no collection is read as a point from the public's phones is, by position, since we do not know who placed it.

**Upstream organizations** are credited in the archive's dataset metadata
(`eml.xml`) as `<associatedParty>` entries with role `contentProvider` — and
**only** for organizations that actually have exported rows. They never appear in
`institutionCode`.

## What is included, and what is excluded

The archive exports **only** the sources SalishSea.io is the canonical publisher
for:

- **Included:** native SalishSea.io submissions (`public.observations`) and
  Maplify / conserve.io records (`maplify.sightings`), the latter restricted to
  trusted records.
- **Excluded:** **iNaturalist**, which already publishes its records to GBIF
  through its own canonical dataset; re-exporting them here would duplicate
  records. They are still modeled internally (for on-site credit, filtering, and
  linking) but emit nothing to the archive. **HappyWhale** was excluded for the
  same reason while the site carried its records; it left the build with
  decision [082](decisions/082-happywhale-leaves-the-build.md), and the rule
  stands for when a live feed brings it back.

This exclusion is enforced **by construction** — the export view is the union of
exactly the two included branches, and a row-count gate in the build
fails if the export ever exceeds that baseline. (See the `dwc.occurrences` view
and [`scripts/dwca/guard.ts`](../scripts/dwca/guard.ts).)

Within the two included branches, a record is left out when the export cannot
classify or credit it: a Maplify sighting whose names identify no animal in the
[SalishSea animals register](https://github.com/salish-sea/animals) — nearly
always a report sent as "Unspecified" or "Other" — or identify one the register
does not crosswalk to a taxon we can classify, or a native observation with
no contributor row to credit or no collection to file it under. Both branches
identify a record by its register entity and classify it through the register's
crosswalk to iNaturalist and its NCBI lineage
([decisions 047–049](decisions/)). About three percent of admitted Maplify
records carry no identification today. The `dwc.export_coverage` view counts,
per branch, what was admitted, what was exported, and what each join dropped;
the build logs those counts on every run and fails if a branch exports
nothing it had records for, so a shrinking archive is a number in the log rather
than a surprise.

A SalishSea.io sighting is also held back, rather than dropped, until its
contributor has agreed to the [terms of use](https://salishsea.io/terms.html),
which publish it under CC-BY 4.0; its photos are held back with it. The coverage
view counts these as `no_agreement`, and a branch whose every record is held back
doesn't fail the build: it has nothing it may publish yet.

## How a record's provenance is resolved

Every source but Maplify brings its records through one collection: iNaturalist's
observations come through the iNaturalist collection and Orcasound's bouts through
Orcasound's ([`derive/sources.sql`](../scripts/read-path/derive/sources.sql)), and a
SalishSea.io sighting keeps the collection it was saved with. Maplify relays reports
that came through several channels, so the build resolves each Maplify sighting's
collection from its comments when it derives the occurrences, by the first rule that
matches, in this order:

1. **Leading bracket tag** in the comments — e.g. `[Orca Network] …`.
2. **Attribution phrase** anywhere in the comments — e.g. `… Submitted by a Cascadia
   Trusted Observer`. This names an *organization/channel*, never a person, so it
   resolves a collection/organization — never a contributor.
3. **Maplify's source code** for the sighting.
4. Otherwise **unresolved** (the collection is left empty).

Matching is against a curated list (including known misspellings of channel names),
not fuzzy, so attribution never silently guesses. The rules are
[`data/reference/maplify-collection-rules.tsv`](../data/reference/maplify-collection-rules.tsv),
applied by [`derive/maplify-collection.sql`](../scripts/read-path/derive/maplify-collection.sql).

## Known limitations

- **`recordedBy` is sometimes empty** for aggregated records where the source
  text carries no observer name. This is intentional — we do not fabricate names.
- **Cross-provider contributor identity is not unified.** The same person
  observing through two sources may appear as two contributors; we do not yet
  assert a shared identity across providers.
- **`recordedByID` / ORCID is emitted but sparse.** The column carries an
  observer's ORCID as a full `https://orcid.org/…` URI when we hold one, and is
  empty otherwise — an identifier we do not have is absent, never inferred from a
  name. Expect it empty on nearly every record today: Maplify records have no
  contributor row to draw one from, and the ORCIDs we do hold came from
  iNaturalist profiles, whose records are excluded from this archive (SRC-01).
- **Individual-animal identity (`organismID`)** is out of scope — these are
  occurrence records, not a cetacean catalog.

---

## Maintaining this document

This is a living document. When the export contract changes, update it here in
the same change:

- Attribution mapping or new DwC terms → keep the table above in sync with
  [`scripts/dwca/fields.ts`](../scripts/dwca/fields.ts) and `dwc.occurrences` in
  [`scripts/read-path/derive/dwc.sql`](../scripts/read-path/derive/dwc.sql).
- Dataset metadata / `associatedParty` / contacts / the recommended citation → track
  [`scripts/dwca/eml.ts`](../scripts/dwca/eml.ts). The dataset's page ([`dataset.html`](../dataset.html))
  is typed by hand, schema.org block included; `src/dataset.test.ts` fails when it no
  longer matches the dataset row or `eml.ts`.
- Included/excluded sources → track the export view's branches and
  [`scripts/dwca/guard.ts`](../scripts/dwca/guard.ts).
- Resolution rules → track
  [`data/reference/maplify-collection-rules.tsv`](../data/reference/maplify-collection-rules.tsv)
  and [`derive/maplify-collection.sql`](../scripts/read-path/derive/maplify-collection.sql).

Prefer linking to those source files over copying their specifics here — counts,
collection lists, and column indices drift; the concepts above do not.
