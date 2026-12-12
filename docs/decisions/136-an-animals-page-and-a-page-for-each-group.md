# 136 — An animals page leads to a page for each group of animals, and each group's page shows how to tell its species apart beside where they've been seen

**Status:** accepted; built · **Decided:** 2026-12-11 · **Context:** bd `salish-9v2z` · **Amends:** [069](069-a-whales-page-and-a-site-nav.md) (the nav's Whales becomes Animals; the whales page gains photos, field marks and sizes) · **Builds on:** [135](135-resident-and-biggs-killer-whales-are-listed-as-two-animals.md) (resident and Bigg's killer whales are two entries)

## Context

The site has a page for whales (069) and nothing for the other animals people report, though our scope has been every marine mammal of the Salish Sea since 009, and pinnipeds are reported in the thousands. Scott asked for a place for pinnipeds, as there is for whales.

The whales page answers "which species have been reported, and where?". People who report also need to know which animal they saw: a harbour porpoise and a harbour seal are about the same length, sea lions porpoising are taken for dolphins, and river otters are called sea otters.

## Decision

**The nav's Whales becomes Animals, which links to `/animals`.** It is marked as the current page on every page below.

- **`/animals` is an overview.** A chart of every species' adult length on one scale, with a person for comparison, then a section for each group: its name, linking to its page; a line of summary; a few photos; and a link to the page that says what is there. Otters (two species) and fish are shown on `/animals` in full, with no page of their own. The fish are what Southern Residents eat, not animals we map: salmon, bottom fish and Pacific herring, each with what it is and photos, with figures from a study of the residents' diet cited, and a line linking to [Chinook and Orca](https://salmonorca.fly.dev/), which shows Chinook runs beside Southern Resident sightings. *(Amended while building, 2026-12-12: Peter asked for the fish in full, with photos, after seeing the first mockup; this said only the line.)*
- **`/whales` and the new `/pinnipeds` each show a group's species in full.** Each species has its name, scientific name, adult lengths, a paragraph of field marks (how to tell it from its neighbours, from a boat or the shore), four photos labelled by what they show (two where two say it all, as for the otters), two to a row, which fill the height of the map beside them ("Dorsal fin and saddle", "Hauled out"), and its reports, last report and small map (069, 067). A species with no photos or field marks yet keeps the entry it has today. Each page has the length chart for its own group.
- **On `/whales`, killer whales come first, under an introduction** that says what an ecotype and a population are and links each population's page; then resident and Bigg's killer whales as entries (135).
- **Photos are hand-picked from iNaturalist observations in the Salish Sea under CC0, CC BY, CC BY-SA or CC BY-NC,** each credited and linked to its observation. NC is allowed because the site is non-commercial ([rights policy §7.5](../rights-policy.md#75-the-animals-pages-photos-hand-picked-from-inaturalist-d-26)). A photo leaves the page when iNaturalist takes it down or relicenses it, as the build's iNaturalist mirror sees it (081). Which photo shows which view is a curator's choice, kept as checked-in data with the photo's observation, licence and caption.
- **Lengths come from a checked-in table** of adult lengths by sex, each row quoting its source: drone measurements of Salish Sea killer whales where they exist, otherwise NOAA Fisheries' and other agencies' species pages.

## Rejected alternatives

- **One `/animals` page with every species in full.** The whales section alone is many screens long; a reader looking for seals would scroll past twenty cetaceans.
- **Photos on `/animals`, maps on `/whales`.** It split one question, which animal is this and where is it seen, across two pages, and the link between them was easy to miss.
- **A page for otters.** Two species, one of them rare here; a section is enough until there is more to show.

## Consequences

- Reports, last report and maps for pinnipeds are new work for the read-path build, like the whales page's (069); a task that reads every occurrence needs measuring on production-sized documents (#634).
- The photo presentation (captioned photos with a visible credit) and the length chart are new patterns. Each gets a rule in [docs/style-guide.md](../style-guide.md) with its reason, in the change that builds them, and the haul-out pages' photo strip should then use the same component.
- The field marks need a reviewer who knows the animals before the pages go live: they are reviewed in the pull request that builds them, which waits for that review before it merges.
