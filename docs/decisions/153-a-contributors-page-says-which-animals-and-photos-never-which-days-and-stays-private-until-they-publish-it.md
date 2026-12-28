# 153 — A contributor's page says which animals they reported and shows their photos, never which days, and stays private until they publish it; an organisation has a page of another kind

**Status:** accepted, with one question open (below) · **Decided:** 2026-12-26, by Peter · **Work:** bd `salish-i1a.4` · **Builds on:** [014](014-trust-and-curation-model.md) (a curator judges how far to trust a person), [057](057-profile-pages-are-prerendered.md) (profile pages are prerendered), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (who a curator is)

## Context

bd `salish-i1a.4` (Peter with Scott, 2026-10-22) asks for a page where a contributor sees what they contributed and how it was used, for people and for organisations such as Orca Network, as "two kinds of contributor, one page shape". Its sketch listed counts, a span of dates, a small map, the animals named, how many sightings were confirmed, and where the data went.

Designing it on 2026-12-25 and 26, Peter said that the line between quantifying a person's contributions and surveilling them is subtle. Each sighting is already on the map with its contributor's name, its day and its place. What a page adds is the gathering: every sighting by one person in one place is a record of where that person was and when. Many regular observers watch from home.

Two mockups of a page for Orca Network were then built as a contributor's page with an organisation's name on it: a table of animals, a map and a count for each year. Peter rejected that shape.

## Decision

**There are two kinds of page.** A **contributor page** is about a person. An **organisation page** is about an organisation that backs a collection: Orca Network, Cascadia Research Collective. "Contributor" keeps its meaning in [CONTEXT.md](../../CONTEXT.md), the person who observed, and is not widened to cover organisations. A collection with no organisation behind it (a Facebook group, an app) gets no page for now.

**A person can ask not to be credited anywhere on the site,** on these pages, on a sighting, or in the data download, whose `recordedBy` column carries the same names. Copies of the download that someone already holds can't be changed. Nothing does this yet (bd `salish-lg8f`).

**The addresses are `/contributors/<id>/<slug>` and `/organizations/<slug>`.** An organisation has no slug of its own yet in `data/reference/organizations.tsv`; its collection's, `orca-network`, is the form meant.

### A contributor page

