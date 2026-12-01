# 125 — A hydrophone's day is one mark on the map, and each stretch of its detections is a card

**Status:** accepted · **Decided:** 2026-11-30, by Peter · **Work:** bd `salish-fizm.4` · **Amends:** [077](077-a-ring-shows-where-the-animal-may-have-been.md) (a hydrophone's ring), [097](097-a-travel-segment-is-one-card-in-the-days-list.md) (a second kind of card) · **Relates:** [053](053-a-bout-is-one-occurrence-per-species.md) (a bout is one occurrence per species), [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule), [080](080-a-sighting-is-unconfirmed-until-someone-else-agrees.md) (unconfirmed is shown, never hidden), [111](111-the-build-decides-a-days-travel-segments-and-the-day-file-carries-them.md) (the day file), [121](121-a-sightings-text-names-pods-and-populations-as-a-bouts-tags-do.md) (an ecotype is a claim, often hedged), [122](122-orcasound-detections-are-occurrences-that-people-confirm-or-reject.md) (a detection's taxon and confirmation)

## Context

Decision 122 made each Orcasound detection marked as a whale an occurrence, with a taxon that is its detector's claim until a person's answer or a confirmed bout settles it. The build already derives them (`build.detections`, bd `salish-fizm.1`) but publishes none, because how to show them was left open. They are wanted because they are timely: a moderator draws a bout after listening, often hours later, and a detection arrives within minutes.

There are a lot of them, all at a few points. From 16 November 23:00 to 27 November 15:05 (Pacific) orcasite published 2,694 whale detections. On 19 November there were 869, of which 57 were rejected and are withheld (122), leaving 812, 673 of them at Andrews Bay. Every report from a hydrophone is placed at the hydrophone, and the animals were somewhere within its hearing range (077). So reports at one hydrophone differ in time, species and confirmation, never in place.

Most detections fall outside any bout: 77% at Andrews Bay on 27 November and 91% on 19 November. They begin hours before the first bout (00:29 against 06:51 on 27 November, 00:48 against 13:24 on 19 November) and go on after the last. Bouts are a unit of moderators' review and of summarizing for publication, and they may fall away in future (Peter, 2026-11-29).

