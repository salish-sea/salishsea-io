# 145 — We record when the site first showed each report, in a log of our own

**Status:** accepted · **Decided:** 2026-12-22, by Peter · **Work:** bd `salish-zrzs`, GitHub [#1064](https://github.com/salish-sea/salishsea-io/issues/1064) (reduce the delay from report to map) · **Relates:** [008](008-source-schemas-are-upstream-mirrors.md) (a mirror holds what its source said), [061](061-ingest-and-derivation-move-into-the-build.md) (the ingests), [086](086-what-we-know-now-is-a-file-to-poll.md) (what Maplify's one time is), [091](091-a-save-never-waits-for-an-ingest.md) (the two locks)

## Context

#1064 proposes a target for the *publication delay*: the time from a sighting to its report appearing on salishsea.io. We couldn't measure it from our own records. The Maplify mirror holds the sighting time the entry form held and nothing about when the report arrived. The record of ingest runs says how many rows a run changed, not which, and keeps a week.

[Acartia's public feed](https://acartia.io/api/v1/sightings/current) carries most of the same reports, under the number Maplify gives them, and stamps each with the time it was added there (`ssemmi_date_added`). It holds seven days, so a time we don't save is lost. On 2026-12-22 it held 184 of the 200 Maplify reports the site showed for that week, and the rest came mostly straight from a phone app. A report edited after it was entered is listed again with a later time.

## Decision

**A small SQLite log, `/data/mirrors/arrivals.sqlite`, holds a row for each occurrence the site has shown:** its id, when the site first showed it, and its sighting time and collection as they stood then. A second table holds the earliest time Acartia listed a report, and nothing else from the feed: no witness, comment or position.

**"First shown" is when `manifest.json` was rewritten by the build that brought the report,** because an open page fetches its day again when the manifest moves. The recorder compares the manifest's modification time with the last one it recorded, so scheduled builds, a save's builds and builds that yield are all handled alike. It records nothing unless the snapshot is the one the manifest names, since a build that failed can leave occurrences the site doesn't show yet.

**`fly/build.sh` runs the recorder after each build, outside Stelis** ([`record-arrivals.ts`](../../scripts/read-path/record-arrivals.ts)). What it records depends on the clock and can't be derived again, so it is a log, as the record of ingest runs is, and not an artifact. [`record-acartia.ts`](../../scripts/read-path/record-acartia.ts) reads the feed at most once an hour, after the build lock is released. Neither can fail a build.

**What the first run finds already on the site is recorded with no time, and so are more than 100 older sightings from one source in one later build.** Older means made before the last build that published. That many at once is something we did and not reports coming in: a backfill, or a change of ids such as [112](112-a-maplify-occurrence-is-named-by-its-source-and-its-id.md)'s. A sighting made since the last build that published is always timed, so the long delays an outage causes are counted, apart from sightings made before the outage when there are more than 100 of them.

**[`scripts/publication-delay.ts`](../../scripts/publication-delay.ts) prints the delays from a copy of the log,** by source and collection, and never adds sources together: an iNaturalist observation is uploaded after the outing, and an Orcasound bout is published after a moderator reviews it.

## What it can't say

- How far the stated sighting time is from the real one. Orca Network's staff type it, often to the nearest five minutes.
- Anything about a sighting nobody entered.
- How the time between Acartia and the site divides between Maplify and us. On 2026-12-22 one report was at Acartia at 20:03, and Maplify's API first returned it between 20:11 and 20:13. If that is usual, most of this part of the delay is Maplify's, and asking Maplify more often would save little. Settling it takes a short trial that asks Maplify every minute (bd `salish-6chk`).
- Whether a report was *novel*, which #1064 leaves to be defined. The log keeps the order in which reports were shown, which any definition that asks what was known before the report will need.

## Consequences

If the recorder fails after a build, the reports that build brought are timed by the next one, about five minutes late. The build's log says so and the row doesn't.

The log lives only on the build machine's volume, whose snapshots are kept five days. Losing it loses the history of delays and nothing a visitor sees, so it isn't replicated.

## Rejected

- **A first-seen column in each mirror.** A mirror holds what its source said and can be rebuilt from it (008). This time is ours, and rebuilding the mirror would erase it.
- **Recording when each report was ingested as well.** An ingest is followed by its build about a minute later, and the record of ingest runs shows when it isn't. A mirror's rows aren't occurrences: an Orcasound bout becomes one for each species, and about half of Maplify's rows are out of the map's scope.
- **Reading it from Stelis's build history.** The history keeps a digest of each occurrence for each build, for 30 days, but answering for one report took more than 45 seconds on the machine, and it says nothing of Acartia.
- **Keeping iNaturalist's upload times.** They matter little to a target about reports of what is happening now, and can be added if that changes.
