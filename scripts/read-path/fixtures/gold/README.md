# The gold set for reading sighting text

[`sighting-text.json`](sighting-text.json) holds 202 Maplify reports with what each one says, read by hand (decision [102](../../../../docs/decisions/102-reading-sighting-text-is-measured-against-a-gold-set.md)). It is the measure for any change to how the site reads free text: the reader in [`src/sighting-text.ts`](../../../../src/sighting-text.ts), which the build and the browser share (decision [105](../../../../docs/decisions/105-the-build-and-the-browser-read-sighting-text-with-one-reader.md)), or a model's reading later. [`src/sighting-text.test.ts`](../../../../src/sighting-text.test.ts) runs the reader over every row and records which rows it gets wrong today, field by field.

The labels are the truth here, not the reader's output. A row's labels change only when someone rereads the text and disagrees. The lists in the test change whenever the reader does, as a reviewed edit.

## How the rows were drawn

From the Maplify mirror on 2026-10-31: every report received in the year to 2026-10-30 with a non-empty comment, from any source but the two the ingest excludes (`rwsas`, `wras`), 5,123 reports, 2,656 of them killer whales. Seven strata, each a seeded uniform draw (seed 20261031), without replacement across strata, make up the 202 rows of `sighting-text.json`. An eighth stratum, drawn on 2026-12-01 and described below the table, is the 151 rows of `heard.json`:

| stratum | rows | drawn from |
|---|---|---|
| random orca | 100 | the killer whale reports |
| random other species | 40 | the rest |
| hard: exclusion | 15 | killer whale reports whose text excludes an animal: `(-D)`, `(-T46D)`, `minus T137A` |
| hard: code without letter | 13 | killer whale reports with a code written without its letter: `T36/36Bs`, `65A5` |
| hard: hedge | 10 | killer whale reports with *likely*, *possibly*, *presumed* or `?` |
| hard: change of direction | 5 | reports with *previously*, *flipped*, *turned*, *now* and a direction word |
| hard: abbreviated direction | 5 | reports with `NB`, `SB`, `EB`, `WB` or `N bound` |
| filter miss | 12 | rows a hard stratum's filter matched by accident, moved here so they don't count for the pattern: five drawn for a catalogue nickname where the filter matched a common word, two drawn for a code without its letter where it matched ", 10 orcas" and a date, and five drawn for a change of direction where it matched *now* or *earlier* in a report that changes none |
| found in production | 2 | added after the draw, as *Improving the reader* in [`scripts/gold/README.md`](../../../gold/README.md) says: reports the reader was found to misread on the site, labelled the same way. They count toward no estimate. Rows 201 and 202 write "J Pod" with a capital (`salish-vb56`) |
| hard: mentions hearing or a hydrophone | 151 | reports whose comment mentions listening, drawn on 2026-12-01 as described below |

Every comment is public Maplify data as the mirror holds it, reporter names included, as the twin fixture's Maplify rows are.

### The stratum "hard: mentions hearing or a hydrophone"

Rows 203 to 353, drawn from the same mirror on 2026-12-01 with a filter made looser than any rule on purpose, so that a rule is scored on reports it was not written to find. A report matched when its comment contained, in any case, any of: *hydrophone*, *hydro*, *audible*, *heard*, *hear*, *hearing*, *listening*, *listen*, *calls*, *calling*, *vocal*, *vocals*, *vocalizing*, *vocalising*, *clicks*, *whistles*, *echolocation*, *acoustic*, *livestream*, *OrcaHello*, *sound of*, *sounds like*, *on the mic*, *speaker*. The words match inside longer words (*hear* in *heart*, *calls* in *recalls*, a surname), as the filter was meant to. Reports from `rwsas` and `wras`, and those with an empty comment, were left out, as in the first draw.

| part | rows | matched by the filter | already in the set | drawn |
|---|---|---|---|---|
| received 2025-12-01 to 2026-11-30 | 203 to 293 | 93 | 2 (rows 53 and 79) | all 91 left, in the order of their Maplify id |
| received before 2025-12-01, any year (2016 to 2025) | 294 to 353 | 498 | 0 | 60 of the 498, a seeded uniform draw (seed 20261201), in the order of their Maplify id |

The 60 were drawn by sorting the 498 by Maplify id, shuffling with a Fisher-Yates shuffle driven by the mulberry32 generator seeded with 20261201, and taking the first 60. The 591 reports matched in all. Matching on 2026-12-01, the mirror held reports up to 2026-11-30.

### Two files

[`sighting-text.json`](sighting-text.json) holds rows 1 to 202, each read for every field below. [`heard.json`](heard.json) holds rows 203 to 353, the stratum above, each read only for how the animals were known: it has the text columns and `known_by`, `hydrophones` and `own_position`, and none of the other labels. They are two files so that no row is skipped for lacking a field: [`loadGold`](../../../gold/gold.ts) reads every row of the first, [`loadHeard`](../../../gold/gold.ts) reads the second and throws on a row that lacks a field or has a value of the wrong kind, and `loadKnownBy` returns the three labels for all 353 rows. The three labels are on the 202 rows too. Row numbers are unique across both files (`src/gold-files.test.ts`). Neither file is the Google Sheet's contents: the Sheet holds rows 1 to 200 and has no column for the three labels.

