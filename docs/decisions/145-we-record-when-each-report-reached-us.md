# 145 — We record when each report reached us, in a log of our own beside the mirrors

**Status:** proposed · **Work:** bd `salish-zrzs`, GitHub [#1064](https://github.com/salish-sea/salishsea-io/issues/1064) (reduce the delay from report to map) · **Relates:** [008](008-provenance-layer-separation.md) (a mirror holds what the source said), [061](061-ingest-and-derivation-move-into-the-build.md) (the ingests), [086](086-what-we-know-now-is-a-file-to-poll.md) (what Maplify's one time is), [091](091-a-save-never-waits-for-an-ingest.md) (the two locks)

## Context

#1064 proposes a target for the *publication delay*: the time from a sighting to its report appearing on salishsea.io. We can't measure it from our own records. The Maplify mirror holds the sighting time the entry form held and nothing about when the report arrived; the record of ingest runs says how many rows a run changed, not which, and keeps a week.

[Acartia's public feed](https://acartia.io/api/v1/sightings/current) carries most of the same reports, under the same number, and stamps each with the time it was added there (`ssemmi_date_added`). It holds seven days, so a stamp we don't save is lost. On 2026-12-22 it held 193 rows, and 184 of the 200 Maplify reports the site showed for that week were among them. The rest came mostly straight from a phone app and were not in the feed. A report edited soon after it was entered is listed again with a later stamp: one was there four times within 32 seconds.

## Decision

**A small SQLite log, `/data/mirrors/arrivals.sqlite`, holds one row for each report, keyed by its occurrence id**, with

- `first_ingested_at`: when an ingest first brought it;
- `first_published_at`: when the site first showed it, which is when `manifest.json` was rewritten by the first build that included it, since an open page fetches the day again when the manifest moves;
- `observed_at`: the sighting's time as it stood when the report first arrived, since a source may edit it later;
- `collection`: the collection it was published under.

A second table, `acartia`, keeps each feed row's number, sighting time and earliest arrival time, and nothing else: no witness, comment or position.

**`scripts/read-path/record-arrivals.ts` writes it, run by `fly/build.sh` and not by Stelis.** What it records depends on the clock and can't be derived again, so it is a log like the record of ingest runs, not an artifact. It runs twice in a scheduled build. Between the ingests and the derivation, it adds the ids that are in a mirror and not yet in the log. After a build that rewrote the manifest, it stamps the ids that are in `build.occurrences` and have no publication time; a save's build does this too, so that our own contributors' sightings are measured. The Acartia feed is fetched once an hour in the scheduled build's second step. A failure is logged and never fails the build.

**What was here before recording began is marked as unknown.** The first run enters every report already in the mirrors or on the site with null times. Only a report whose sighting time is after recording began is counted, so a backfill of older months doesn't look like a burst of late reports.

**`scripts/publication-delay.ts` reads a copy of the log and prints the delays**: median, 90th percentile and the share within 15 minutes, by source and collection, for the whole delay and for each leg (sighting to Acartia, Acartia to our ingest, ingest to publication).

## What it can't say

- How far the stated sighting time is from the real one. Orca Network's staff type it, often to the nearest five minutes.
- Anything about a sighting nobody entered.
- Whether a report was *novel*, which #1064 leaves to be defined. The log keeps the order in which reports arrived, which any definition that asks what was known before the report will need.

## Rejected

- **A first-seen column in each mirror.** A mirror holds what its source said and can be rebuilt from it (008); this time is ours, and rebuilding the mirror would erase it.
- **Reading it from Stelis's build history.** The history keeps a digest of each occurrence per build, for 30 days, but answering for one report took more than 45 seconds on the machine, and it says nothing of Acartia.
- **Keeping iNaturalist's upload times and Orcasound's.** Both sources serve them by id at any time, so a study that needs them can ask.
- **Publishing the log.** Nobody has asked for it. It would be a file served under `/status/`, as the ingest runs are, if someone does.