*The first stage is built (2026-12-27):* the figures ([`contributor-figures.ts`](../../scripts/read-path/contributor-figures.ts)), the API ([`api/contributor-page.ts`](../../api/contributor-page.ts)) and the page ([`src/contributor-page.ts`](../../src/contributor-page.ts), [style guide](../style-guide.md#a-contributors-page-decision-153)). Nothing links to it yet (bd `salish-i1a.4.3`).

**It shows nothing at the resolution of a day.** No dates of sightings, no calendar of active days, no list of recent sightings. The finest grain of time is the year.

**It says which animals the person reported, broadly:** which species, and for which species or populations their reports identify individual animals. It does not list the animals named. Peter: no one cares exactly which animals someone has named; a reader wants to know whether this person can identify a species or population to the individual. Naming a matriline counts as identifying individuals, because a matriline can be identified only by recognising its members.

**It says where the person's reports were as a count for each water region,** with no map of points, because the animals a person reports cluster off the shore where that person watches.

**Every region is named, however few people report from it** (amended 2026-12-27; the rule considered instead is under "Rejected").

**Everything on it says something about the contributor, not merely about the animals.** A count for each year says how much a person reported and when they began. The months of the year summed over all years say when gray whales come, which is about the whales.

**It shows the photos the person contributed,** and a photo may link to its sighting. That link leads to a day and a place, which Peter is not worried about: it is one sighting, already public, that a visitor chose to open.

**It counts the sightings the person is credited with.** Today a report that someone entered for another observer is credited to the person who entered it: of the 653 sightings credited to the most active contributor, about 560 are other people's reports (bd `salish-ilbp`). That is to be put right where reports are entered, by crediting the observer in the curator interface ([150](150-a-report-the-staff-enter-is-approved-by-entering-it.md)), not by a rule on the page (Peter, 2026-12-27). That puts new reports right. The ones already entered stay credited to the person who entered them until someone credits them again, and nothing plans that yet.

**"What became of it" is left out for now:** how many sightings someone else confirmed, how many were joined into a group's track, that they are in the data download, and who the data is served to.

**It is private until its contributor makes it public,** except that curators can always see it. Peter gave no reason for the exception in the conversation; it agrees with decision 014, under which judging how far to trust a person is the curator's work.

**While it is private it is not a file the build publishes.** The build writes each contributor's figures where Caddy does not serve them, and the write API gives them to the contributor and to curators. A page made public is, at first, served the same way, from the write API (amended 2026-12-27; this sentence first said that such a page is prerendered like the other profile pages, [057](057-profile-pages-are-prerendered.md)).

**At first a public page is served from the write API, not as a prerendered file** (amended 2026-12-27, accepted by Peter). The API reads whether the page is public on each request, so making a page public, or private again, takes effect at once; a prerendered file would wait for the next build. "Public" in this stage means that anyone with the link can see the page, and search engines are asked not to index it. Prerendering waits for a later stage, when link previews or search engines are wanted. One way to keep the switch immediate then is for the build to prerender every contributor's page into a directory Caddy does not serve, and for the API to check on each request whether to send it. A copy that a crawler takes while a page is public cannot be taken back.

**A person with no account here has no page, for curators either:** a Maplify witness, an iNaturalist observer, a Facebook group member whose comment someone else sent. What curators see about such a person is what the curation interface shows them, the review of a day ([152](152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md)).

### An organisation page

**It is not a variation on a contributor's page.** It presents the organisation, and the people who report through it. It is public.

**It says whose records these are:** who saw the animals, who recorded the reports, and how the reports reached us. Peter, on the first mockup: it was not clear whether the figures were of records produced by Orca Network, by its members or by the public. For Orca Network, people report in its Facebook group or by text, phone or email, most of them members of the public and some its own staff, and its staff check each report and place it on the Cascadia Web Map, which we read.

**It shows only photos that came from the organisation itself,** not photos that its reporters took. Nothing we hold today says a photo is an organisation's own (Orca Network's reach us through Maplify, taken by the people who reported), so for now no organisation page has photos. A research group such as the Orca Behavior Institute, or a whale-watching company, might contribute its own later.

**It shows the organisation's news or blog items, where it publishes any.** Orca Network's site has no posts and its feed is empty (checked 2026-12-26), so its page has no news; it links the organisation's own pages instead.

**It credits the people who report through the organisation most often, by name:** those credited on 100 reports or more, in alphabetical order, with no counts and no positions, and then one sentence counting everyone else. A member of the organisation's staff in the list carries a small mark, with a key that says what it means; the page does not list the organisation's staff or board, which is for its own site. Peter suggested a leaderboard; a ranking built from the names as they stand would be led by Orca Network's own Whale Sighting Network coordinators, who are sometimes credited for relaying a report and not for seeing the animals. Measured on 2026-12-26 from the data download: 14,283 of Orca Network's 18,238 reports carry a name, about 3,100 names in all, of which about 2,100 appear once, 194 ten times or more and 21 a hundred times or more, staff and organisations included. Names that are organisations (Washington State Ferries, the Orca Behavior Institute) are left out, and spellings that are plainly one person are merged by hand until bd `salish-8fm` gives a better way.

**It shows the organisation's logo.**

**Orca Network's page does not wait for Orca Network's agreement,** to list the names or to show the logo. The names are already public on each sighting.

**Orca Network's page comes first.** It is built, at `/organizations/orca-network` ([`scripts/read-path/organizations.ts`](../../scripts/read-path/organizations.ts), content in [`data/organizations/`](../../data/organizations/orca-network.json)). Its figures and names are counted from the data download. Nothing on the site links to it yet, not even the sitemap: Peter wants to show it to people first (2026-12-27).

## Rejected

- **One page shape called a contributor page for people and organisations alike** (the October sketch), and **an organisation's page built as a contributor's** (the first two mockups). An organisation is not an observer, and the two differ in who may see the page and in what is worth saying.
- **A page for every collection.** A Facebook group or an app has no organisation to present.
- **A strip of active days and a list of recent sightings** (proposed 2026-12-25). Both are a log of a person's days.
- **The months of the year summed over all years** (the first mockup). They date nothing, but they describe the animals' seasons, not the contributor.
- **A list of every pod, matriline and whale named, each with a count** (the first mockup). It answers a question nobody asks of a contributor.
- **A ranked leaderboard,** and **a second band of the people credited on 10 to 99 reports** (the third mockup). The ranking is led by staff and reorders on a miscount; the second band was 159 names, more than half the page, most of them people who report a few times a year.
- **A list of the organisation's staff and board.** That is for its own site.
- **Naming a water region on a person's page only when at least five people have reported from it,** and counting the rest as "Elsewhere" (proposed 2026-12-27, for fear that a quiet bay says where someone lives). Measured on the data download: 146 of 238 regions have four credited reporters or fewer, but among the ten contributors with sightings of their own, the only repeated reporting from such a region was 8 reports in Malaspina Strait, a large strait that few of our sources reach, where an observer might be on Texada, on Nelson Island, on a boat or on the mainland. The count of reporters can't tell a small place from a place we don't cover. A region such as Shilshole Bay has thousands of people living near it. And a page is private until its contributor publishes it, so they see its list of regions first.
- **Public by default, for a person.** Someone who logged a sighting did not ask for a page about themselves.

## Open

**Where an organisation's news comes from, when it has some.** Left until an organisation has news to show: Orca Network, whose page comes first, has none (Peter, 2026-12-26). One way: the checked-in list of [decision 137](137-further-reading-is-a-checked-in-list-of-cards-keyed-by-register-entity.md), with an item able to name an organisation as well as an animal, each with a summary in our words. A feed read by the build would keep itself current, but of the organisations in `data/reference/organizations.tsv`, only Orcasound's and MBARI's feeds had items from 2026.