**These labels are Claude's draft of 2026-12-01.** Peter reviewed six rows of `heard.json` that day: 237, 260, 288, 294, 308 and 324, and each says so in its `notes`, beginning "Peter, 2026-12-01:". He has not reviewed the other 145 rows of `heard.json`, and has decided not to review the ten rows (206, 207, 224, 242, 309, 329, 337, 346, 348, 350) whose `known_by` of `seen-and-heard` Claude reread that day, which stay Claude's draft as the rest do, nor the three labels on the 202 rows of `sighting-text.json`, and those are Claude's draft. The rows its author was least sure of say so in `notes`, beginning "Unsure".

The two random strata estimate the corpus. The hard strata say how an extraction does on the pattern named, not how often it occurs. The same 200 rows, with the labels in columns and the regexes scored by formula, are in Peter's Google Sheet [Sighting text gold set](https://docs.google.com/spreadsheets/d/1m3gk46RfjPeYmawpS6Z5ZOeGXDl-Qsthq0izNpTA14E/edit?usp=sharing), readable by anyone with the link and open to comments, where they were reviewed. The fixture is what the tests read and the sheet is where a person reads and edits; a change to one is made in the other.

## The columns

Each row is one report. The three labels `known_by`, `hydrophones` and `own_position` are in both files; every other label is only in `sighting-text.json`. `comment` is the comment as Maplify sent it, which the build's macros read. `text` is the comment with its collection tag (`[Orca Network]`), its trailing *Submitted by* line and its HTML removed, which is what was read for the labels. `maplify_id`, `maplify_name`, `number_sighted` and `collection_tag` are as sent.

The labels say what the text says, not what is true of the animals:

