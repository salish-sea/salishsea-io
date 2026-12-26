# 153 — A contributor's page says which animals they reported and shows their photos, never which days, and stays private until they publish it; an organisation has a page of another kind

**Status:** accepted, with questions open (below) · **Decided:** 2026-12-26, by Peter · **Work:** bd `salish-i1a.4` · **Builds on:** [014](014-trust-and-curation-model.md) (a curator judges how far to trust a person), [057](057-profile-pages-are-prerendered.md) (profile pages are prerendered), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (who a curator is)

## Context

bd `salish-i1a.4` (Peter with Scott, 2026-10-22) asks for a page where a contributor sees what they contributed and how it was used, for people and for organisations such as Orca Network, as "two kinds of contributor, one page shape". Its sketch listed counts, a span of dates, a small map, the animals named, how many sightings were confirmed, and where the data went.

Designing it on 2026-12-25 and 26, Peter said that the line between quantifying a person's contributions and surveilling them is subtle. Each sighting is already on the map with its contributor's name, its day and its place. What a page adds is the gathering: every sighting by one person in one place is a record of where that person was and when. Many regular observers watch from home.

Two mockups of a page for Orca Network were then built as a contributor's page with an organisation's name on it: a table of animals, a map and a count for each year. Peter rejected that shape.

## Decision

**There are two kinds of page.** A **contributor page** is about a person. An **organisation page** is about an organisation that backs a collection: Orca Network, Cascadia Research Collective. "Contributor" keeps its meaning in [CONTEXT.md](../../CONTEXT.md), the person who observed, and is not widened to cover organisations. A collection with no organisation behind it (a Facebook group, an app) gets no page for now.

### A contributor page

**It shows nothing at the resolution of a day.** No dates of sightings, no calendar of active days, no list of recent sightings. The finest grain of time is the year.

**It says which animals the person reported, broadly:** which species, and for which species or populations their reports identify individual animals. It does not list the animals named. Peter: no one cares exactly which animals someone has named; a reader wants to know whether this person can identify a species or population to the individual. Naming a matriline counts as identifying individuals, because a matriline can be identified only by recognising its members.

**Everything on it says something about the contributor, not merely about the animals.** A count for each year says how much a person reported and when they began. The months of the year summed over all years say when gray whales come, which is about the whales.

**It shows the photos the person contributed.**

**"What became of it" is left out for now:** how many sightings someone else confirmed, how many were joined into a group's track, that they are in the data download, and who the data is served to.

**It is private until its contributor makes it public,** except that curators can always see it. Peter gave no reason for the exception in the conversation; it agrees with decision 014, under which judging how far to trust a person is the curator's work.

### An organisation page

**It is not a variation on a contributor's page.** It presents the organisation, and the people who report through it. It is public.

**It says whose records these are:** who saw the animals, who recorded the reports, and how the reports reached us. Peter, on the first mockup: it was not clear whether the figures were of records produced by Orca Network, by its members or by the public. For Orca Network, people report in its Facebook group or by text, phone or email, most of them members of the public and some its own staff, and its staff check each report and place it on the Cascadia Web Map, which we read.

**It shows only photos that came from the organisation itself,** not photos that its reporters took. Nothing we hold today says a photo is an organisation's own (Orca Network's reach us through Maplify, taken by the people who reported), so for now no organisation page has photos. A research group such as the Orca Behavior Institute, or a whale-watching company, might contribute its own later.

**It shows the organisation's news or blog items, where it publishes any.** Orca Network's site has no posts and its feed is empty (checked 2026-12-26), so its page has no news; it links the organisation's own pages instead.

**It credits the people who report through the organisation most often, by name:** those credited on 100 reports or more, in alphabetical order, with no counts and no positions, and then one sentence counting everyone else. A member of the organisation's staff in the list carries a small mark, with a key that says what it means; the page does not list the organisation's staff or board, which is for its own site. Peter suggested a leaderboard; a ranking built from the names as they stand would be led by Orca Network's own Whale Sighting Network coordinators, who are sometimes credited for relaying a report and not for seeing the animals. Measured on 2026-12-26 from the data download: 14,283 of Orca Network's 18,238 reports carry a name, about 3,100 names in all, of which about 2,100 appear once, 194 ten times or more and 21 a hundred times or more, staff and organisations included. Names that are organisations (Washington State Ferries, the Orca Behavior Institute) are left out, and spellings that are plainly one person are merged by hand until bd `salish-8fm` gives a better way.

**It shows the organisation's logo.**

**Orca Network's page comes first.**

## Rejected

- **One page shape called a contributor page for people and organisations alike** (the October sketch), and **an organisation's page built as a contributor's** (the first two mockups). An organisation is not an observer, and the two differ in who may see the page and in what is worth saying.
- **A page for every collection.** A Facebook group or an app has no organisation to present.
- **A strip of active days and a list of recent sightings** (proposed 2026-12-25). Both are a log of a person's days.
- **The months of the year summed over all years** (the first mockup). They date nothing, but they describe the animals' seasons, not the contributor.
- **A list of every pod, matriline and whale named, each with a count** (the first mockup). It answers a question nobody asks of a contributor.
- **A ranked leaderboard,** and **a second band of the people credited on 10 to 99 reports** (the third mockup). The ranking is led by staff and reorders on a miscount; the second band was 159 names, more than half the page, most of them people who report a few times a year.
- **A list of the organisation's staff and board.** That is for its own site.
- **Public by default, for a person.** Someone who logged a sighting did not ask for a page about themselves.

## Open

These follow from the decision and are not yet answered.

1. **Whether the people named agree to be.** The list gathers, in public, people who never signed in here, while a contributor's own page stays private until they publish it, and they are Orca Network's community. Undecided: whether a real page waits for Orca Network's agreement, and whether a person can ask to be left off. The same goes for the logo, which is Orca Network's mark.
2. **Place on a contributor page.** Proposed: counts by water region and no map of points, because the animals a person reports cluster off the shore where that person watches.
3. **Whether a photo links to its sighting,** which has a day and a place. Proposed: not from a contributor page; a photo's caption gives the animal, the year, the credit and the licence.
4. **Whether curators see anything about a person who has no account here:** a Maplify witness, an iNaturalist observer, a Facebook group member whose comment someone else sent. Proposed: no page of any kind exists for them, for curators either; what a curator needs to judge a report belongs to the review of a day ([152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md)) and is a decision of its own.
5. **Where an organisation's news comes from, when it has some.** Proposed: the checked-in list of [decision 137](137-further-reading-is-a-checked-in-list-of-cards-keyed-by-register-entity.md), with an item able to name an organisation as well as an animal, each with a summary in our words. A feed read by the build would keep itself current, but of the organisations in `data/reference/organizations.tsv`, only Orcasound's and MBARI's feeds had items from 2026.
6. **Addresses.** Proposed: `/organizations/<slug>` and `/contributors/<id>/<slug>`.
7. **How a private page is served.** Its figures come from the build, which writes only public files. Proposed: the build writes each contributor's figures where Caddy does not serve them, the write API gives them to the contributor and to curators, and a page made public is prerendered like the other profile pages.
