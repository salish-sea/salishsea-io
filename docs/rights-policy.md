# Rights & Data-Model Policy

**Authored by:** Phase 4 (Rights & Data-Model Policy gate)
**Encoded by:** Phase 5 (DB Projection), Phase 6 (Archive Generation), Phase 7 (Nightly Hosting), Phase 8 (Download Link)
**Requirements closed:** GAP-01, GAP-02, GAP-03, GAP-04
**Date:** 2026-06-10

This document is the single authoritative source for every rights, licensing, attribution, and data-model-gap decision that downstream phases must encode. Each gap has an explicit resolution or a precisely framed conferral question — none is silently defaulted. Phases 5–8 encode these decisions; they do not re-decide them.

---

## 1. License & Rights

*Closes GAP-02. Operationalizes the upstream decision recorded in REQUIREMENTS.md policy block.*

### 1.1 Occurrence-Record License URI (per-source) (D-20)

The `license` field is **per-source**, not a single constant across the archive (**D-20**). Phase 5's `dwc.occurrences` projection emits one of two canonical `/legalcode` URIs depending on record provenance:

| Source | License URI | Basis |
|--------|-------------|-------|
| Native (`public.observations` via contributors) | `https://creativecommons.org/licenses/by/4.0/legalcode` | The [terms of use](https://salishsea.io/terms.html) the contributor agreed to (§1.3). *Amended 2026-10-30 ([decision 086](decisions/086-what-we-know-now-is-a-file-to-poll.md), #739): was CC-BY-NC 4.0, citing a REQUIREMENTS.md upstream decision; no such file ever existed in this repository, and CC BY was the intention from the start.* |
| Maplify / Whale Alert (`maplify.sightings`) | `https://creativecommons.org/licenses/by/4.0/legalcode` | All Maplify records reach SalishSea.io via the Acartia data cooperative (Conserve.IO operates the WASEAK API on Acartia's stack). Contributors to Acartia assert CC-BY at registration (acartia.io/register). The CC-BY assertion is upstream of SalishSea.io and applies transitively to records republished here. Not the `wras` source, which is not Acartia's (amendment below). |

Both URIs are the canonical `/legalcode` form required by GBIF's occurrence license parser (not the human-readable deed URL `/4.0/`).

**Note on scope of the Acartia CC-BY assertion (Maplify branch):** The CC-BY claim is asserted by *contributors* to Acartia (Whale Alert/Conserve.IO operates the platform; Orca Network, Cascadia Research, and others are sub-source contributors whose records flow through it). Because the assertion is made at contribution time and applies cooperative-wide, it covers all `maplify.sightings` records SalishSea.io fetches from WASEAK — regardless of the `source` value on a given record. This is why §4.2/§4.3/§4.4 conferral shifts from rights-gating to courtesy notification + attribution preference (see §4.1, reframed).

*Amended 2026-11-09 (salish-1qej): the assertion does not cover Maplify's `wras` source. Those are reports Maplify receives from Ocean Wise's Whale Report Alert System (WRAS), not from Acartia's contributors. Conserve.io's agreement with WRAS does not permit resharing its data, and SalishSea.io has no agreement with WRAS, so `wras` records are left out of the map and the archive ([CONTEXT.md](../CONTEXT.md), under `rwsas` / `wras`). Ocean Wise publishes no licence for this data, and its [WRAS terms](https://ocean.org/whales/wras/privacy/) say that alerts "should not be made available to the public".*

*Amended 2026-10-30 ([decision 086](decisions/086-what-we-know-now-is-a-file-to-poll.md), #739): native records are CC-BY 4.0 too, so every record is, and the dataset row's `intellectual_rights` is CC-BY 4.0. The two paragraphs below describe the v1.2 state.*

**Reconciliation with §6.6:** §6.2's `dwc.datasets` schema carries `intellectual_rights` per row. In v1.2 there is one row with the native (CC-BY-NC) URI, and per-record `license` diverges for Maplify rows via the lookup in this section. When (if) Maplify is reified as a separate constituent row in `dwc.datasets`, the per-record `license` for Maplify rows joins from the constituent's `intellectual_rights` and this section's table collapses to a description of that join.

**Upstream-decision provenance:** The CC-BY-NC 4.0 native default is the operationalization of REQUIREMENTS.md's "occurrence-record license = CC-BY-NC 4.0" — that decision predates the Acartia finding and applies to native records. The Maplify CC-BY URI is **not** a re-decision; it is the operationalization of the upstream Acartia-cooperative license, recorded here for the first time because the Acartia pathway was not characterized in earlier planning.

### 1.2 Per-Photo License Converter

Native `public.sighting_photos.license_code` values are mapped to canonical CC URIs for the Multimedia extension. The shared converter table (to be encoded as a SQL CASE expression in Phase 5) is:

| `license_code` enum value | Canonical CC URI |
|---------------------------|-----------------|
| `cc0` | `https://creativecommons.org/publicdomain/zero/1.0/legalcode` |
| `cc-by` | `https://creativecommons.org/licenses/by/4.0/legalcode` |
| `cc-by-nc` | `https://creativecommons.org/licenses/by-nc/4.0/legalcode` |
| `cc-by-sa` | `https://creativecommons.org/licenses/by-sa/4.0/legalcode` |
| `cc-by-nd` | `https://creativecommons.org/licenses/by-nd/4.0/legalcode` |
| `cc-by-nc-sa` | `https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode` |
| `cc-by-nc-nd` | `https://creativecommons.org/licenses/by-nc-nd/4.0/legalcode` |
| `none` | **Exclude photo** — no redistributable license |

**Assumption A1 (explicit):** No version number is stored with enum values in the database. All per-photo licenses are pinned at version 4.0 for all CC variants (except `cc0`, which is version 1.0 by definition). If a photo was submitted under an earlier version, it will be mapped to the 4.0 URI. This is generally a safe default (4.0 has broader licensor protections), but it is a known approximation.

**NULL vs `none` semantics (D-19):** The `ALTER COLUMN license DROP NOT NULL` migration allows `NULL` values in `public.observation_photos.license_code`. NULL and `none` are **semantically distinct**, not aliases:

- **`license_code = 'none'`** means **"no redistributable license"** — the contributor (or ingest path) classified the photo as unlicensed. Terminal: no future workflow will change this without contributor action.
- **`license_code = NULL`** means **"license unknown / unclassified"** — the photo has not yet been assigned a license code. Non-terminal: a future workflow (UI prompt to the contributor, an admin classifier, or an ingest backfill) may resolve it to a real code, `cc0`, or `none`.

Both states **exclude the photo from the Multimedia extension** in v1.2 (per §1.4). The distinction matters because it leaves an explicit hook for a future "classify your unclassified photos" workflow without overloading `none` to mean both "no license" and "didn't get around to choosing." Phase 5's CASE expression must therefore emit two separate `WHEN` branches for `none` and `IS NULL` — not a compound predicate — so the encoded distinction is preserved in the projection.

### 1.3 Native Contributor Consent Basis (D-08)

*Replaced 2026-10-30 ([decision 086](decisions/086-what-we-know-now-is-a-file-to-poll.md), #739).* The consent basis is the [terms of use](https://salishsea.io/terms.html), which say that sightings submitted to SalishSea.io are published under CC-BY 4.0. A contributor agrees to them in the app: with their first new sighting, which the write API refuses without the agreement, or when asked as they sign in. The store records each agreement (the version of the terms, when, and from which signed-in account), and the archive includes a contributor's sightings, and their photos, only once they have agreed; the rest stay on the map. Neither part of D-08 below ever existed: the platform policy was never written, and the notice never shipped.

As written for v1.2: the consent basis for publishing native SalishSea.io contributions under CC-BY-NC 4.0 is a two-part assertion per **D-08**:

1. **Platform-policy assertion for existing records:** Contributions already submitted to SalishSea.io are published under the platform's stated policy that sighting data is shared for conservation purposes. This is the consent basis for records in the database at the time of DwC-A publication.

2. **Submission-form license/consent notice going forward:** New contributions submitted after the v1.2 rollout must be accompanied by an explicit notice on the submission form that the data will be published in a DarwinCore Archive under CC-BY-NC 4.0. This notice is in scope for v1.2 but touches the live app runtime, which Phases 5–8 do not modify. It is flagged as a roadmap item — a small frontend task or Phase 8 extension — to be addressed before the public download link goes live (see Section 4, hosted-but-unlinked hold). See also the Deferred section of 04-CONTEXT.md.

### 1.4 License-Less Photo Exclusion (GAP-04 intersection)

Photos without a redistributable license are excluded from the Multimedia extension. Per §1.2's D-19 distinction, exclusions fall into three semantically distinct cases:

- **Native photos with `license_code = 'none'`** — classified as "no redistributable license." **Excluded.** Terminal state; only a contributor reclassification would change it.
- **Native photos with `license_code IS NULL`** — "license unknown / unclassified." **Excluded** in v1.2. Distinct from `none`: a future classification workflow could resolve these to a real license code and unblock them. Phase 5 emits this as a separate CASE branch from `none` so the distinction is preserved (per §1.2).
- **Maplify `photo_url`** — the `maplify.sightings` table stores a photo URL but no license column. Per assumption A3 (no implied license for Maplify photos), all Maplify photos are excluded from the Multimedia extension until conferral with Conserve.IO explicitly grants a redistributable license. (Semantically closest to "unknown" — but at the source level, not the record level — and resolution depends on conferral, not contributor action.)

This exclusion is a gap resolution for GAP-04. Cross-reference Section 3 (gap table: `maplify.sightings.photo_url`) and Section 2.4 (unvalidated identifier exclusion).

---

## 2. Attribution & Provenance Model

*Closes GAP-03. Specifies the DwC field mappings and `dynamicProperties` schema for Phases 5–6.*

### 2.1 Native Records — `recordedBy` and `rightsHolder` (D-09)

For records from `public.sightings` (SalishSea.io native contributions):

- **`rightsHolder`** = `contributors.name` (the individual contributor's display name). Per-record value. This exposes contributor identity as the rights holder; this is accepted as an intentional design choice per **D-09**. *Superseded 2026-10-30 (`salish-8gd.1`): [decision 006](decisions/006-provenance-graph.md), decided after this policy and reaffirmed on 2026-10-12, fixed `rightsHolder` as `SalishSea.io` on every record, the publisher of the aggregated archive (the aggregator pattern); the observer is credited in `recordedBy` and the source in `datasetName` and `dynamicProperties`. The archive has always followed 006.*
- **`recordedBy`** = same contributor display name (`contributors.name`).

When the contributor display name is absent (NULL), `recordedBy` is omitted from the record rather than filled with a placeholder; `rightsHolder` stays `SalishSea.io` (decision 006, above).

### 2.2 Third-Party Records — `recordedBy`, `rightsHolder`, `datasetName` (D-10, D-11)

For records from `maplify.sightings` (Whale Alert / Maplify via the WASEAK feed):

- **`recordedBy`** = `maplify.sightings.usernm` (the original observer's username), when non-NULL per **D-10**. Omitted when NULL.
- **`datasetName`** = a human-readable sub-source name derived from the `maplify.sightings.source` column per **D-10**. This is a mapping table from source code to display name (e.g., `orca_network` → "Orca Network"). The exact mapping is built in Phase 5 against `SELECT DISTINCT source FROM maplify.sightings` (see Assumption A2). Known values include `orca_network` and `cascadia`; `rwsas` is excluded at ingest and will not appear.
- **`rightsHolder`** = the originating sub-source organization (e.g., "Orca Network", "Cascadia Research Collective") when known from the `source` column mapping, falling back to `"Whale Alert / Maplify"` when the source is unrecognized per **D-11**. *Superseded 2026-10-30 (`salish-8gd.1`): [decision 006](decisions/006-provenance-graph.md), decided after this policy and reaffirmed on 2026-10-12, fixed `rightsHolder` as `SalishSea.io` on every record, the publisher of the aggregated archive (the aggregator pattern); the observer is credited in `recordedBy` and the source in `datasetName` and `dynamicProperties`. The archive has always followed 006.*
- **`license`** = `https://creativecommons.org/licenses/by/4.0/legalcode` (CC-BY 4.0) for all Maplify records, per §1.1 (D-20). The license is asserted upstream at Acartia (contributor registration) and applies to all records reaching SalishSea.io via the WASEAK feed.

The Whale Alert → sub-source aggregation chain is carried in `dynamicProperties` (see Section 2.3).

**Assumption A2 (explicit):** The `maplify.sightings.source` column is expected to contain values like `orca_network` and `cascadia` (lowercase, underscore-separated). If actual values differ, the mapping table in Phase 5 must be updated after querying the production database. The policy document uses these expected values as provisional labels.

### 2.3 `dynamicProperties` Schema

The `dynamicProperties` field (DwC term `http://rs.tdwg.org/dwc/terms/dynamicProperties`) carries non-standard or context-specific data as a JSON string. This field is passed through verbatim by GBIF and is not indexed or searchable — it is appropriate for fields that do not map to core DwC terms or that carry provenance detail beyond the standard model.

The canonical `dynamicProperties` schema for this archive is:

```json
{
  "travelDirection": "north",
  "aggregatorSource": "Orca Network",
  "aggregatorChain": "Whale Alert SE Alaska (Maplify) > Orca Network",
  "countIsMinimum": true,
  "unvalidatedIdentifiers": ["T065S", "T002"]
}
```

**Key definitions:**

| Key | Type | Source | Present when |
|-----|------|--------|--------------|
| `travelDirection` | string (enum) | `public.sightings.direction`, or for Maplify the direction the build read from `maplify.sightings.comments` (decision 105) | Non-NULL direction. Omitted when NULL. |
| `aggregatorSource` | string | Human-readable value from `maplify.source` mapping | All Maplify records. |
| `aggregatorChain` | string | Structured provenance chain text | All Maplify records. Encodes the full aggregation path: e.g., `"Whale Alert SE Alaska (Maplify) > Orca Network"`. |
| `countIsMinimum` | boolean | `true` when count is a known lower-bound | HappyWhale records only (see D-14, Section 5). Not emitted for exact counts or when HappyWhale is out of scope. |
| `unvalidatedIdentifiers` | array of strings | the codes the build read from the body as present (decision 105), a possible one ending in `?` (decision 109) | Non-empty only. See Section 2.4. |

Native records without Maplify provenance omit `aggregatorSource` and `aggregatorChain`. All keys are omitted when their value is NULL or inapplicable.

### 2.4 Unvalidated Whale Identifier Handling (GAP-04)

The build reads identifier-like strings (e.g., `T65As`, `T2`) from free-text observation bodies with a deterministic reader of the words, [`src/sighting-text.ts`](../src/sighting-text.ts) (decision 105; until then a regular expression, `extract_identifiers`). Only codes the text says were present are kept; one it says was absent, as in *T46s (-D)*, is not. A code the reporter says was only possibly there keeps a trailing `?` (`T99s?`), as decision 054 has a hedge carried to every consumer (decision 109).

These extracted strings are:
- **Never** emitted as `organismID`, `catalogNumber`, or any other DwC identity term. (Locked upstream — confirmed in REQUIREMENTS.md Out of Scope table.)
- **At most** listed in `dynamicProperties.unvalidatedIdentifiers` as an array, clearly labeled as unvalidated readings of the text pending individual validation.
- The `informationWithheld` term may optionally note: "Whale identifiers read from the source text but excluded from identity terms pending individual validation."

This is a GAP-04 resolution. Cross-reference Section 1.4 (license-less photo exclusion) as the other GAP-04 exclusion.

---

## 3. Data-Model Gaps & Resolutions

*Closes GAP-01. Every audited gap has an explicit resolution — none is silently defaulted.*

### 3.1 Gap Table: `public.sightings` (Native SalishSea.io Records)

| DwC Term | Source Column | Gap | Resolution |
|----------|--------------|-----|------------|
| `occurrenceID` | `sightings.id` (UUID) | No globally scoped prefix | Prefix with `salishsea:` → `salishsea:{id}`. Stable across runs (ALIGN-06). |
| `eventDate` | `observed_at` (timestamptz) | None — full timestamp available | Emit as ISO-8601 at full precision. Contributor-submitted; honest. |
| `decimalLatitude` / `decimalLongitude` | `subject_location` (geography Point) | None | Emit `ST_Y` / `ST_X`. |
| `coordinateUncertaintyInMeters` | `accuracy` (integer, nullable) | NULL when GPS not recorded | Emit when non-NULL. **Omit when NULL — never 0** (locked upstream; zero is invalid per TDWG). |
| `individualCount` | `count` (smallint, nullable, CHECK > 0) | NULL when count not observed | Emit when non-NULL (D-13). Sparse column; absence means unknown, not zero. |
| `occurrenceRemarks` | `body` (text, nullable) | May contain HTML | Strip HTML; emit as plain text. |
| `dynamicProperties` | `direction` (travel_direction enum, nullable) | No core DwC term for direction | Key: `travelDirection`. Omit when NULL. |
| `recordedBy` / `rightsHolder` | `contributors.name` (via FK) | None | `contributors.name` → both fields (D-09). |
| `scientificName` etc. | `taxon_id` (FK) | Hierarchy walk needed | Resolved by walking `inaturalist.taxa` parent hierarchy (Phase 5). |
| `basisOfRecord` | (none) | Not stored | Constant: `HumanObservation` (locked upstream). |
| `occurrenceStatus` | (none) | Not stored | Constant: `present` (D-12). All in-scope records are positive sightings. |
| `license` | (none) | Not stored | Constant for native branch: `https://creativecommons.org/licenses/by/4.0/legalcode` (CC-BY 4.0 under the terms of use, §1.1, §1.3; CC-BY-NC 4.0 until 2026-10-30). |
| `geodeticDatum` | (none) | Not stored | Constant: `WGS84` (locked upstream). |

### 3.2 Gap Table: `maplify.sightings` (Whale Alert / Maplify Records)

| DwC Term | Source Column | Gap | Resolution |
|----------|--------------|-----|------------|
| `occurrenceID` | `sightings.source` and `sightings.id` (integer) | No globally scoped prefix; and the integer is unique only within a `source`, so two Maplify sources can use the same one | Prefix with `maplify:` and the source → `maplify:{source}:{id}`. Stable across runs (ALIGN-06). *Amended 2026-11-05 ([decision 112](decisions/112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)):* it was `maplify:{id}` until then. The archive was not yet registered with GBIF, so no external holder of the old ids existed; this is the one change, and stability holds from here. |
| `eventDate` | `created_at` (timestamp) | **Gap (ALIGN-05): this is the time the report's entry form held, a stated time of the sighting and not a measured one.** Staff who transcribe reports type it, and typed times are often rounded to five minutes (37% of Orca Network's 2025 and 2026 times fall on such a minute, where chance gives 20%), so second precision would imply more precision than the time has. | Emit the full UTC timestamp (e.g., `2024-03-15T21:45:00Z`), and say in [the provenance doc](data-provenance.md) that it is the reporter's or transcriber's stated time of the sighting and can be approximate. |
| `decimalLatitude` / `decimalLongitude` | `location` (geography Point) | None for a point a collection's staff placed, or one we do not place. For a point from the public's phones the point is likely the observer's, not the animals' (decision [124](decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md), third amendment, `salish-quqf.12`) | Emit `ST_Y` / `ST_X`, except for a record of a cetacean from the public's phones (or filed under no collection) whose point is on land or within 500 m of it and for which the occurrences step placed the animals in the water 700 to 1,100 m seaward of it (`scripts/read-path/seaward.ts`): emit that placed position, and keep the reported point as text in `verbatimLatitude` and `verbatimLongitude` (the reported value rounded to six places, without trailing zeros, as `decimalLatitude` is), with `verbatimCoordinateSystem` `decimal degrees`, `verbatimSRS` `WGS84` and `georeferencedBy` `SalishSea.io`, which are empty for every other record. The coordinates are still ours to publish; this row is about where the animals are, not rights. |
| `coordinateUncertaintyInMeters` | (none) | **Gap: no accuracy stored for Maplify records** | Emit the value we state for the record, with `georeferenceProtocol` and `georeferenceRemarks` saying it is SalishSea.io's estimate and how it was set. Never emit 0. One value for each case, `scripts/read-path/uncertainty-floor.ts` holding them and `maplify_placement` in `data/reference/collections.tsv` saying whether a collection's points are placed by `staff` or by the `public`'s phones: **1,500 m** for a point a collection's staff placed, wherever it is and whatever the animal; for a point from the public's phones, or a report filed under no collection (read as the public's, by position, since we do not know who placed it): **3,000 m** round the placed position, for a cetacean on land or within 500 m of it whose animals the rule placed 700 to 1,100 m seaward; **6,000 m at the reported point** where it is on or near shore and they were not placed (the animal is not a cetacean; an iNaturalist point states an accuracy over 3,000 m (obscured or coarse); the point is on land with no water within 1,100 m, or outside the water mask; no cell 700 to 1,100 m out passes the limits on crossing land (a swim of at most 1,500 m, and no unbroken stretch of land longer than 150 m on the straight line) and is 200 m from land (a creek, a waterfront, a dead-end bay); or the build has no mask) and where the point is outside the water mask or the build has none; **1,500 m** in water farther than 500 m from land. The values are judgements, to be checked once independent positions can measure them (`salish-quqf.4`; `salish-quqf.10`, 2026-11-30, replacing a flat 5,000 m from `salish-quqf.1`; `salish-quqf.12`, 3,000 m and the placement). *Amended 2026-11-29 (Peter, [decision 124](decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md), `salish-quqf.1`):* until then this said to omit the field and never emit a fabricated value. A stated estimate, labelled as ours, is not fabricated. An empty field says the uncertainty is unknown, and we can do better than that. This row is about accuracy, not rights. |
| `individualCount` | `number_sighted` (integer, NOT NULL) | The UI view filters `BETWEEN 1 AND 1000` | Apply same filter for DwC (D-13). Emit as exact count (see D-14 correction, Section 5.2). |
| `occurrenceRemarks` | `comments` (varchar, nullable) | May contain HTML | Strip HTML; emit. |
| `recordedBy` | `usernm` (varchar, nullable) | May be NULL | Emit when non-NULL (D-10). Omit when NULL. |
| `datasetName` | `source` (varchar NOT NULL) | Short code; needs human-readable mapping | Map `source` → display name via Phase 5 mapping table (D-10). Query `SELECT DISTINCT source FROM maplify.sightings` before writing the table. |
| `rightsHolder` | `source` (derived) | Not stored explicitly | Sub-source organization when `source` maps to a known org; else `"Whale Alert / Maplify"` (D-11). |
| `dynamicProperties` | `source`, aggregation chain | No core DwC term for aggregator | Keys: `aggregatorSource`, `aggregatorChain` (see Section 2.3). |
| Multimedia `identifier` | `photo_url` (varchar, nullable) | **Gap: no license stored for Maplify photos** | **Exclude all Maplify photos from Multimedia extension** (GAP-04, Section 1.4). |
| `basisOfRecord` | (none) | Not stored | Constant: `HumanObservation`. |
| `occurrenceStatus` | (none) | Not stored | Constant: `present` (D-12). |
| `license` | (none — license is upstream at Acartia) | Asserted at Acartia contributor registration, not on the record | Constant for Maplify branch: `https://creativecommons.org/licenses/by/4.0/legalcode` (CC-BY 4.0, D-20, §1.1). |
| `geodeticDatum` | (none) | Not stored | Constant: `WGS84`. |

### 3.3 Gap Table: `public.observation_photos` (Native Photos — Multimedia Extension)

| DwC Term | Source Column | Gap | Resolution |
|----------|--------------|-----|------------|
| `identifier` | `href` (varchar) | None | Photo URL. Emit verbatim. |
| `license` (Multimedia) | `license_code` (`license` enum, **nullable** since the `DROP NOT NULL` migration) | Short code; needs URI mapping; `none` and NULL excluded with distinct semantics (D-19) | Apply per-photo converter (Section 1.2). Exclude `none` ("no license", terminal) and NULL ("unknown", non-terminal) as separate CASE branches per §1.4. |
| `type` | (none) | Not stored | Constant: `StillImage`. |
| `rightsHolder` | (via sighting → contributor) | Not stored per-photo | Inherit record-level `rightsHolder` (contributor display name). |
| Multimedia `index` | `seq` (smallint) | None | Emit `seq` for ordering. |

### 3.4 Cross-Cutting Resolution: `occurrenceStatus` (D-12)

`occurrenceStatus = present` is a constant column on every in-scope record (both `public.sightings` and `maplify.sightings`). All records in scope are positive sightings — no absence records exist. GBIF strongly recommends this term for observation data; its absence causes quality flags.

This resolves the gap noted in both source tables above. Phase 5 encodes this as a literal string constant in the `dwc.occurrences` view.

### 3.5 Cross-Cutting Resolution: `individualCount` Sparseness (D-13)

`individualCount` is emitted only when a real count exists:
- **Native:** `sightings.count` when non-NULL (`count > 0` CHECK constraint; no fabrication needed).
- **Maplify:** `maplify.number_sighted` when within valid range (`BETWEEN 1 AND 1000`, consistent with the existing UI view filter).

The column is sparse: omitting it means "count unknown," not "count = 0." This is the correct DwC semantics for `individualCount`.

---

## 4. Third-Party Redistribution Status

*Amended 2026-10-31 ([decision 101](decisions/101-the-data-download-is-public.md)): the hold below (D-05) has ended. The data check is done, and the courtesy notifications are no longer a condition: an agent added them on 2026-06-17 as what was left of an earlier permission request, which CC BY already answers, and nobody decided on them. The archive is public with every source. The notification texts in §4.2–4.4 are kept as written, for the record.*

*Closes GAP-04 (redistribution policy component). Reframed 2026-06-17: per D-20 (§1.1), the rights basis for Maplify records is now resolved upstream via the Acartia data cooperative's CC-BY assertion. The hold-but-unlinked posture (D-05) is preserved but its rationale shifts from rights-gating to data-QA-gating-with-courtesy-notification.*

### 4.1 Holding Rule (D-01, D-02, D-03, D-05, D-06) — Reframed

**Rights basis (D-20, §1.1):** All `maplify.sightings` records reach SalishSea.io via the Acartia cooperative; contributors to Acartia assert CC-BY 4.0 at registration (acartia.io/register). This resolves the redistribution rights question for the entire Maplify branch. The sections below are *not* gated on rights anymore — they're gated on data QA and courtesy.

**Build stance (D-01):** Unchanged. The `dwc` schema (Phase 5), archive generator (Phase 6), and nightly job (Phase 7) are built at full scope — native + Maplify/Whale Alert records. Reinforced by D-20: rights are not a blocker.

**Default for archive contents (D-02), reframed:** Include-and-attribute remains the technical default. The retreat conditions are now narrower:
- Per-source drop activated by a *requested* removal from a sub-source organization (rare; CC-BY does not require pre-clearance, but a source could still ask), **or**
- Per-source drop activated by data QA finding that a sub-source has structural problems (e.g., systematic bad coordinates, incompatible identifier semantics).

**Per-source drop granularity (D-03):** Unchanged mechanism. The `dwc` projection must still support `WHERE maplify.source != …` filtering, now for QA/courtesy use rather than rights use.

**Hosted-but-unlinked hold (D-05), reframed as data-QA gate:** The gate is preserved but its rationale changes:
- **New primary rationale:** A QA pass on the projected Maplify records before public surfacing. The data was fetched for situational awareness (per WASEAK terms-of-use); republishing it as a research-grade archive raises the quality bar. The hold gives time to verify schema mapping, coordinate sanity, identifier handling, and absence of systematic data issues against `dwc.occurrences` output.
- ~~**Secondary rationale:** Courtesy notification to Whale Alert/Conserve.IO, Orca Network, and Cascadia Research — informing them that SalishSea.io will republish their Acartia-licensed records, gathering attribution preferences, surfacing concerns.~~ *Dropped 2026-10-31 ([decision 101](decisions/101-the-data-download-is-public.md)).*
- ~~**Mechanism:** Nightly job (Phase 7) publishes the archive to the stable `/dwca/` URL as designed. Only the frontend link (Phase 8) is suppressed. State = "unlisted," not private.~~ The archive has been linked from the About page since 2026-06-18.
- **Exit criteria:** *Ended 2026-10-31 ([decision 101](decisions/101-the-data-download-is-public.md)): the QA pass is done, and the notifications are no longer a condition.* ~~Both (a) QA pass on Maplify records, and (b) courtesy notifications sent (acknowledgment not required for the secondary rationale — sent + reasonable response window is sufficient).~~

**Native-only public eligibility (D-06):** Native records may be publicly linked independently of the Maplify QA gate, once their contributor has agreed to the terms of use (§1.3). *Amended 2026-10-30: the condition was the D-08 consent notice, which never shipped and is replaced.*

**D-07 — Closed 2026-10-31 ([decision 101](decisions/101-the-data-download-is-public.md)):** one archive, its native records filtered at build time by each contributor's agreement to the terms of use. ~~Open question — D-07 (flagged for Phase 7/8 planner): Unchanged. D-06 still implies a possible native-only archive variant; the implementation choice (separate archive vs. build-time filter) is for the Phase 7/8 planner.~~

### 4.2 Whale Alert / Conserve.IO (Maplify data platform operator)

**Important disambiguation:** There are two unrelated services named "Whale Alert":
- **`whale-alert.io` / `developer.whale-alert.io`** — a cryptocurrency blockchain transaction tracking service. Its prohibitive Terms & Conditions belong to this crypto service and are **irrelevant to this project**. Do not use these ToS when assessing redistribution rights.
- **`whalealert.org` / Conserve.IO** — the marine mammal whale sighting app operated by Conserve.IO (partnered with IFAW, NOAA). This is the entity that operates the WASEAK API from which SalishSea.io fetches `maplify.sightings` data.

**Rights basis (resolved):** Per D-20 / §1.1, Conserve.IO operates the WASEAK API on the Acartia data cooperative stack (acartia.io). Contributors to Acartia (including Conserve.IO-managed feeds and the sub-sources flowing through them) assert CC-BY 4.0 at registration. The rights question is resolved upstream — Conserve.IO does not need to grant additional permission, and SalishSea.io does not need to ask.

**Earlier framing, corrected:** Prior drafts of this section noted Conserve.IO's privacy policy (which describes internal retention) and the WASEAK API ToS (which restricts user behavior to "situational awareness") and concluded no redistribution license was stated. That conclusion was wrong — it missed the Acartia layer. The Acartia CC-BY assertion sits upstream of both the privacy policy and the API ToS and grants the redistribution license those documents don't address.

**Contact surface:** `info@whalealert.org` (Conserve.IO / Whale Alert marine mammal app). Identified via IFAW as the contact for scientific data requests.

**Notification (no longer a "conferral question"):**

> "SalishSea.io fetches whale sighting records from your WASEAK API (maplify.com/waseak) as part of our citizen science platform. We are preparing to republish these records in a DarwinCore Archive under the CC-BY 4.0 terms asserted upstream at Acartia (acartia.io/register), with structured attribution to each sub-source. As a courtesy: we want to flag this before our public link goes live, share attribution language we plan to use (e.g., `datasetName` and `rightsHolder` set to the originating sub-source), and ask whether you have preferences on attribution wording or contact-of-record for the Conserve.IO-managed aggregator surface."

**Current status:** Rights resolved (Acartia CC-BY). The hold has ended and no notification is a condition ([decision 101](decisions/101-the-data-download-is-public.md)). ~~**Hold remains** under D-05's reframed rationale — primary gate is now Maplify data QA, secondary is this courtesy notification window.~~

### 4.3 Orca Network

**Status:** As a contributor to Acartia (via the Conserve.IO / Whale Alert ecosystem), Orca Network's records reach SalishSea.io carrying the cooperative-wide CC-BY assertion. Rights resolved.

**What is publicly stated:** Orca Network collects cetacean sighting reports from a PNW volunteer network. Their site notes that "collated sightings data provides invaluable and ongoing insight" and that data is shared "with researchers and natural resource managers." Orca Network is a named sub-source in `maplify.sightings.source` and a partner in the Whale Alert/Conserve.IO/Acartia ecosystem.

**Contact surface:** `orcanetwork.org` — no direct data-use contact found. The organization is a small PNW-based nonprofit; direct inquiry may require a general contact form.

**Notification (no longer a "conferral question"):**

> "SalishSea.io receives sighting records attributed to Orca Network via the Maplify/Whale Alert WASEAK feed, which is part of the Acartia data cooperative. We are preparing to republish these records in a public DarwinCore Archive under the CC-BY 4.0 terms asserted at Acartia, with `datasetName = 'Orca Network'` and `rightsHolder = 'Orca Network'`. As a courtesy notification: do you have preferred attribution language, a different rightsHolder string, or a contact-of-record we should cite?"

**Current status:** Rights resolved (Acartia CC-BY). The hold has ended and no notification is a condition ([decision 101](decisions/101-the-data-download-is-public.md)). ~~**Hold remains** under D-05's reframed rationale.~~

### 4.4 Cascadia Research Collective

**Status:** As a contributor to Acartia (via Whale Alert/Conserve.IO submissions), Cascadia Research's records carry the cooperative-wide CC-BY assertion. Rights resolved. (This is also consistent with Cascadia's own Hawaii OASIS dataset on OBIS-SEAMAP, which is published openly — they are demonstrably comfortable with open licensing.)

**What is publicly stated:** Cascadia Research is a Washington-state nonprofit focused on cetacean and marine mammal research. Their publicly available Hawaii OASIS dataset on OBIS-SEAMAP is published under CC-BY-NC 4.0.

**Contact surface:** `strandings@cascadiaresearch.org`; phone 360-943-7325.

**Notification (no longer a "conferral question"):**

> "We receive sightings attributed to Cascadia Research via the Maplify/Whale Alert WASEAK feed, which is part of the Acartia data cooperative. We are preparing to republish these records in a public DarwinCore Archive under the CC-BY 4.0 terms asserted at Acartia, with `datasetName = 'Cascadia Research Collective'` and `rightsHolder = 'Cascadia Research Collective'`. As a courtesy: do you have a preferred attribution string, a citable contact-of-record, or any concerns about this republication?"

**Current status:** Rights resolved (Acartia CC-BY). The hold has ended and no notification is a condition ([decision 101](decisions/101-the-data-download-is-public.md)). ~~**Hold remains** under D-05's reframed rationale.~~

### 4.5 Hold Exit — Data QA + Courtesy Window

*Exited 2026-10-31 ([decision 101](decisions/101-the-data-download-is-public.md)): the data check was done on 2026-10-30 and its one systematic finding fixed (#805, #806); the courtesy window is no longer a condition. The text below is as it was.*

~~The hold-but-unlinked posture (D-05, reframed) exits when both conditions are met:~~ As written, the hold was to exit when both conditions below were met; the first was, and the second was dropped:

1. **Data QA pass:** A reviewer has examined `dwc.occurrences` output for Maplify records and confirmed it does not have systematic issues that would embarrass a downstream researcher (e.g., bad coordinates, malformed identifiers, schema-mapping errors). Specific QA criteria are out of scope for this policy doc — defined per the Phase 5/6 verification workflow. This is the primary gate.
2. ~~**Courtesy notification window:** Notifications per §4.2/4.3/4.4 have been sent and a reasonable response window has elapsed (defined informally — typically 2–4 weeks). Acknowledgment is welcomed but not required. This is the secondary gate.~~ *Dropped.*

~~Both gates are out-of-band, non-engineering tasks — tracked here, not in the roadmap as code phases. When both clear, the frontend link (Phase 8) is updated to include third-party records.~~ If a sub-source asks to be excluded, at any time, the per-source filter (D-03) is activated for that sub-source.

---

## 5. Scope Clarifications

*Addresses remaining scope boundaries and the D-14 correction.*

### 5.1 Sources Excluded from v1.2

The following sources are **excluded from v1.2 scope** per REQUIREMENTS.md Milestone Scope:

- **iNaturalist** (`inaturalist.observations`): Already published to GBIF by iNaturalist as the canonical source. Including these records in the SalishSea.io DwC-A would create duplicate GBIF records. Excluded entirely.
- **HappyWhale** (`happywhale.encounters`): Already published to GBIF by HappyWhale as the canonical source. Same duplication concern. Excluded entirely.

The `public.occurrences` UI view includes iNaturalist and HappyWhale rows — but the `dwc.occurrences` view in Phase 5 is built directly from source tables, not from `public.occurrences`, and filters to native + Maplify only.

### 5.2 D-14 Min-Count Correction (No-Op for v1.2)

**CONTEXT.md D-14** reads: "Where a count is a known lower-bound / min-count (maplify `min_count`), emit it as `individualCount` but flag the minimum/range in `dynamicProperties`."

**This contains a documentation inaccuracy, corrected here per RESEARCH.md:**

The `min_count` column does **not** exist on `maplify.sightings`. Inspecting the schema confirms:
- `maplify.sightings.number_sighted` — integer, NOT NULL. This is always an exact count for Maplify records; it is not a minimum or lower bound.
- `happywhale.encounters.min_count` — integer, nullable. This is the min-count column that D-14 was describing, not a Maplify column.

**Consequence for v1.2:** HappyWhale is excluded from v1.2 scope (Section 5.1). Therefore, D-14's min-count flagging logic applies to **zero in-scope records** in this milestone. D-14 is a no-op for v1.2.

**Preservation of policy:** D-14 (emit `individualCount` from min-count, flag minimum in `dynamicProperties.countIsMinimum`) is preserved in this document for when HappyWhale is added in a future milestone (REQUIREMENTS.md v2 requirement SRC-01). Phase 5 does not need to implement D-14 logic for v1.2; it should be noted as a future extension point.

**Self-contained correction:** This policy document is authoritative; a downstream reader does not need to reconcile CONTEXT.md D-14's "maplify `min_count`" wording with RESEARCH.md. The correct mapping is: D-14 applies to HappyWhale `min_count`; Maplify uses exact `number_sighted`; D-14 has no v1.2-applicable records.

### 5.3 `rwsas` Excluded at Ingest

The `rwsas` source is excluded at the Maplify ingest function level (`WHERE source != 'rwsas'`). This means `rwsas` records may not exist in `maplify.sightings` in the production database (Assumption A4). The `dwc` projection in Phase 5 should apply the same filter. Verify before writing the DwC filter by querying the production database.

### 5.4 `dynamicProperties` Is Not GBIF-Indexed

`dynamicProperties` is passed through verbatim by GBIF and is not indexed, searchable, or parsed as structured data by the GBIF portal. This is intentional and appropriate for the non-standard fields used in this archive (`travelDirection`, `aggregatorChain`, `countIsMinimum`, `unvalidatedIdentifiers`). Any field intended for GBIF filtering or faceting must use a core DwC term or an established extension.

### 5.5 iNaturalist Identifications and Comments Are Mirrored, Not Published (D-23)

*Amended 2026-11-02 ([decision 107](decisions/107-a-sightings-card-shows-what-people-said-on-inaturalist.md)):* an iNaturalist sighting's card now shows its comments and the remarks on its identifications, each credited to its author, and how many people identified it as each taxon. They are shown there and nowhere else. SalishSea.io is non-commercial (Peter), which meets the NC condition of the CC BY-NC license the comments fall under, and the credit meets BY. The heading keeps its old wording so that links to it still work.

The build's iNaturalist mirror keeps each observation's identifications and comments. Of an identification: who made it (their iNaturalist id, login, display name and ORCID), as which taxon, when, whether it is still current, whether it was the observer's own, whether it disagreed with what came before, whether the identifier took the computer-vision suggestion, whether iNaturalist's moderators hid it, and what the identifier wrote with it. Of a comment: who wrote it, in the same terms, when, whether it was hidden, and its text. An identification or comment whose account iNaturalist has deleted is kept as iNaturalist returns it, with no author, but not used ([decision 081](decisions/081-what-inaturalist-takes-down-we-take-down.md)). They are kept so we can derive a confidence of our own ([decision 075](decisions/075-an-inaturalist-observation-is-evidence-and-identifications.md)) and read the animals people name in them ("T109As"), as we read Maplify's comments. They are **not republished** beyond the sighting's own card: not on the map's labels, not on profile pages, not in the Darwin Core archive, which excludes iNaturalist anyway (§5.1) (**D-23**, amended by decision 107).

**Basis.** iNaturalist licenses an observation and each photo separately, and offers no license choice for an identification. Its Terms of Service license contributed content under CC BY-NC "unless you specify otherwise when you post", so an identification by someone other than the observer falls under its author's default CC BY-NC, outside the observation's own license. Peter asked iNaturalist's forum how that default applies to comments and identifications ([Comment licensing](https://forum.inaturalist.org/t/comment-licensing/80310), 2026-06): the replies read it the same way, and no staff answered, so the question is open upstream as of 2026-10-10. It doesn't need settling for this use. Most of what is stored is fact (who named which taxon, and when), the weakest ground for a copyright claim. The text is the expressive part, and CC BY-NC allows storing and using it non-commercially, which is all this does.

**What is not stored:** the text of an identification or comment that iNaturalist's moderators have hidden; the row and its `hidden` flag are kept, so we know it existed, but not what iNaturalist took out of view. Nor iNaturalist's `category` (an identification's standing against the community taxon), a derived value 075 declines to adopt.

**Reading an animal out of a comment is not republishing it.** Peter ruled so on 2026-10-12: a code someone names in a comment or an identification becomes one of the sighting's, shown on its card and linking it to the animal's profile page, as a code in the observer's description does ([decision 106](decisions/106-a-comment-can-name-the-animal-a-sighting-was.md)). ~~Visitors see the code, not the comment, and nothing says who named the animal.~~ Since decision 107 the card also shows the comment, credited, at its foot (below).

**What the card shows ([decision 107](decisions/107-a-sightings-card-shows-what-people-said-on-inaturalist.md)).** At the foot of an iNaturalist sighting's card, after who observed it: how many people identified it as each taxon, without their names; and each comment, and each identification with a remark, in full, under its author's name as iNaturalist credits them (display name, else login) and the day it was written. Not what the moderators hid, not a withdrawn identification, not what a deleted account wrote. The card's link to the observation on iNaturalist is the link to the original. Peter settled the license's two conditions on 2026-11-02: SalishSea.io is non-commercial (NC), and each comment is credited to its author (BY). Showing any of this anywhere else, on a profile page, a map label or in a download, would need its own pass.

---

## 6. Dataset Identity & EML Content

*Specifies the archive as a dataset: how SalishSea.io identifies itself in EML, what `eml.xml` carries, and the SQL surface (`dwc.datasets`) Phase 6 reads from. Resolves the gap that ROADMAP.md commits Phase 6 to producing `eml.xml` without prior planning ever specifying its content or identity model.*

### 6.1 Reification: `dwc.datasets` (D-15)

Dataset-level metadata is reified as a SQL relation `dwc.datasets` rather than encoded inside the Phase 6 serializer (**D-15**). The serializer reads from this relation and emits `eml.xml`; the relation is the single source of truth.

**Rationale:**
- One source of truth for dataset identity, license, contacts, and coverage. Phase 6 does not duplicate these as string constants.
- Edits are SQL operations — version-controlled, reviewable, reversible.
- Per-record `datasetName` / `datasetID` in `dwc.occurrences` derive via join, eliminating string duplication between record-level attribution and dataset-level EML.

**Form (table vs view):** Decided in Phase 5. A table fits if dataset metadata may be edited without a schema deploy. A view (e.g., over a `VALUES` list or a config-backed source) fits if dataset metadata is treated as source code. Phase 5's planner picks one with a written rationale.

### 6.2 Shape: One Row Now, Many-Row Schema (D-16)

The archive ships as a single GBIF dataset for v1.2, matching the single-dataset pattern used by comparable aggregators (iNaturalist, eBird publish one dataset and distinguish sub-sources per-record) (**D-16**). `dwc.datasets` contains exactly one row in v1.2.

The schema must be sized for future per-source constituents (native, Maplify aggregator, Orca Network, Cascadia Research) so that adding them is a SQL insert plus a Phase 6 EML extension — not a schema migration. Required columns:

- `dataset_id` — primary identifier (URI; see §6.3)
- `parent_dataset_id` — nullable self-FK; NULL for v1.2's single row
- `title`, `abstract`, `pub_date`, `language`
- `intellectual_rights` — license URI per dataset (the single v1.2 row carries the CC-BY-NC 4.0 URI from §1.1; CC-BY 4.0 since 2026-10-30)
- `creator_name`, `creator_email`, `creator_role`
- `metadata_provider_name`, `metadata_provider_email`
- `contact_name`, `contact_email`, `contact_role`
- `geographic_coverage`, `temporal_coverage`, `taxonomic_coverage` — see §6.5
- `methods` — free text

Per-record `datasetName` and `datasetID` in `dwc.occurrences` continue to distinguish sub-sources (per §2.2) without requiring multiple `dwc.datasets` rows. The two layers are independent: per-record attribution works with one dataset row; constituent rows can be added later if and when GBIF registration warrants it.

### 6.3 `datasetID` URI Scheme (D-17)

Dataset identifiers use the URI pattern `https://salishsea.io/datasets/{slug}` (**D-17**).

- v1.2 single row: slug chosen in Phase 5 (e.g., `occurrences-v1` — the specific slug is not load-bearing on this document).
- Future constituents would use slugs like `/datasets/native`, `/datasets/orca-network`, `/datasets/cascadia`, `/datasets/maplify`.
- The URI does not need to resolve in v1.2 — it is a stable opaque identifier. A landing page can be added in a later milestone without changing the identifier.

**Per-record `datasetID`:** `dwc.occurrences.datasetID` is populated by joining to `dwc.datasets` — in v1.2 the join collapses to a single constant URI on every row. When constituents are reified, the join key shifts to a sub-source → `dwc.datasets.dataset_id` mapping (the same mapping that already produces `datasetName` per §2.2).

### 6.4 Publisher Identity (D-18)

| EML Role | Value |
|----------|-------|
| `creator` (publisher) | SalishSea.io (organizational) |
| `metadataProvider` | SalishSea.io (organizational) |
| `contact` | Peter Abrahamsen (individual) |

(**D-18**) Hybrid pattern: organizational publisher with a working individual contact. Survives a maintainer handoff without re-issuing the identifier, while keeping the contact actually reachable.

**Email handling:** `contact_email` is populated in `dwc.datasets` (one row in v1.2). The address is **not committed to this policy document** — the planning directory may be open-sourced in the future and the address should not be redacted from history. Phase 5 seeds the value at projection time.

### 6.5 Coverage Fields — Derived vs. Stated

EML coverage fields in v1.2 are populated as follows:

| Field | Source | Notes |
|-------|--------|-------|
| Geographic coverage | Stated bbox: the Acartia fetch extent (36–54°N, 120–136°W), with prose stating the two-part scope | Not derived — dataset *scope* is stated even when realized data omits edges. The box is the Southern Resident range because killer whales are held across all of it; every other Maplify/Whale Alert taxon is held only inside the Salish Sea + Strait of Juan de Fuca (the rule is applied to that source), and the `geographicDescription` must say so (decision [036](decisions/036-ingest-scope-killer-whales-range-wide.md)). |
| Temporal coverage | Derived at generation time | `MIN(eventDate)` to `MAX(eventDate)` from `dwc.occurrences`. Phase 6 computes this from the projection; not stored in `dwc.datasets`. |
| Taxonomic coverage | Stated as the Salish Sea marine-mammal remit — Cetacea, Pinnipedia, Lutrinae | Intentional taxonomic scope (decision [027](decisions/027-marine-mammal-scope-whale-centric-identity.md)). The realized `DISTINCT scientificName` list may be appended as a secondary block if useful, but the primary coverage is intentional, not realized. **The prose must state the SRC-01 gap** (gated by `verify-artifact` SC#4c): §2 excludes iNaturalist and HappyWhale, which hold nearly every pinniped and otter record we carry, so the realized archive is overwhelmingly cetacean and consumers seeking non-cetacean records should look to those publishers. Published `taxonomicClassification` names must resolve in the GBIF backbone where one exists: `Cetacea` (Order), `Phocidae` and `Otariidae` (Family). Never iNaturalist's `Phocoidea`, and not `Pinnipedia` — a GBIF synonym, kept to the prose (see 027). |
| Methods | Free text in `dwc.datasets.methods` | Describes data acquisition (native submissions via SalishSea.io app + Maplify/Whale Alert WASEAK feed). Specific wording authored in Phase 6 against the schema. |

### 6.6 Per-Record vs. Dataset-Level License Reconciliation

§1.1 fixes per-record `license` as a constant CC-BY-NC 4.0 URI. §6.2's `intellectual_rights` column carries the same URI on the single v1.2 row. The redundancy is harmless in v1.2 (one row, one URI, two surfaces).

When constituents are added later and may carry distinct licenses (cf. the Acartia/CC-BY note from the v1.2 UAT against §1.1), the two surfaces diverge:
- Per-record `license` becomes per-constituent (joined from `dwc.datasets.intellectual_rights`).
- §1.1's "constant CC-BY-NC 4.0" becomes "default for native; joined per-constituent for third-party."

This is a future-work note, not a v1.2 action. The schema in §6.2 already supports the future shape; only §1.1's wording and Phase 5's projection logic would need to evolve.

### 6.7 Open Items Owned by Phase 6

Phase 6 picks up these authoring tasks against the §6.2 schema:

- Title, abstract, methods free text
- Geographic bbox values (against a chosen reference)
- Slug for the v1.2 row's `dataset_id`
- Email address for `contact_email` (populated in `dwc.datasets`, not in code)
- Author the EML serializer to read `dwc.datasets` (one row) and compute derived temporal coverage from `dwc.occurrences`

Phase 5 owns:
- Deciding table vs view (§6.1)
- Seeding the single v1.2 row
- Wiring `dwc.occurrences.datasetID` to join `dwc.datasets`

---

## 7. Reference & Catalog Source Rights

*Governs rights for external **reference/catalog** sources mirrored as ingest inputs — distinct from the occurrence-record redistribution question in §4. Added 2026-07-07.*

### 7.1 Bigg's Killer Whale Designation & Nickname Sheet (D-21)

**Source.** The community-maintained Google Sheet "Bigg's Orca/Killer Whale Nick Names" (maintainer `vitalocean@gmail.com`, the curator behind the "Transient/Bigg's Orca Nick Naming Page"). Mirrored at [`data/biggs-ids.tsv`](../data/biggs-ids.tsv); provenance and refresh notes in [`data/README.md`](../data/README.md).

**Determination (D-21).** The **factual** content is not subject to copyright (facts are uncopyrightable — *Feist v. Rural*) and is what we use: local (BC/WA) and regional (Alaska/California) designations, genealogy (matriline / mother), birth years, sex, deceased status, the naming authority, and the *etymological facts* recorded in the story column (e.g. an animal "named for Pedder Bay, where the T2s were held captive in 1970"). These may be mirrored, stored in the individuals/subjects catalog, and surfaced in the app.

**Two carve-outs preserved:**

1. **Creative prose.** A minority of story cells contain original expression (short essays, personal narrative) that carries a thin copyright as authored text. Where we surface such an entry, we **state the underlying fact in our own words** rather than reproduce the passage verbatim.
2. **Compilation.** The selection and arrangement of the sheet is the maintainer's compilation. We do not republish the sheet wholesale as a product; the mirror is an internal baseline for change-detection and seeding. The maintainer / naming page is **credited** as the source of nickname provenance wherever nickname or story facts are surfaced — this credit rides on the naming-authority (`parties`) in the catalog model.

**Scope note.** This is an **ingest-side reference source**, not an occurrence-record redistribution question. If catalog/individual data derived from it is ever *exported* (e.g. a validated `organismID` to GBIF/OBIS), that export gets its own rights pass at that time — §7 authorizes internal use and in-app surfacing, not third-party redistribution of the compilation.

### 7.2 NOAA NWFSC Southern Resident Census File (D-22)

*Added 2026-09-29; adopted 2026-10-06, approved by Scott Veirs together with the register's choice of source, [animals ADR-0023](https://github.com/salish-sea/animals/blob/70461f3d3c30f1bcd3a324e3f501e845573b14d2/decisions/0023-southern-residents-from-noaas-census-file.md), tracked in [salish-sea/animals#44](https://github.com/salish-sea/animals/issues/44). This entry governs what we surface from it.*

**Source.** `orca.csv` in NOAA Northwest Fisheries Science Center's [`noaa-nwfsc/srkw-status`](https://github.com/noaa-nwfsc/srkw-status) (the `kwdemog` R package, maintained by Eric J. Ward). It has one row per Southern Resident since the census began: designation, birth and death year, pod, founding matriline, mother and sex. The animals register imports it at a pinned commit, and it reaches this repository only through the register ([051](decisions/051-group-hierarchy-is-the-registers.md)).

**Determination (D-22).** The file is used without asking permission:

1. **It is a U.S. government work.** The repository's README says it "was created by U.S. Government employees as part of their official duties" and "is in the public domain within the United States" (17 U.S.C. §105).
2. **Its content is factual anyway:** designations, years, sex and maternity. Facts are not copyrightable (*Feist*), which is the ground D-21 already stands on.

The repository also carries a GPL-3 `LICENSE.md`, and its `DESCRIPTION` declares `GPL (>=3)`. That license governs the package's **code**. It cannot attach to public-domain facts, and we copy no code. This discrepancy is recorded so it is not rediscovered as a blocker.

**Credit.** The observations behind the file are the Center for Whale Research's annual photo-identification census, made under NOAA contract. Wherever Southern Resident catalogue data is surfaced, **CWR is credited as the observer and NOAA NWFSC as the publisher of the table**. We credit CWR even though no license requires it: this is D-02's include-and-attribute default applied to a reference source. The courtesy request to CWR (the register's `CWR` source row, "not-yet-requested") stays open for what the file lacks, such as ID photos and guide content. It does not gate this data.

**Not covered.** Nicknames and naming stories (The Whale Museum, the Samish Indian Nation and others) are not in this file. They get their own entry when a source is chosen, on D-21's terms: naming facts are used, and creative prose is restated, not reproduced. The same export caveat as §7.1 applies.

### 7.3 Which Salmon Run in Which River: WDFW and NWIFC's SWIFD, and DFO's NuSEDS (D-24)

*Added 2026-10-19, by Peter.*

**Use.** The basemap labels each named river near its mouth with the salmon and steelhead runs that use it, such as "Chinook (spring, summer, fall) · coho · chum · pink (odd years) · sockeye · steelhead (summer, winter)", to suggest why resident killer whales might be off a river mouth at a given season. The labels are distilled per river from two datasets; neither dataset is republished.

**Sources.**
- **Washington: SWIFD**, the Statewide Washington Integrated Fish Distribution, co-stewarded by WDFW and the Northwest Indian Fisheries Commission (NWIFC) for the western Washington treaty tribes. One record per stream reach, species, run and use (spawning, rearing, presence), about 73,000 reaches. Its stated terms, in the licence field of [WDFW's ArcGIS Online item](https://www.arcgis.com/home/item.html?id=4ed1382bad264555b018cc8c934f1c01), are "The dataset is open for public consumption", with editing limited to invited participants. No licence is named, and as Washington state works are not public domain by statute, the dataset's status alone doesn't settle reuse.
- **British Columbia: NuSEDS**, Fisheries and Oceans Canada's New Salmon Escapement Database, under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada), as published on [open.canada.ca](https://open.canada.ca/data/en/dataset/c48669a3-045b-400d-b730-48aafe8c5ee6). Its census sites give each population's stream, species and location.

**Determination (D-24).** Both are used without asking permission:

1. **What we take is facts.** That coho, fall chum and odd-year pink use a river is a fact about the river, not copyrightable (*Feist*), the ground D-21 and D-22 stand on. A label per named river is a summary of those facts.
2. **The compilation is not reproduced.** We don't publish SWIFD's or NuSEDS's records, reaches or geometry, only the runs per named river, as D-21's compilation carve-out requires.
3. **SWIFD's stated terms open it to the public,** and NuSEDS's licence permits reuse with attribution.

**Credit.** Wherever the labels appear, the map's attribution credits "Salmon runs: WDFW and NWIFC; Fisheries and Oceans Canada". NuSEDS's licence requires its credit; SWIFD's is D-02's include-and-attribute default, as D-22 applies it.

**Courtesy notes.** WDFW's Fish Program (Science Division, named as SWIFD's contact) and NWIFC are told what we use and how, as a courtesy; as in D-22, the note doesn't hold up the work.

**Not covered.** Steelhead in British Columbia are not in NuSEDS, which holds the five Pacific salmon; another source would need its own entry.

### 7.4 Which Water a Sighting Was In: the Basemap's Water Regions (D-25)

*Added 2026-10-31, by Peter (`salish-fwyt.2.1`).*

**Use.** Each sighting's place is the name of the water region its point is in, such as "Haro Strait" or "Mud Bay (Lopez Sound)" ([decision 099](decisions/099-a-sightings-place-is-its-water-region.md)). The site's cards show it, and the Darwin Core archive gives it as each record's `locality`. The regions are the SalishSea.io basemap's ([its decision 027](https://github.com/salish-sea/basemap/blob/90569a0/decisions/027-every-water-name-has-a-region-and-the-regions-cover-the-water.md)): one for each water name the map labels, covering the water from 42°N to 51.5°N.

**Sources.** Government data only, by Peter's choice when the regions were built:
- **The names and outlines of US waters,** from the USGS's Geographic Names Information System, and **the land as NOAA's charts draw it:** US government works, in the public domain.
- **The names and outlines of Canadian waters,** from Natural Resources Canada's Canadian Geographical Names Database, under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- **British Columbia's shore,** the province's terrestrial boundary, under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

Nothing in the regions comes from OpenStreetMap.

**Determination (D-25).** Used without asking permission: two of the sources are in the public domain, and both open government licences permit any use, commercial included, given the attribution statement each specifies. What reaches a record is a name, which is a fact, chosen by a point-in-region lookup; the outlines are not republished.

**Credit.** Both licences ask for the same kind of sentence wherever their information is used. The archive's metadata (`eml.xml`, its intellectual rights) says that each record's locality comes from the basemap's water regions and "contains information licensed under the Open Government Licence – Canada and the Open Government Licence – British Columbia". On the site, where every sighting's card names its region, the About page carries the same statement; the map's attribution also names the sources ("Water regions: USGS GNIS, Natural Resources Canada, NOAA, Province of British Columbia") while the regions layer is shown.

**Not covered.** A sighting's landmark ([decision 100](decisions/100-a-sightings-landmark-is-a-name-reporters-use.md)) is not in the archive: some landmarks' names and positions are OpenStreetMap's, under the ODbL, which the archive keeps out.

### 7.5 The Animals Pages' Photos: Hand-Picked from iNaturalist (D-26)

*Added 2026-12-12 ([decision 136](decisions/136-an-animals-page-and-a-page-for-each-group.md)).*

**Use.** The animals pages (`/animals`, `/whales`, `/pinnipeds`) show each species, and the fish Southern Residents eat, by photos picked by hand from iNaturalist observations, listed with each photo's observation, photographer and licence in [`data/field-guide/entries.json`](../data/field-guide/entries.json). Unlike a sighting card's photos, these are shown for what they depict, not as evidence of a report.

**Determination (D-26).** A photo is used only under CC0, CC BY, CC BY-SA or CC BY-NC 4.0, without asking permission. NC is met because SalishSea.io is non-commercial (Peter, 2026-11-02, [decision 107](decisions/107-a-sightings-card-shows-what-people-said-on-inaturalist.md)). No photo under a No Derivatives licence is used, because the pages crop every photo to one shape; nor one with all rights reserved.

**Credit.** Each photo's caption names its photographer as iNaturalist credits them, linking the observation, and names its licence, linking the licence's deed, as the Creative Commons licences ask.

**Takedown.** What iNaturalist takes down, we take down ([decision 081](decisions/081-what-inaturalist-takes-down-we-take-down.md)): the build checks each photo against the observation as its iNaturalist mirror holds it, and stops showing a photo that has gone from its observation, been hidden, been relicensed outside the four above, or whose observation has had a photo taken down. A photo of an observation the mirror doesn't hold (the fish, and a few mammals photographed outside the area it fetches) can't be checked that way and is shown as it was checked in.

### 7.6 Kelp and Eelgrass Beds: the Basemap's Habitat Layer (D-27)

*Added 2026-12-16, by Peter (`salish-xg2c`).*

**Use.** The map's "Habitat" layer, off by default, draws the basemap's kelp and eelgrass ([its decision 033](https://github.com/salish-sea/basemap/blob/930f95f/decisions/033-kelp-and-eelgrass-beds-are-one-hidden-layer-from-surveys.md)), with our own haul-out sites (decision 040). Three kinds of shape come from the sources: outlines of kelp and eelgrass beds; lines along the shore where Canada's aerial video saw eelgrass; and Washington DNR's monitoring areas where eelgrass was recorded, which DNR warns are not continuous beds and which the map draws fainter. Unlike the salmon runs (§7.3), what is shown is the sources' own shapes, simplified, not facts distilled from them. Nothing of them reaches the Darwin Core archive.

**Sources.**
- **Washington:** the Kelp Forest Monitoring Alliance of Washington State's kelp beds, with data from the Samish Indian Nation, the Northwest Straits Commission and county marine resources committees, and Washington DNR; and Washington DNR's eelgrass monitoring areas. Both are published on public ArcGIS services with a disclaimer and no licence.
- **British Columbia:** the province's CRIMS kelp beds, under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), and Fisheries and Oceans Canada's National Eelgrass Dataset (NETForce), under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). NETForce's records name each surveyor's contact by email address; the basemap doesn't copy them.

**Determination (D-27).** Used without asking permission. The two open government licences permit it with attribution. For the two Washington sources, which state no licence, Peter decided that crediting them by name is enough, as D-24 does for SWIFD's stated terms: they are published openly by public bodies and their partners for public use, and the layer is shown only to a visitor who switches it on.

**Credit.** While the layer is shown, the map's attribution reads "Kelp and eelgrass: Kelp Forest Monitoring Alliance (Samish Indian Nation, Northwest Straits Commission, Washington DNR), Washington DNR, Province of British Columbia, Fisheries and Oceans Canada", from the basemap's style. The two open government licences' statement is on the About page, which says that the basemap, its Habitat layer among its parts, "contains information licensed under the Open Government Licence – Canada and the Open Government Licence – British Columbia".

### 7.7 The Outline of the Salish Sea: the Basemap's Basin (D-28)

*Added 2026-12-29 (`salish-7kxr`).*

**Use.** The map's Salish Sea region is the outline of the sea and the land that drains to it ([decision 022](decisions/022-regions-filter-data.md)): it decides which sightings the region shows, and the map draws its edge and shades what is outside. The outline is the basemap's ([its decision 036](https://github.com/salish-sea/basemap/blob/87ad6c4da411f0358c2f54955f9898b83cf70cc2/decisions/036-the-salish-seas-basin-is-published-as-one-outline.md)), and a copy is in this repository and in the site's code. Nothing of it reaches the Darwin Core archive.

**Sources.** The USGS's Watershed Boundary Dataset, a US government work in the public domain, and British Columbia's Freshwater Atlas, under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). The idea of showing the basin came from [Stefan Freelan's map](https://salishsea.wwu.edu/salish-sea-surrounding-basin) at Western Washington University, whose terms allow only non-commercial use; nothing is traced or copied from it.

**Determination (D-28).** Used without asking permission: one source is in the public domain, and the other's licence permits any use with attribution.

**Credit.** The map's attribution reads "The Salish Sea and the land that drains to it: USGS, Province of British Columbia". The licence's own statement is on the About page, with the rest of the basemap's.

---

## Decision Index

All D-numbers are cited in the sections above. For reference:

| Decision | Section(s) | Summary |
|----------|-----------|---------|
| D-01 | 4.1 | Build at full scope; engineering does not wait on rights questions |
| D-02 | 4.1 | Include-and-attribute default; retreat only on requested removal or QA finding (reframed by D-20 — was: explicit prohibition or conferral "no") |
| D-03 | 4.1 | Per-`maplify.source` drop granularity (now a QA/courtesy switch, not a rights switch, post-D-20) |
| D-04 | 4.2, 4.3, 4.4 | Originally: frame conferral questions, do not assert permission. Reframed by D-20: §4.2–4.4 now contain courtesy notifications, not conferral questions; D-04's "do not assert permission absent" caution no longer binds since CC-BY is asserted upstream. |
| D-05 | 4.1, 4.5 | Hosted-but-unlinked hold preserved; rationale reframed by D-20 from rights-gating to data-QA-gating (primary) + courtesy notification (secondary). Exit: QA pass + notification window. **Ended 2026-10-31 (decision 101): QA done; the courtesy condition dropped.** |
| D-06 | 4.1 | Native records may be publicly linked independently of third-party conferral |
| D-07 | 4.1 | ~~OPEN~~ Closed 2026-10-31 (decision 101): no native-only variant; native records are filtered at build time by agreement to the terms of use |
| D-08 | 1.3 | Native consent basis: platform policy + submission-form notice going forward (replaced 2026-10-30: agreement to the terms of use in the app, decision 086) |
| D-09 | 2.1 | Native `rightsHolder` = `recordedBy` = contributor display name (`rightsHolder` superseded by decision 006: `SalishSea.io`) |
| D-10 | 2.2, 3.2 | Third-party `recordedBy` = `usernm`; `datasetName` = sub-source; aggregator chain in `dynamicProperties` |
| D-11 | 2.2, 3.2 | Third-party `rightsHolder` = sub-source org when known; else "Whale Alert / Maplify" (superseded by decision 006: `SalishSea.io`) |
| D-12 | 3.4 | `occurrenceStatus = present` constant on all in-scope records |
| D-13 | 3.5 | `individualCount` emitted only when a real count exists; sparse column |
| D-14 | 5.2 | Min-count flagging applies to HappyWhale `min_count` only; no-op for v1.2 (HappyWhale excluded); CONTEXT.md D-14 wording corrected |
| D-15 | 6.1 | Dataset metadata reified in `dwc.datasets`; Phase 6 serializer reads from it (no string constants in code) |
| D-16 | 6.2 | One row in `dwc.datasets` for v1.2; schema sized for future parent + constituents (no migration needed to add) |
| D-17 | 6.3 | `datasetID` URI scheme: `https://salishsea.io/datasets/{slug}` |
| D-18 | 6.4 | Publisher = SalishSea.io (organizational); Contact = Peter Abrahamsen (individual); contact email lives in `dwc.datasets`, not this document |
| D-19 | 1.2, 1.4 | `license_code = 'none'` and `IS NULL` are semantically distinct (`none` = "no license" terminal; NULL = "unknown" non-terminal); both excluded in v1.2; Phase 5 emits separate CASE branches |
| D-20 | 1.1, 2.2, 3.2, 4.1–4.5 | Per-record `license` is per-source: native = CC-BY-NC 4.0 (CC-BY 4.0 since 2026-10-30, decision 086); Maplify = CC-BY 4.0 (asserted upstream at Acartia cooperative). Resolves the rights gate for the Maplify branch; reframes §4 conferral as courtesy + reframes D-05 hold as data-QA gate. |
| D-21 | 7.1 | Bigg's reference sheet: factual content (designations, genealogy, nickname etymology) is uncopyrightable and used freely; creative story prose stated as fact, not reproduced; compilation credited, not republished; ingest-side reference — any future export gets its own rights pass. |
| D-22 | 7.2 | NOAA NWFSC `srkw-status` census file: a U.S. government work (17 U.S.C. §105) of facts, used without asking permission; the repo's GPL-3 covers its code, not the data; CWR credited as observer and NOAA as publisher; nicknames not covered; same export caveat as D-21. |
| D-23 | 5.5 | iNaturalist identifications (identifier with display name, taxon, when, current, own, disagreement, vision, hidden, text) and comments are mirrored to derive our own confidence (075) and read the animals people name, never republished; text hidden by iNaturalist's moderators is not kept; basis is iNaturalist's default CC BY-NC for content without a license choice; showing any of it to visitors needs its own rights pass. |
| D-24 | 7.3 | Salmon runs per named river, distilled from WDFW and NWIFC's SWIFD (stated terms: "open for public consumption") and DFO's NuSEDS (Open Government Licence – Canada): facts used without asking permission (*Feist*), the compilations not reproduced, both credited in the map's attribution; courtesy notes to WDFW and NWIFC don't gate the work |
| D-25 | 7.4 | A sighting's water region, from the basemap's government data (USGS and NOAA public domain; Canada's names and outlines under the Open Government Licence – Canada; British Columbia's shore under the Open Government Licence – British Columbia), is each archive record's `locality`; credited in the archive's metadata and on the map; the landmark stays out (ODbL) |
| D-26 | 7.5 | The animals pages' photos: hand-picked iNaturalist photos under CC0, CC BY, CC BY-SA or CC BY-NC (non-commercial site), credited and licensed in their captions, and taken down with iNaturalist's |
| D-27 | 7.6 | The map's Habitat layer, the basemap's kelp and eelgrass beds: British Columbia's and Canada's under their open government licences; Washington DNR's and KelpForestsWA's, which state no licence, credited by name without asking (Peter, 2026-12-16); shown only when switched on, credited in the map's attribution while it is |
| D-28 | 7.7 | The Salish Sea region's outline, from the basemap: the USGS's watersheds (public domain) and British Columbia's (Open Government Licence – British Columbia), credited in the map's attribution and on the About page; nothing taken from Western Washington University's non-commercial map |

---

*Policy authored: 2026-06-10*
*§6 (Dataset Identity & EML Content) added: 2026-06-17*
*D-19 (NULL ≠ none semantics) and D-20 (per-source license, Acartia CC-BY for Maplify) added: 2026-06-17*
*§7 (Reference & Catalog Source Rights) and D-21 (Bigg's reference sheet) added: 2026-07-07*
*§7.2 and D-22 (NOAA NWFSC Southern Resident census file) added: 2026-09-29; adopted: 2026-10-06*
*§5.5 and D-23 (iNaturalist identifications and comments mirrored, not published) added: 2026-10-10*
*§7.3 and D-24 (salmon runs per river from SWIFD and NuSEDS) added: 2026-10-19*
*§7.5 and D-26 (the animals pages' hand-picked iNaturalist photos) added: 2026-12-12*
*Phase: 04-rights-data-model-policy-gate*
*Document home: `docs/rights-policy.md` (authored as `.planning/phases/04-rights-data-model-policy-gate/04-POLICY.md` in the v1.2 policy-gate phase; moved here in the 2026-07 GSD migration)*