- `codes_present`: catalogue codes of animals and matrilines the text says were there, in text order, in the form the macro emits (letter upper case, digits as written, a matriline's `s` lower case). A code written without its letter is written with it. A hedged code is still present.
- `codes_absent`: codes the text says were not there. A short form such as `(-D)` after `T46s` means `T46D`. Only what the text names: where it excludes an animal it fails to name (*T46s minus T46s*), nothing is labelled absent.
- `codes_hedged`: codes whose presence the text hedges: *likely T36A1s*, *maybe T65A5*; every code the report names when the whole identification is hedged, *possibly Biggs T99s and T65A3*.
- `hedge_level`: how strong the hedge on `codes_hedged` is, as decision 054's certainty: `probable` for *likely*, *presumably*, *probably*; `possible` for *possibly*, *maybe*, *unconfirmed*, `?`. Null when nothing is hedged. One level per report; no report in the set hedges two codes differently.
- `pods`: Southern Resident pods named, as `J`, `K`, `L`.
- `ecotype`: `Biggs` when the text says so or names a T code; `SRKW` when it says so or names J, K or L; otherwise null.
- `nicknames`: animals named by nickname rather than code, not resolved.
- `certainty`: how sure the reporter was of the animals named: `certain` when stated flat, `probable` for *likely* or *presumably*, `possible` for *possibly*, *maybe* or `?`; null when no animal or ecotype is named. Where codes differ, the report's overall value, with the hedged ones in `codes_hedged`.
- `direction`: the travel direction given for the time of the report, as one of eight compass points; `milling` for milling, stalled or directional changes with no net direction; `unknown` when the text says so; null when the text says nothing about travel. Facing a direction is not travel. A bearing from a landmark (*north of Alki*) is not a direction. Abbreviations count. A hedged direction (*possibly westbound*) is recorded, with the hedge in `notes`.
- `direction_before`: an earlier direction or state the text narrates: *had been northbound, now stalled*.
- `direction_also`: a second compass point the text allows, where it gives two: *north/northwestbound*. Null otherwise.
- `count_min`: the smallest number of animals the text itself states; null otherwise, except where `notes` says the count came from `number_sighted`.
- `count_text`: the phrase the count came from, or one that qualifies it: *at least two orcas*, *numbers approximate*.
- `extra_unidentified`: the text says there were animals beyond those named: *and others*, *could have been more*.
- `calf`: the text mentions a calf.
- `behaviour`: the behaviour words used, as written, not normalised.
- `places`: place names and position phrases: landmarks, waterways, webcams, *mid channel*.
- `identifier_named`: the text names who made the identification: *(ID Bart Rulon)*.
- `later_edit`: the text is or contains a later edit: *EDIT: K pod*, *Edit by Alisa LB*.
- `known_by`: how the text says the animals were known, from the words of the text and not from what happened.
  - `heard`: the text says the animals were heard on a hydrophone or another listening device (a hydrophone, an automated detector such as OrcaHello, a recording), and says nothing that means someone saw them.
  - `seen-and-heard`: the text says both. Whether it does turns on what the report is about. A report about the sound, with where the animals are going given as context the reporter knows from elsewhere, is `heard`: *Js and Ls. Very loud vocals and heaps of echolocation on the hydrophone as they continue north spread widely.* A report about where the animals are and what they are doing, which mentions that they are audible, is `seen-and-heard`: *J Pod spread NE bound audible on Sunset Bay Hydrophone*. A word such as *spread* does not decide it by itself. What decides it is which comes first: the sound with a direction added or inferred (*calls, likely northbound*, *calls audible, last heard on the webcam so likely northbound*), or the animals with a direction stated flat and audibility added (*K pod northbound and audible on Sunset Bay hydrophone*). A hedged direction is context, so it keeps a report `heard`. An explicit sighting also makes a report `seen-and-heard`: *visible on the webcam*, *surface active*, *trailers here, leaders further W*, *about here*, a sighting by another person.
  - `not-heard`: the animals were seen, or the text says nothing of hearing. Hearing with one's own ears is not hearing on a device, so *heard blows from the beach*, *humpback blows audible* said by someone present, and *we could hear them* are `not-heard`, and so is *I heard there were whales*, which is hearsay.
  - `unclear`: a careful reader cannot decide from the text, such as *hearing, feeding.* or *j pod by heard by* a person, with no device, object or place. The row is in the file so a rule sees it, and is not scored, as a report with no label is not in the hand-labelled days of [`tracks/`](../tracks/README.md). Its `notes` says why.
  - Calls, clicks and vocalizations are taken to have been heard on a device even when none is named, since they are heard that way far more often than not.
  - Examples: *Faint K calls on Sunset Bay* is `heard`; *SRKWs SB and surface active N of Lime Kiln Point, calls audible on Lime Kiln hydrophone* is `seen-and-heard`; *Orcas seen from the ferry, heading north* is `not-heard`.
- `hydrophones`: the hydrophones the text names, in text order, each as the `slug` in [`data/reference/hydrophones.tsv`](../../../../data/reference/hydrophones.tsv) when it is one of Orcasound's, otherwise the name as written after `other:`. Reporters write them many ways, so *Sunset Bay hydrophones* is `sunset-bay`, *Orcasound Lab* is `orcasound-lab`, *PT hydrophone* is `port-townsend`, *Lime Kiln* and *LK hydro* are `other:Lime Kiln`, a *SIMRES hydrophone* is `other:SIMRES`. A webcam named as the place sound was heard is listed as the hydrophone there (*audible on Lime Kiln webcam*); a webcam named only as where animals were seen is not. Empty when none is named. Only a hydrophone is listed, never a place the animals were.
- `own_position`: true when the text itself gives where the animals are or which way they are going, apart from the hydrophone that heard them: *trailers here, NB, leaders further W*, *just S of Lime Kiln*, *heading toward Possession Point*, *southbound*. False when the only place given is the hydrophone, or the place is where the observer stood: *Calls on Sunset Bay hydrophone, location approximate*. "Location approximate" alone is false. Milling, spread or surface activity without a direction or place is false. A hedged direction (*likely southbound*) is true.
- `notes`: why a label is what it is, and anything odd about the text.

## How a reading is scored

**The three labels `known_by`, `hydrophones` and `own_position`** are scored by [`src/sighting-text.test.ts`](../../../../src/sighting-text.test.ts) apart from the six fields below (decision [128](../../../../docs/decisions/128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)), on every row of both files but the two labelled `unclear`: for each, the rows the reader gets wrong today, in a list for the even-numbered rows and one for the odd-numbered rows. The first version of the rule was fitted on the even rows; later changes drew on odd rows, on the plan's brief and on reviews of real reports, so the odd-row scores are not an independent measure, and the test's comment says which words and forms matter only to odd rows. The reading that acts on them, a report that only repeats what an Orcasound hydrophone heard (`known_by` `heard`, an Orcasound slug in `hydrophones`, `own_position` false: 48 rows), is scored the same way for the rows it wrongly takes and the rows it misses. The collection tag is not read for these: `readSighting` cuts it, as the `text` column has it cut. The relayed reading is stricter in kind than the three labels: a text is a relayed report only if nothing in it is unexplained (the hydrophone and its device word, the animals, times, and the closed list of words in [`data/reference/relayed-words.json`](../../../../data/reference/relayed-words.json)).

[`scripts/gold/score.ts`](../../../gold/score.ts) scores six fields per row, each right or wrong: the direction, the codes present, absent and hedged, the certainty of each present code, and the pods; [`scripts/gold/README.md`](../../../gold/README.md) says how. The `places` label is scored apart, by [`src/place-finder.test.ts`](../../../../src/place-finder.test.ts) (`salish-quqf.8`): which named places the place finder finds, which it finds only as a name it can't place, which it misses, and what it finds that no label names; position phrases such as *mid channel* are counted apart. Counts, behaviour and the other labels are not scored yet. The regular expressions the build ran until decision 105 are kept in [`scripts/gold/readers/regex.sql`](../../../gold/readers/regex.sql), so a reader can still be compared with them.
