# 135 — Resident and Bigg's killer whales are listed as two animals, side by side with the species, not as populations under one killer whale

**Status:** accepted; built on the whales page, and the animals page follows with `salish-9v2z` · **Decided:** 2026-12-11 · **Context:** bd `salish-9v2z` · **Amends:** [069](069-a-whales-page-and-a-site-nav.md) (killer whale is no longer one entry with its populations listed under it), [070](070-southern-residents-are-generated-from-the-register.md) (the whales page's list of populations goes)

## Context

The whales page lists killer whale once, as a species, with "Populations: Bigg's · Southern Residents" in a line beneath it (069, as amended by 070). The animals page being designed in `salish-9v2z`, which shows each marine mammal with photos for telling them apart, began the same way.

The people who report to us don't treat them as one animal. Residents and Bigg's eat different food (fish, and marine mammals), travel in groups of different sizes, behave differently, and are seen in different places and seasons, and the community that watches them knows them, talks about them and cares about them as two different kinds of whale. Reports name which one they saw. Some researchers who study them regard them as separate species; the Society for Marine Mammalogy's list (April 2026) treats them as provisional subspecies, *Orcinus orca ater* and *O. o. rectipinnus*; and NOAA manages them as separate stocks.

## Decision

**On the whales page and the animals page, resident and Bigg's killer whales are each an entry of their own, at the same level as humpback whale or harbour porpoise.** Each has its own name, scientific name, counts, last report, and map or photos, and links to its population's page.

- **The entries are the register's two ecotypes:** "Resident killer whale" (`SSA:0000003`), which takes in the Southern Residents and the Northern Residents, and "Bigg's killer whale" (`SSA:0000002`), under the register's own common names. Their scientific names are the provisional subspecies names the register maps them to.
- **This is a choice about pages, not about taxonomy.** The register keeps them as ecotypes of one species, and how many species there are is not ours to say (animals ADR-0008). The page says, in a sentence, that they are listed apart because they live differently and people tell them apart, while most lists still count them as one species.
- **A report counts toward an entry when it names the ecotype or anything beneath it,** as a report counts toward a species today (069): a report of J pod counts toward resident killer whale. **It also counts when its population's page counts it:** a report filed only as "killer whale" whose text names T37 or K pod, which the build links to a group under the ecotype (`build.ecotype_occurrences`), read as the population page reads it, so that a claim the animals were absent and a rejected claim don't count. Most reports are filed at species rank and name the animals only in their text, so without this the Bigg's entry would hold 1,315 reports instead of 11,185. A report filed only above species, such as "Cetacea", that its population page counts is that ecotype's too, rather than one of the reports the page counts apart for naming only a group. A report that names animals of both ecotypes counts toward both (21 of them).
- **Reports that name a killer whale but neither ecotype are an entry of their own,** "Killer whale, kind not stated", placed right after the later of the two. Leaving them out would hide many killer whale reports (7,871), and counting them toward either would claim what the report doesn't say. The page's introduction says what a kind is, so the entry's name needs no more.
- **The entries are ordered by their number of reports, as the species are,** so the two ecotypes sit where their counts put them. The heading still counts species, not entries.

The counts are production's on 2026-12-11, of 24,787 killer whale reports: Bigg's 11,185, resident 5,733, kind not stated 7,871.

## Rejected alternatives

- **One killer whale with its populations under it** (069 and 070 as they stood). It puts the distinction people care most about one level down, where it reads as a detail.
- **Calling them species.** That would be a taxonomic claim the register declines to make; listing them side by side gives them the same place on the page without it.

## Consequences

- [`scripts/read-path/field-guide.ts`](../../scripts/read-path/field-guide.ts) (`whales.ts` until decision 136) lists any species with ecotypes in the register as those ecotypes and its remaining reports, reaching an ecotype through `register.ancestor` and the population pages' links, so a third ecotype the register adds gets an entry without a code change. The ecotypes are the register's groups of rank `ecotype` that aren't deprecated; their names are the register's common names, and their scientific names the subspecies names it keeps for them. Each entry links to the population pages that are its ecotype or lie beneath it, in place of the species' populations line in [`src/field-guide.ts`](../../src/field-guide.ts).
- *(Amended 2026-12-29, `salish-ho99`.)* The population pages count the reports filed as the population itself too, as these entries do; until then they counted only those linked to an animal or group, and left out 268 of Bigg's and 573 of the Southern Residents'. The pages still count a few reports filed as another species, a gray whale say, whose text also names the killer whales; the entries, being killer whale entries, don't. The resident entry also holds the reports filed only as "Resident", which might be Northern Residents and so are on no population's page. *Until then:* ~~The population pages count only the reports linked to an animal or group, not those filed as the population itself, so the Bigg's entry counts 267 reports that the Bigg's page leaves out, and the resident entry 590 that the Southern Resident page leaves out (`salish-ho99`). The pages in turn count a few reports filed as another species, a gray whale say, whose text also names the killer whales; the entries, being killer whale entries, don't.~~
- The sighting-days chart planned for the whales page (`salish-2lh9`) is drawn for each entry, so residents and Bigg's get one each.
