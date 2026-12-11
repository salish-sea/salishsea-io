# 134 — Resident and Bigg's killer whales are listed as two animals, side by side with the species, not as populations under one killer whale

**Status:** accepted, not built; the entry for reports that name neither is proposed · **Decided:** 2026-12-11 · **Context:** bd `salish-9v2z` · **Amends:** [069](069-a-whales-page-and-a-site-nav.md) (killer whale is no longer one entry with its populations listed under it), [070](070-southern-residents-are-generated-from-the-register.md) (the whales page's list of populations goes)

## Context

The whales page lists killer whale once, as a species, with "Populations: Bigg's · Southern Residents" in a line beneath it (069, as amended by 070). The animals page being designed in `salish-9v2z`, which shows each marine mammal with photos for telling them apart, began the same way.

The people who report to us don't treat them as one animal. Residents and Bigg's eat different food (fish, and marine mammals), travel in groups of different sizes, behave differently, and are seen in different places and seasons, and the community that watches them knows them, talks about them and cares about them as two different kinds of whale. Reports name which one they saw. Some researchers who study them regard them as separate species; the Society for Marine Mammalogy's list (April 2026) treats them as provisional subspecies, *Orcinus orca ater* and *O. o. rectipinnus*; and NOAA manages them as separate stocks.

## Decision

**On the whales page and the animals page, resident and Bigg's killer whales are each an entry of their own, at the same level as humpback whale or harbour porpoise.** Each has its own name, scientific name, counts, last report, and map or photos, and links to its population's page.

- **The entries are the register's two ecotypes:** "Resident killer whale" (`SSA:0000003`), which takes in the Southern Residents and the Northern Residents, and "Bigg's killer whale" (`SSA:0000002`), under the register's own common names. Their scientific names are the provisional subspecies names the register maps them to.
- **This is a choice about pages, not about taxonomy.** The register keeps them as ecotypes of one species, and how many species there are is not ours to say (animals ADR-0008). The page says, in a sentence, that they are listed apart because they live differently and people tell them apart, while most lists still count them as one species.
- **A report counts toward an entry when it names the ecotype or anything beneath it,** as a report counts toward a species today (069): a report of J pod counts toward resident killer whale.
- **Proposed: reports that name a killer whale but neither ecotype are an entry of their own,** listed after the two ("Killer whale, resident or Bigg's not stated"). Leaving them out would hide many killer whale reports, and counting them toward either would claim what the report doesn't say.

## Rejected alternatives

- **One killer whale with its populations under it** (069 and 070 as they stood). It puts the distinction people care most about one level down, where it reads as a detail.
- **Calling them species.** That would be a taxonomic claim the register declines to make; listing them side by side gives them the same place on the page without it.

## Consequences

- [`scripts/read-path/whales.ts`](../../scripts/read-path/whales.ts) groups killer whale reports by ecotype, through `register.ancestor`, as it already reaches a species from a population; the populations line in [`src/whales.ts`](../../src/whales.ts) goes, and each entry links to its population's page.
- The sighting-days chart planned for the whales page (`salish-2lh9`) is drawn for each entry, so residents and Bigg's get one each.
