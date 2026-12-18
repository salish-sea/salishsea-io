# 139 — Cards in the day's list are short until opened, keeping the first line of the report's text

**Status:** accepted · **Decided:** 2026-12-17, by Peter; amended 2026-12-17, by Peter (what a track's card selects; a press on a report in a track's list) · **Work:** bd `salish-9hjz.5` (epic `salish-9hjz`) · **Builds on:** [093](093-the-sidebar-shows-one-subject-at-a-time.md) (the sidebar shows one subject at a time), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's card), [134](134-a-track-branches-where-the-animals-spread-or-divide-and-its-branches-become-groups-when-they-stay-apart.md) (a track's card), [138](138-the-sidebar-opens-with-the-day-in-brief.md) (the day in brief)

## Context

Brian Lodis's design for a calmer sidebar ([his post on Zulip](https://orcasound.zulipchat.com/#narrow/channel/494032-salishsea-io/topic/Design.20advice/near/650545827), 2026-12-15) drew every card in the day's list short: the animal and the time, where, the animals named and the source. His notes don't mention leaving out the report's text and photos, but his cards do. On a busy day the list is long because each card is whole: on 2026-11-19 each hydrophone's card held its key, the strips of the hydrophones that hear the same water and two links to Orcasound, and a sighting with comments on iNaturalist ran past a screen.

Peter tried short cards in a prototype, on the day of 2026-11-19, and found the sidebar looked better. Hiding the text has a cost: for Orca Network's reports the text often carries the news ("K pod NB past Kingston", "spread out, no direction given"), so a short card would say where the animals were but not where they were heading. Of three ways round it (hide the text; keep its first line; show the direction the build reads as a chip), Peter chose the first line.

## Decision

**In the day's list, a card is short until it is opened, and the open card is whole.** What a short card keeps:

- **A sighting:** its heading, where, the animals named, the first line of its text, cut short with an ellipsis, and who reported it. Its photos, a second channel ("Added via …") and its activity on iNaturalist wait.
- **A track** (decision 134): its heading, where, the animals, the first line of the latest report's text and its sources, with the button that lists its reports. The line about how far the animals went, what they did at the surface and the photos wait.
- **A hydrophone's stretch** (decision 125): its heading, where it was heard, the counts and its own timeline. The key, the strips of the hydrophones that hear the same water and the links to Orcasound wait.

**Pressing a short card anywhere but a link or a button opens it,** as its dot does: the card is shown whole and its report, track or hydrophone is selected on the map. A hydrophone card's dot becomes a link, as a sighting's is, so a keyboard can open one too. Opening another card makes the first short again.

*Amended 2026-12-17, by Peter (`salish-9hjz.15`):* **a track's card, pressed or by its dot, selects the track's latest report:** the one its "Latest" line quotes and the first card in its list of reports. It used to select the head of the line the map draws (decision 134), which is not always the latest report: on 19 November 2026 the humpback track's card read "Latest, 22:36", an Orcasound hydrophone's report that the line leaves out, and a press selected the 16:27 report, the second card in the list, which looked like a mistake. **A press anywhere on a report in a track's list** (other than a link or a button) **selects that report,** as a press on a short card does, though the report is shown whole; before, only its dot did, and a press on the rest of it did nothing.

Cards elsewhere stay whole: an animal's or group's page in the sidebar (decision 093), and the reports a track's card lists when they are shown.

## Rejected

- **Hiding the text altogether,** as Brian's cards do: shortest, but a busy day's list would say where the animals were and not which way they went.
- **The direction as a chip** beside the animals ("southbound"): no extra line, but only as good as the build's reading of the text, and a report says more than its direction ("spread out", "breaching", "headed for the ferry lanes").

## Open

Brian's other card changes are carried in `salish-9hjz.5`, not settled here: silhouettes in place of the dots, a border down the card's left edge in the animal's colour (Peter is not against it), and the animals' chips collapsing to "+4".
