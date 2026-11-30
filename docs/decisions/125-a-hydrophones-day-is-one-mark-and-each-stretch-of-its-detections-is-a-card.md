# 125 — A hydrophone's day is one mark on the map, and each stretch of its detections is a card

**Status:** proposed · **Work:** bd `salish-fizm.4` · **Amends:** [122](122-orcasound-detections-are-occurrences-that-people-confirm-or-reject.md) (an OrcaHello moderator's yes inside a bout of another ecotype) · **Relates:** [053](053-a-bout-is-one-occurrence-per-species.md) (a bout is one occurrence per species), [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (the hearing range's ring), [080](080-a-sighting-is-unconfirmed-until-someone-else-agrees.md) (unconfirmed is shown, never hidden), [097](097-a-travel-segment-is-one-card-in-the-days-list.md) (a segment is one card in the day's list)

## Context

Decision 122 made each Orcasound detection marked as a whale an occurrence. The build already derives them, with each one's taxon and confirmation (`build.detections`, bd `salish-fizm.1`), but publishes none, because how to draw them was left open. They are wanted because they are timely. A bout is drawn by a moderator after listening, often hours later, and a detection arrives within minutes.

There are a lot of them, and they all sit on one point. From 17 to 27 November 2026 orcasite published 2,694 whale detections. On 19 November there were 869, 720 of them at Andrews Bay. Every report from a hydrophone is placed at the hydrophone, and the animals were somewhere within its hearing range, which the map already draws as a ring (077). So reports at one hydrophone differ in time, species and confirmation, never in place. Today the map draws one dot per occurrence, so they stack. On 2026-11-27 the Andrews Bay bout "Faint Bigg's & humpack" became a killer whale and a humpback occurrence at one point (053). The killer whale started a track to Orcasound Lab, and the humpback dot, drawn on top, made the line look as if it began at a humpback.

Most detections fall outside any bout: 77% at Andrews Bay on 27 November and 91% on 19 November. They begin hours before the first bout (00:29 against 06:51 on 27 November, 00:48 against 13:24 on 19 November) and go on after the last. Bouts are a unit of moderators' review and of summarizing for publication, and they may fall away in future (Peter, 2026-11-29). A design for hydrophones can't rest on them.

Mockups made on the real map on 2026-11-27 tried a mark per hydrophone with a line per species, a dot per species set around the hydrophone, a card for each hydrophone's day with a 24-hour strip, and a busy day (19 November). Peter preferred the mark and the strip. He then asked for a card for each stretch, not for each hydrophone's day, because a card with no time of its own sits oddly in a list of events in time (2026-11-30).

## Decision

**A hydrophone's day is drawn as one mark at the hydrophone.** No separate dot is drawn there for any of its bouts or detections. The mark has a line for each species heard there that day. A line gives the species' name, the ecotypes claimed if it is the killer whale, the times of its latest stretch (below) and how many stretches came before it, whether it is confirmed, and how many of its detections are unconfirmed. On the current day, the mark says how long ago the latest detection was. It shows at most three lines, the confirmed first and then the most recently heard; the day's list has a card for every stretch. Unconfirmed detections are on the map, drawn as unconfirmed, because they are what moderators should go and check (080; Peter, 2026-11-27).

**Each stretch (below) is one card in the day's list**, with a time span of its own, as a segment's card has (097). The card names the species, the ecotypes claimed and how many detections are confirmed, and any bout the stretch overlaps, with the bout's name and tags. A listener's detections that claim only a whale and fall within a species' stretch, or within 30 minutes of it, are counted on that stretch's card ("also 6 listener detections in this time"); that says when they happened, not what they were, and their taxon stays a whale. Their stretch gets a card of its own only when no species' stretch is near it. A bout that contains no detections stays a card of its own, as it is today.

The card keeps the hydrophone's whole day in view: a 24-hour strip with a row for each species, a tick for each detection (confirmed or not) and a span for each bout, with this card's stretch highlighted. Below it is the strip of any hydrophone whose hearing range overlaps this one's, on the same time axis, so that two hydrophones hearing the same thing at once can be seen. The card's details are for the implementation and will be adjusted on the real page.

**A stretch is one species' detections at one hydrophone, broken wherever two are more than 30 minutes apart.** The species is the one a detection's taxon belongs to, as 122 settles it: a Southern Resident, a Bigg's and a killer whale whose ecotype isn't claimed are all the killer whale, and their detections make one stretch, which records how many of each it holds. Detectors confuse Bigg's with Southern Residents, but they are unlikely to confuse a killer whale with a humpback (Peter, 2026-11-30). Ecotype is as hard to be sure of from a photograph, so a sighting's ecotype is a claim too, often hedged (121); a stretch treats a detector's the same way. At Andrews Bay around 04:00 on 27 November, detections seconds apart claimed Bigg's, Southern Resident and a killer whale in turn; the stretch from 03:41 to 05:36 holds 42, 56 and 38 of them. Split by claimed ecotype, that day's killer whale detections there would have made 9 stretches running side by side, not 5. A detection that claims only a whale, as every listener's does, is of no species, and makes stretches of its own on a line of its own, "Whale": putting it in the stretch of a species heard at the same time would be our guess, not anyone's claim.

The gaps between detections have no natural break. Of all the gaps between a hydrophone's whale detections from 17 to 27 November, whatever their species, 188 were over 10 minutes, 131 over 30 and 93 over an hour. Thirty minutes is a simple rule that practice can adjust, as 122 did for whether a detection falls in a bout. A bout of the same species counts toward its line as a stretch does, so a bout that contains no detections (4 of 187) still gives a line.

**The day file carries the stretches, not each detection as an occurrence.** For each hydrophone and species it carries the stretches: start, end, number of detections and number confirmed, how many claim each ecotype, and each detection's time and confirmation for the strip. The day file's occurrences are about 1.2 KB each (58 KB for the 50 on 19 November), so the 869 detections of that day as occurrences would make it about 1 MB, and the day's list can't hold 869 cards. Stretch cards lengthen the list less: on 27 November they would add 14 cards to today's 22, and on 19 November 21 to today's 15. In the build a detection stays an occurrence of its own, as 122 says; only what the day file publishes is grouped.

**Detections don't join tracks yet.** The join rule (063) takes bouts as it does today, and a track's line reaches the hydrophone's mark. Detections stay out until a track is drawn as a path through each report's area and time (bd `salish-2rki.5`). A listener's detection claims only a whale, and its taxon would replace a track's (bd `salish-fizm.4`'s notes). Hundreds a day at a few points would outweigh the sightings the rule is measured on (118). And two nearby hydrophones hearing at once would be drawn as a line zig-zagging between them.

**Amending 122: an OrcaHello moderator's yes inside a bout of another ecotype is confirmed as the bout's.** Under 122's order, a moderator's yes confirms a Southern Resident even inside a confirmed bout of Bigg's. On 2026-11-27, six detections that OrcaHello's moderators answered yes and tagged `srkw` fell inside the Bigg's bouts at Andrews Bay (06:51–08:00) and Orcasound Lab (07:01–08:06). That morning J pod was reported in East Passage, about 140 km south. OrcaHello's moderators are asked only "Was there an SRKW call in this clip?", and a yes from one who heard killer whale calls says less about the ecotype than the bout's tags. So in 122's step 2, a yes confirms a Southern Resident unless the detection falls in a confirmed bout at its hydrophone whose killer whale is of another ecotype. It is then confirmed as the bout's.

## Rejected

- **One card for each hydrophone's day.** It has no time of its own, so it sits oddly among cards sorted by time, and the strip in each stretch's card keeps the view of the whole day.
- **A card for every stretch, a listener's whale-only ones included.** That adds 21 cards on 27 November and 29 on 19 November, not 14 and 21, and most are listeners pressing the button while a detector was already hearing a species.
- **A dot for each species, set around the hydrophone.** It fixes the 2026-11-27 line, but it still shows nothing of time, and detections have nowhere to go.
- **A dot for each bout or detection, spread around the hydrophone.** The spacing would suggest positions that aren't real, and it can't hold 720 detections.
- **One occurrence per detection in the day file.** About 1 MB on a busy day and a list of hundreds of cards (see above).
- **A stretch for each taxon claimed.** One spell of killer whale calls would show as two or three stretches side by side, Bigg's, Southern Resident and killer whale, because detectors disagree about the ecotype.
- **A stretch for each hydrophone, whatever the species.** A humpback heard between killer whale calls would vanish into their stretch, though detectors rarely confuse the two.
- **A line's times from first to last detection.** On 27 November "Humpback 04:33–15:05" at Andrews Bay was three bursts, at about 04:30, 09:55–10:06 and 14:00–15:05.
- **Building the mark on bouts and adding detections to them.** Most detections fall outside any bout, and bouts may not last.
- **Hiding unconfirmed detections, or those with a low reliability score.** Moderators should be drawn to check them, and the score (bd `salish-fizm.2`) isn't built.
- **Leaving 122's order, so the yes confirms a Southern Resident.** The map would show Southern Residents confirmed where the evidence says Bigg's.
- **Marking such a detection disputed.** `disputed` is for a disagreement about the animals that hasn't been settled (080). This one comes from the narrow question OrcaHello's moderators are asked, and the bout answers it.

## Consequences

- The build publishes `build.detections`, grouped as above. Every reader of the occurrences must leave detections out or handle them, as the notes on bd `salish-fizm.4` list: the calendar's counts, the join rule, encounters, the subject timeline and the frontend's Orcasound special cases.
- A bout is still an occurrence (053), and still joins tracks, but the map draws no dot of its own for it, and it is shown on the card of the stretch it overlaps. The stacked dots of 2026-11-27 go.
- `build.detections`' step 2 changes for the amendment to 122.
- Notices to ships are unchanged: only a confirmed detection leads to one (122).
- Inviting a review of unconfirmed detections from the mark and the card waits until Orcasound has one place to review them (bd `salish-fizm.7`).

## Undecided

- How a stretch's card is named in the page's address (`o`).
- Whether a day with only detections, or only unconfirmed ones, counts as a day with reports in the calendar.
- Whether detections go into the Darwin Core archive (122).
- How a track is drawn through two hydrophones that heard the same thing at once (bd `salish-2rki.5`). Today only Andrews Bay and Orcasound Lab, 1.3 km apart, have hearing ranges that overlap.
- Shading a detection by its reliability score (bd `salish-fizm.2`).
