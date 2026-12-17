# 138 — The sidebar opens with the day in brief: killer whale groups by where they were last seen, and what is new by how long since it was last reported

**Status:** accepted, amended 2026-12-17 · **Decided:** 2026-12-16, by Peter · **Work:** bd `salish-9hjz.3` (epic `salish-9hjz`) · **Builds on:** [093](093-the-sidebar-shows-one-subject-at-a-time.md) (the sidebar shows one subject at a time), [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) (a segment is one group's reports)

## Context

Brian Lodis's design for a calmer sidebar ([his post on Zulip](https://orcasound.zulipchat.com/#narrow/channel/494032-salishsea-io/topic/Design.20advice/near/650545827), 2026-12-15) put a row of buttons above the day's list that filter the map and the list by animal: Orcas, Other whales, Dolphins & porpoises, and Seals & otters, each with a count. He also asked whether orcas should always come first. Peter's answer (2026-12-16) was that the list stays a timeline, and that something at its top should make people aware early of an animal worth noticing, such as a minke whale or an elephant seal.

Three mockups of the filter, drawn into the live sidebar on 2026-07-18 and 2026-04-25, showed why a filter doesn't do that job:

- **Brian's four groups** hide the animal worth noticing. On July 18 the one minke whale is inside "Other whales 26", beside 22 humpbacks; on April 25 the two elephant seals are inside "Seals & otters 62".
- **A button for each animal** names it, but is long. Over 379 days (2025-12-01 to 2026-12-15) a day has a median of 8 animal names and up to 15; April 25 needed 13 buttons on six lines, among them "Pinniped" and "Eared seal" for reports identified no further.
- **The groups, plus a button for each uncommon species** came closest, and led to this decision.

## Decision

**The top of the day's sidebar is the day in brief, not a filter.** It says what happened that day in a few lines, and the list below it stays in time order.

1. **Killer whales are named as groups,** a line for each, by population where the reports say it and by the place the group was last reported: "Bigg's killer whales in Carr Inlet", "Killer whales in Admiralty Inlet". A group is a segment as the build writes it (decision 134), and its name is the one the map gives its track (`labelForSegment` in [`src/symbology.ts`](../../src/symbology.ts)). The population is the register's word, so Bigg's rather than Transient. **Groups of the same name last reported in the same waters are one line, listing both** (Peter, 2026-12-16): on 2026-08-12 the build kept a report of five killer whales in north Carr Inlet at 18:00 apart from a group reported off Fox Island at 17:27 and 18:36, 13 km away, because no group swims that fast; whether the animals had spread out or a report was placed wrong, a reader sees the same animals in the same waters, and two lines would say there were two events.

2. **What is new is measured by how long it has been since that species, ecotype or pod was last reported.** A fin whale on 2026-10-01 is "the first in 54 days"; the T77s on 2026-06-24 were back after 199 days. The gap is its own explanation, so a line can say why it is there. **An animal is new when its species, ecotype or pod has not been reported for 14 days or more** (Peter, 2026-12-16, after trying 3 to 60 days in a prototype and comparing 14 with 30 in the table below). Other animals are named in the brief when they are new; the rest are counted in one sentence. A killer whale group's line says why it is news when what its reports name has been away that long.

3. **A line of the brief is a way in.** Pressing it takes the map to that occurrence or travel segment, and the sidebar to a view of just that data, with a way back to the day. *(Amended 2026-12-17: the view is the day narrowed to the line, kept in its own URL parameter, not a subject in decision 093's sense: a subject has a page of its own and a history across days, and a line is only part of one day.)*

The build works out the gaps, because it has every year of reports and a browser has only the days it has fetched, and the browser shows what the build published. *(Amended 2026-12-17: the gaps are in a file of their own for each month, `brief/<YYYY-MM>.json`, written by [`scripts/read-path/brief.ts`](../../scripts/read-path/brief.ts), not in the day file. A day file is rewritten only for the days whose reports changed, and a report arriving late for one day changes the gaps of later days; a day file is also a list of reports, with no place for a value per region. The month's file also says, for each report, which species, populations, pods and matrilines it names, because only the build knows through the register that a report of T77C is a report of the T77s. Gaps are counted in each of the site's regions, only from reports that aren't disputed, and only from claims that stand and aren't hedged ("J27?" is not news about the J27s) and are of the report's own species (a humpback seen "behind J pod" is a report of a humpback).)*

## Measurements

Gaps over the same 379 days, within the Salish Sea region, after 60 days to build up a history (319 days judged). Killer whales are counted by ecotype (Bigg's, Southern Resident), pod (J, K, L) and Bigg's matriline (T77s), other animals by species:

| A gap of at least | Days with something new | Days with more than two | Matrilines · species · pods · ecotypes |
|---|---|---|---|
| 7 days | 169 | 33 | 186 · 88 · 28 · 10 |
| 14 days | 125 | 9 | 113 · 47 · 14 · 5 |
| 30 days | 68 | 4 | 62 · 14 · 7 · 2 |

Bigg's matrilines are most of what the measure finds, because Orca Network's reports name them and they come and go.

*Measured again on 2026-12-17, on the build's own file over production's snapshot, same days and region:* at 14 days, 150 days have something new and 50 have more than two; the counts are 275 matrilines, 53 species, 14 pods and 10 populations. The build finds more matrilines than the prototype, which read only the codes in a report's text, because it rolls an animal up to every matriline it belongs to: a report of T65A5 is news about both the T65As and the T65s. It finds more populations because a report of Southern Residents is a report of the Southern Resident community and of the Residents. Neither adds lines, since a killer whale group is one line whatever its reasons; the brief's length comes from other animals, and 44 of the 319 days have one or more species new by this measure (36 one, 7 two, 1 three). A minke whale reported four days after the last one (July 18) is not new by this measure, and the Southern Residents on August 12, six days after their last report, are not new at a 7-day threshold.

## Rejected

- **A filter by animal,** in any of the three forms above, for the reasons in the context.
- **Rarity over the year** (the share of the past year's days with a report of that species), which the third mockup used. It promotes a minke whale on every day of a run of minke reports, and it judges a gray whale in April and in August alike. A gap judges both by what came just before.
- **Rarity for the time of year,** from several years of reports. Fairer than rarity over the year, but a line could not say in a few words why it is there, as "the first in 54 days" does.
- **Orcas first and the list grouped by animal** (Brian's change 4, `salish-9hjz.4`): the list stays a timeline, and the brief does the work of putting killer whales first.

## Open

Peter settled these on 2026-12-17, as the plan proposed: no limit on the number of lines for now; a Bigg's matriline counts as a pod does, to be looked at again with the measurements above; a report never reported before in the region is "the first on record"; a killer whale with no population named counts for the species, so it can be news; and a line names no place for a report with none. What follows is the record of the last:

- **How many lines.** On 2026-08-12 the Salish Sea held 9 killer whale groups; merging the two in Carr Inlet leaves 8 lines.
- **Whether a Bigg's matriline counts** as a pod does, given how much of what the measure finds it is.
- **The place for a report with none.** A report's `place` is the water region its point falls in, never read from its text, so it is empty when the point is in no water region: 3.8% of the year's reports in the region, mostly river otters and harbour seals in rivers and lakes, and points on land, such as a Whale Alert report of Southern Residents "passed by lime kiln" placed inland on San Juan Island.
