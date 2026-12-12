# 134 — A track branches where the animals spread or divide, and its branches become separate groups only when they stay apart

**Status:** accepted; not built · **Decided:** 2026-12-11, by Peter · **Work:** bd `salish-2rki.11` (the rule), `salish-2rki.12` (the drawing and cards), `salish-2rki.13` (curators' claims, later) · **Amends:** [133](133-where-a-group-divides-its-track-forks-and-curators-can-link-or-separate-reports.md) (how a division is found, and what waits for claims), [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule), [062](062-segment-edits-are-claims-about-sightings.md) (claims are hard constraints), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (the day file), [113](113-a-leg-that-crosses-land-is-drawn-along-the-water.md) (legs), [126](126-a-bout-is-an-area-the-animals-were-in-not-a-point-a-tracks-line-runs-to.md) (bouts on a track), [097](097-a-travel-segment-is-one-card-in-the-days-list.md) (cards)

## Context

Decision 133 decided that where a group of whales divides, its track forks. It left open how the rule tells a division from a group that is only spread out, with leaders and trailers reported kilometres apart.

The evidence says distance can't tell them apart. Over every day since 2022, with the hand-labelled days left out, 2,292 reports describe a spread-out group. Such a group extends a median 2.9 km, but anywhere from 0.7 to 25 km (10th to 90th percentile), and its extent does not grow over time. Leaders and trailers are a median 3.0 km apart. The eleven or so divisions clear enough to follow were 1 to 25 km apart, inside the same range, and Orca Network's volunteers write "split" and "two groups" for both. What marks a real division is named animals going separate ways, or someone who watched both parts saying so.

A first plan measured each report against all of a track's reports from the last hour. A review found that this let a report join one up to 20 km away and mixed different groups, and that drawing a track as one line in time order zigzags once leaders and trailers share it. A second plan, reviewed in turn, became this record. Its measurements and the reviews are summarised in the bd issues above.

## Decision

**A track is a tree of links, not a chain.** Each report but a track's first follows one earlier report, and the line is drawn between them; a report where two branches meet follows two. In time order, as 063 does now:

1. Each branch's newest report is offered the new report under 063's test, unchanged. The lowest score wins. Hydrophone bouts, relayed reports (128) and baleen whales join only this way.
2. **A fork.** Where a branch's newest report refuses a sighting of killer whales, the sighting may follow an earlier sighting of that branch, at most 60 minutes old and 8 km away by sea, that passes the same speed test, when that scores lower than any newest report. It starts a new branch of the same track. So a spread-out group's leaders and trailers stay on one track as two branches.
3. **A meet.** Where a branch of two or more reports has had no report for an hour, the first sighting of another branch within that hour and the same limits also follows it. A sighting meets at most one such branch: where several qualify, the one with the lowest score. Meets may join two tracks into one. A meet is written an hour late, and stays if the quiet branch resumes.

No fork or meet starts or ends at a bout or a relayed report. Read back from any branch's end to the track's start, the reports form a chain in time order, which is what 126's rules already assume: a `gap` is judged on each hop of each chain; an end tie belongs to each chain that ends with a bout after its last sighting, and the start tie to the track's first branch; the head, its tie and the half-hour ring are worked out on the chain whose newest sighting is the group's latest (Peter, 2026-12-11, from the mockups). A bout heard later on another chain still has its own tie to its range, but it does not take the label and ring from a newer sighting: on 10 November 2026 the Bush Point hydrophone heard the trailers until 14:21, and the label and ring belong to the leaders' 13:39 report, 7.7 km north and outside its range. On a track that does not fork this is 126's rule unchanged. Names don't bar a link, as 063 decided. The ecotype ban is checked along a branch and the branches it comes from, and a fork whose two sides later name different ecotypes is undone: its branch becomes a track of its own.

**Branches become separate groups only when they stay apart.** A group is what gets a label and a card. A forked branch becomes a group of its own when reports of the two sides made within 20 minutes of each other, from 30 minutes after the fork, span more than 30 minutes, are all at least 10 km apart by sea, and no meet joins them. A curator's cannot-link (below) also separates them, at any distance. Since 2022 that has happened three times: two pairs of differently named Bigg's groups, and K and L pods on 7 December 2026, from the 14:40 report. Separating branches because each names registered animals, they share none and no meet joins them, is built as an option, off until its cases have been read.

**A fork is drawn the same whether it is a spread or a division.** The line runs along the links, so a spread-out group is drawn as its leaders' run and its trailers' run, not a zigzag between them. Each group has one label and one half-hour ring, and its reports make one card under 097's rule (a card for three reports or more), which names what its own reports name. The card's distance \"along their path\" is measured along the head's chain, from the group's first report: L pod's card on 7 December counts from 13:01, not from the start of the morning's track. Separation changes only the label and the card, not the line.

**The day file carries the links** (111). Each report keeps `segment`, the id of its group's oldest report, which alone says what it belongs to, and gains `follows`, the report it follows, which may be in another group, and on the rare report that follows two, `meets`. A sighting's leg (113) runs from the nearest sighting back along `follows`, past any bout or relayed report, so no leg runs to a hydrophone and 126's gap is judged on that leg as now. A sighting that also meets a second branch carries a second leg, `meet_leg`, from the nearest sighting back along `meets`. A file without `follows` is drawn in time order, as now.

**Curators' claims are hard constraints** (062). The rule accepts cannot-links now. A cannot-link between reports a and b bars b from following a or any report that descends from a, on a's branch or on a branch forked from it later, so b follows another report within the usual limits or starts a track. If a and b still share a group through other links, the latest link between their branches is cut, as many times as it takes; the line is still drawn along a cut fork or meet, as for any separation. They have no source until curators can make them (`salish-2rki.13`).

**What waits for claims.** 133's sentence on a part's card, "divided from the K and L group at 12:18 in Dalco Passage", and its three parts (the group before, and each part after) wait for a curator's claim that fixes where the division happened. Without one, the time and place would be the rule's guess among reports up to an hour old. Must-links wait too. There is no file of claims in the meantime.

**Killer whales only, at first.** Forks and meets of gray whales and humpbacks join different animals too often. A nearby report is usually another whale.

## Rejected

- **Measuring each report against all of a track's recent reports.** The speed test lets a report an hour old reach 20 km, so it joined different groups (the T46Bs with the T99s on 3 July 2026).
- **A test of distance or heading that decides at the fork.** It can't tell a division from a spread (above).
- **Leaving divisions to curators alone, with a file of claims until they can make them.** Without a claim, 7 December would draw K and L pods on one track for the rest of the day, where today's rule keeps them apart.
- **Refusing a link between reports that name different animals.** 063 rejected it, and it changes one meet in five years.
- **Drawing a branching track in time order.** It zigzags between leaders and trailers.
- **10 km of reach.** It mends K pod on 11 December 2025, but more of the reports it newly puts together name different animals (21% of the newly joined pairs, against 16% at 8 km, measured the same way).

## Consequences

- Measured with a prototype, the twelve hand-labelled days go from 17 extra tracks, 6 mixed and 8 reports on another group's track, to 12, 5 and 7, and no day is worse on any count. 178 of 1,779 days since 2022 draw differently.
- More reports that name different animals share a track: of the pairs that newly share one, 18% name registered animals and share none, against 5% of the pairs that share one today. The days with such pairs are read before the change ships.
- On 7 December K and L pods share a card and a label from 13:01 until 14:40.
- A separation or a meet that joins two tracks changes reports' `segment` late, so a card can change after it was first shown.
- The build, the browser, the preview-card renderer and the encounter timelines all change together. The order and the checks are in bd `salish-2rki.11`: first the build writes `follows` under today's rule with no visible change; a week later, the new rule; mockups of real days approved by Peter before anything visible ships.

## Open

- Whether the names separation is turned on, once its cases are read.
- The 10 km of the distance test rests on three cases; it is read again as divisions are labelled.
- What an undone fork's branch follows instead. As built it starts a track of its own; on 7 January 2026 that leaves a residents' branch that today's rule joins to the Southern Residents' 08:00 track. Falling back to the newest report it passed over is the alternative, decided with the mockups.
