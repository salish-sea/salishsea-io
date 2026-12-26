# 153 — A contributor's page says which animals they reported and shows their photos, never which days, and stays private until they publish it; a collection has a page of its own

**Status:** accepted, with questions open (below) · **Decided:** 2026-12-26, by Peter · **Work:** bd `salish-i1a.4` · **Builds on:** [014](014-trust-and-curation-model.md) (a curator judges how far to trust a person), [057](057-profile-pages-are-prerendered.md) (profile pages are prerendered), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (who a curator is)

## Context

bd `salish-i1a.4` (Peter with Scott, 2026-10-22) asks for a page where a contributor sees what they contributed and how it was used, for people and for organisations such as Orca Network, as "two kinds of contributor, one page shape". Its sketch listed counts, a span of dates, a small map, the animals named, how many sightings were confirmed, and where the data went.

Designing it on 2026-12-25 and 26, Peter said that the line between quantifying a person's contributions and surveilling them is subtle. Each sighting is already on the map with its contributor's name, its day and its place. What a page adds is the gathering: every sighting by one person in one place is a record of where that person was and when. Many regular observers watch from home.

## Decision

**There are two kinds of page.** A **contributor page** is about a person. A **collection page** is about a collection, the channel reports came through: Orca Network, Cascadia Research Collective, an app. "Contributor" keeps its meaning in [CONTEXT.md](../../CONTEXT.md), the person who observed, and is not widened to cover organisations.

**Neither page shows anything at the resolution of a day.** No dates of sightings, no calendar of active days, no list of recent sightings.

**A page says which animals were reported, broadly:** which species, and for which species or populations the reports identify individual animals. It does not list the animals named. Peter: no one cares exactly which animals someone has named; a reader wants to know whether this person, or this collection's reporters, can identify a species or population to the individual. Naming a matriline counts as identifying individuals, because a matriline can be identified only by recognising its members.

**Everything on a page says something about the contributor or the collection, not merely about the animals.** That is why the finest grain of time is the year: a count for each year says how much was reported and when the reporting began, while the months of the year summed over all years say when gray whales come, which is about the whales.

**A page shows the photos contributed.** A collection page shows only photos that came from the organisation behind the collection, not photos that its reporters took. Nothing we hold today says a photo is an organisation's own (Orca Network's reach us through Maplify, taken by the people who reported), so for now no collection page has photos. A research group such as the Orca Behavior Institute, or a whale-watching company, might contribute its own later.

**A collection page for an organisation shows news or blog items from that organisation,** above the figures about its reports. A collection with no organisation behind it (a Facebook group, an app) shows none.

**"What became of it" is left out for now:** how many sightings someone else confirmed, how many were joined into a group's track, that they are in the data download, and who the data is served to.

**A contributor page is private until its contributor makes it public,** except that curators can always see it. Peter gave no reason for the exception in the conversation; it agrees with decision 014, under which judging how far to trust a person is the curator's work.

**A collection page opens by saying whose records these are:** who saw the animals, who recorded the reports, and how the reports reached us. Peter, on the first mockup of Orca Network's page: it was not clear whether the figures were of records produced by Orca Network, by its members or by the public. For Orca Network the answer is that members of the public report in its Facebook group or by text, phone or email, and its staff check each report and place it on the Cascadia Web Map, which we read.

**A collection's page is not a variation on a contributor's page.** Peter, after two mockups of Orca Network's page built as one (a table of animals, a map, a count for each year): the page should present Orca Network as an organisation, and its contributors. What the paragraphs above say a page shows about animals therefore holds for a contributor page; what an organisation's page shows in their place is open (below).

**The collection page comes first,** starting with Orca Network's. It is public.

## Rejected

- **One page shape called a contributor page for people and organisations alike** (the October sketch). A collection is not an observer, and the two differ in who may see the page and in what is safe to show.
- **A strip of active days and a list of recent sightings** (proposed 2026-12-25). Both are a log of a person's days.
- **The months of the year summed over all years** (proposed with the first mockup). They date nothing, but they describe the animals' seasons, not the collection.
- **A list of every pod, matriline and whale named, each with a count** (the first mockup). It answers a question nobody asks of a contributor.
- **Public by default.** A person who logged a sighting did not ask for a page about themselves.

## Open

These follow from the decision and are not yet answered.

0. **What an organisation's page shows about its contributors.** Peter suggested a leaderboard of contributions. Measured on 2026-12-26 from the data download: 14,283 of Orca Network's 18,238 reports carry a name, 3,129 names in all, of which 2,080 appear once, 194 ten times or more and 21 a hundred times or more. Two of the four most frequent names are Orca Network's own Whale Sighting Network coordinators, who are sometimes credited for relaying a report and not for seeing the animals, and one of the ten most frequent is Washington State Ferries. Names spelled two ways are not merged (bd `salish-8fm`). A ranking would also name, in public, people who never signed in here, while a contributor's own page stays private until they publish it.
1. **Place on a contributor page.** Proposed: counts by water region and no map of points, because the animals a person reports cluster off the shore where that person watches. A collection page may keep a map, since it gathers many people's reports.
2. **Whether a photo links to its sighting,** which has a day and a place. Proposed: not from a contributor page; a photo's caption gives the animal, the year, the credit and the licence.
3. **Whether curators see anything about a person who has no account here:** a Maplify witness, an iNaturalist observer, a Facebook group member whose comment someone else sent. Proposed: no page of any kind exists for them, for curators either; what a curator needs to judge a report belongs to the review of a day ([152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md)) and is a decision of its own.
4. **Where an organisation's news comes from.** Proposed: the checked-in list of [decision 137](137-further-reading-is-a-checked-in-list-of-cards-keyed-by-register-entity.md), with an item able to name an organisation as well as an animal, so a story from Orca Network about J pod shows on both pages, each with a summary in our words. A feed read by the build would keep itself current, but on 2026-12-26 Orca Network's feed held no items and Cascadia's newest was from 2022; of the organisations in `data/reference/organizations.tsv`, only Orcasound's and MBARI's had items from this year.
5. **Addresses.** Proposed: `/collections/<slug>`, the slug from `data/reference/collections.tsv`, and `/contributors/<id>/<slug>`.
6. **How a private page is served.** Its figures come from the build, which writes only public files. Proposed: the build writes each contributor's figures where Caddy does not serve them, the write API gives them to the contributor and to curators, and a page made public is prerendered like the other profile pages.