Detectors are often wrong about the species, not only the ecotype. On 19 November at Andrews Bay, 412 detections claimed a killer whale. OrcaHello's moderators answered 120 of them: they tagged 66 humpback, rejected 38 and confirmed 16 as killer whales. Another 18 fell in a humpback bout. Ecotype is no easier: OrcaHello's older detector can claim only a Southern Resident, so on 27 November it claimed Southern Residents at Andrews Bay through a spell in which moderators tagged other detections transient (Bigg's). Ecotype is as hard to be sure of from a photograph, so a sighting's ecotype is a claim too, often hedged (121).

Mockups on the real map on 2026-11-27 tried a mark per hydrophone with a line per species, a dot per species set around the hydrophone, a card with a 24-hour strip, and a busy day (19 November). Peter preferred the mark and the strip, and asked for a card for each stretch, because a card with no time of its own sits oddly in a list of events in time (2026-11-30).

## Decision

**A stretch is one species' detections at one hydrophone, broken wherever two are more than 30 minutes apart.** A detection's species is that of its taxon as 122 settles it, after a person's answer or a confirmed bout. A Southern Resident, a Bigg's and a killer whale of no stated ecotype are all the killer whale. So a detection moves from one species' stretch to another when a moderator names another species, and a stretch can merge with or split from its neighbours as detections arrive or are rejected. A stretch records how many of its detections have each taxon and how many are confirmed. The counts are of detections, not of calls: two models listen at Andrews Bay, and on 19 November 205 of the 405 minutes with a machine detection there had one from each.

The gaps between detections have no natural break. Of the gaps between a hydrophone's whale detections in those eleven days, whatever their species, 188 were over 10 minutes, 150 over 20, 131 over 30, 109 over 45 and 93 over an hour. Thirty minutes is a simple rule that practice can adjust, as 122 did for whether a detection falls in a bout. A stretch ends at midnight, Pacific time, as a day file does.

**A detection that claims only a whale, and that nobody has settled further, is of no species.** Every listener's detection claims only a whale, unless it falls in a confirmed bout, whose species it then takes (122). Each such detection is counted on the card of the nearest species' stretch at its hydrophone within 30 minutes, inside it counting as nearest, so it is counted once. The card says so ("also 6 detections of a whale within 30 minutes"), which is a statement about when they happened, not what they were; their taxon stays a whale. Most are listeners', but a machine detection or a moderator's answer can also say only "whale". Those with no species' stretch that near make stretches of their own, on a line called "Whale".

**Each stretch is one card in the day's list**, sorted by its time as every card is. The card names the species. It gives the ecotype a person has confirmed first, and the detectors' unanswered claims after it, hedged, with their counts. It says how many detections are confirmed. It ignores bouts (Peter, 2026-11-30). Below that is a timeline of the stretch's own span, with a little margin either side: a row for each taxon, and a dot for each detection, hollow if unconfirmed and solid if confirmed, the confirmed drawn above the unconfirmed. A whole-day strip, as the first draft had, repeated the same day on every card of a hydrophone and drew a stretch of half an hour as a sliver. Below the timeline are the detections, in the same span and on the same axis, of any hydrophone whose hearing range overlaps this one's (the distance between them by sea, as the join rule measures it, less than the sum of their ranges: sound doesn't cross an island), on the same time axis, so that two hydrophones hearing the same thing at once can be seen. The card links to the hydrophone's page on live.orcasound.net. Its other details are for the implementation and will be adjusted on the real page.

Stretch cards lengthen the list. Counted with 122's rules on the data above, they would add 14 cards on 27 November to the 23 the list has now, and 22 on 19 November to its 15.

**A hydrophone's day is drawn as one mark: the hydrophone's icon, which the map already draws, with a label.** The label has a line for each species with a stretch there that day, giving the species' name and ecotype as the card does, the times of its latest stretch and how many came before it, and how many of its detections are unconfirmed. A line with no confirmed detection is drawn as unconfirmed, as an unconfirmed report's dot is (080), not faded or hidden: unconfirmed detections are what moderators should go and check (Peter, 2026-11-27). On the current day the label says how long ago the latest detection was. It shows at most three lines, the confirmed first and then the most recently heard, and the day's list has a card for every stretch. Selecting a line opens its latest stretch's card. A hydrophone with detections that day gets its hearing-range ring, one ring for the hydrophone whatever the species.

**Bouts stay as they are.** A bout keeps its occurrence (053), its dot, its card, its place in tracks and its `o` links from the id index and from profile pages. A stretch is made of detections only, and its card doesn't name the bouts it overlaps.

**`build.detections` stays a table of its own, and the day's stretches are published in a second file for each day.** The day file keeps its shape, a list of occurrences (111), so the calendar, the id index, encounters, the whales page, quiet days and the archive read nothing new, and a tab running an older script is unaffected. The day file's occurrences are about 1.2 KB each (58 KB for the 50 on 19 November), so the 812 published detections of that day as occurrences would have made it about 1 MB.

**A link to a stretch waits for its own change (bd `salish-fizm.8`).** ~~A link to a stretch names its hydrophone, its species and a time, and opens the stretch of that species at that hydrophone that contains the time. A stretch has no lasting identity of its own, since it grows, merges and splits, so a link is to a moment, which stays meaningful. If no stretch contains it any more, because its detections were rejected or a moderator named another species, the link opens the day at that hydrophone and says the stretch has changed.~~ *Amended 2026-11-30:* built and taken out before shipping. Four review rounds kept finding a load that finished late being applied to a state the visitor had moved on from, and an address that had to keep a hydrophone the current region excludes. It comes back once the day's loading is one `@lit/task` Task, which aborts a stale run, and with a link that always carries its day and switches to a region that includes its hydrophone (Peter). Until then, selecting a mark opens the card in the page, with no address of its own.

**Detections don't join tracks yet.** The join rule (063) takes bouts as it does today. Detections stay out until a track is drawn as a path through each report's area and time (bd `salish-2rki.5`). A listener's detection claims only a whale, and its taxon would replace a track's. Hundreds a day at a few points would outweigh the sightings the rule is measured on (118). And two nearby hydrophones hearing at once would be drawn as a line zig-zagging between them.

## Rejected

- **A stretch keyed on the detector's claim.** On 19 November at Andrews Bay it would have kept the 66 detections that moderators tagged humpback in killer whale stretches.
- **A stretch for each taxon claimed.** One spell of killer whale calls would show as two or three stretches side by side, Bigg's, Southern Resident and killer whale, because detectors disagree about the ecotype.
- **A stretch for each hydrophone, whatever the species.** On 19 November at Andrews Bay a killer whale stretch of 190 detections, none confirmed, ran beside a humpback stretch of 148, 77 of them confirmed; one stretch would hide which species a person had heard.
- **One card for each hydrophone's day.** It has no time of its own, so it sits oddly among cards sorted by time. The map's mark gives the day's overview: each species' latest stretch and how many came before it.
- **A whole-day strip on each stretch's card.** It repeats the same day on every card of a hydrophone, and a stretch of half an hour is a sliver on it.
- **A card for every stretch, a listener's whale-only ones included.** That adds 17 cards on 27 November and 29 on 19 November, not 14 and 22, and most are listeners pressing the button while a detector was already hearing a species.
- **Putting a listener's whale-only detection into the stretch of a species heard at the same time.** That would be our guess at its species, not anyone's claim.
- **Removing bouts' dots and cards in favour of the mark.** Bouts are members of tracks with sightings (on 19 November the Sunset Bay K pod bout is in a track of 22 reports), and links to them exist.
- **One occurrence per detection in the day file.** About 1 MB on a busy day.
- **A dot for each species set around the hydrophone, or for each bout or detection.** It still shows nothing of time, and the spacing would suggest positions that aren't real.
- **A line's times from first to last detection.** On 27 November the humpback detections at Andrews Bay came in three bursts, at about 04:30, 09:55 and 14:00–15:05.
- **Hiding unconfirmed detections, or those with a low reliability score.** Moderators should be drawn to check them, and the score (bd `salish-fizm.2`) isn't built.
- **An identifier for each stretch, such as its first detection's.** It changes when an earlier detection arrives or is rejected.

## Consequences

- 077: a hydrophone's ring is drawn once for the hydrophone when it has detections. Today a ring is drawn only for a bout, in its taxon's colour, one for each colour.
- 097: the day's list has a second kind of card, the stretch.
- The hydrophone's icon becomes the mark; clicking it no longer goes straight to live.orcasound.net, which the card links to instead.
- On 2026-11-27 the Andrews Bay bout "Faint Bigg's & humpack" became a killer whale and a humpback occurrence at one point (053). The killer whale started a track to Orcasound Lab, and the humpback dot, drawn on top, made the line look as if it began at a humpback. Bouts keep their dots, so this needs its own fix: draw a dot that starts or ends a line on top.
- Notices to ships are unchanged: only a confirmed detection leads to one (122).
- Inviting a review of unconfirmed detections from the mark and the card waits until Orcasound has one place to review them (bd `salish-fizm.7`).

## Undecided

- Whether a day with only detections counts in the calendar, and whether it is a quiet day. Until decided, it is a quiet day with nothing in the calendar.
- Whether detections go into the Darwin Core archive (122).
- A whale-only detection inside a confirmed bout of two species, such as a killer whale and a humpback, takes the lower register identifier under `build.detections`' rule for 122's step 3. That is a guess, and it may be better left a whale.
- How a track is drawn through two hydrophones that heard the same thing at once (bd `salish-2rki.5`). Today only Andrews Bay and Orcasound Lab, 1.3 km apart, have hearing ranges that overlap by sea; North San Juan Channel is about 9 km from each in a straight line, but San Juan Island is between.
- Shading a detection by its reliability score (bd `salish-fizm.2`).
