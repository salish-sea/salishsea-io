# 146 — The current day's sidebar opens with what is happening now, for as long as past reports say it lasts

**Status:** accepted · **Decided:** 2026-12-23, by Peter, from a mockup on the real page; the choices marked below are the build's, for him to confirm · **Work:** bd `salish-19u4`, from the design pass `salish-zwdo` · **Builds on:** [138](138-the-sidebar-opens-with-the-day-in-brief.md) (the day in brief), [125](125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md) (a hydrophone's stretches), [077](077-a-ring-shows-where-the-animal-may-have-been.md) (how far each hydrophone hears)

## Context

Whales being heard at this moment looked the same on the site as whales heard at breakfast. Someone deciding whether to go to the shore, or to listen, had to work it out from the times on the cards. What they want to know is how likely the whales are to be in a particular place still (Peter, 2026-12-23).

## Decision

**On the current day a list headed "Now" stands above the day in brief** ([`src/now-list.ts`](../../src/now-list.ts)). It has a line for each species a hydrophone heard lately, by that species' own detections, and for each group of whales reported lately, whether or not a hydrophone is near. A line says who, where, how long ago, and "likely still there" or "may still be there". Pressing it opens the detections' card or the latest report's. A link to a past moment (`?d=…&t=…`) shows the list as it stood then, headed by the time ("At 15:30 PST"), since that isn't now (Peter, 2026-12-24).

**How long a line lasts was measured, not chosen by feel.** Each row is what followed such a report before:

| The latest report | Likely still there | May still be there | What followed |
|---|---|---|---|
| Heard, with 3 or more detections in the half hour up to the last | under 5 min | to 1 h | heard again within 30 min: 73–78% under 5 min, 26–30% at 10–15 min, 11–20% at 45–60 min |
| Heard, with fewer | never | to 15 min | 33% under 5 min, 15% at 5–10 min |
| Killer whales seen | under 15 min | to 1 h 15 min | reported again within 10 km in 30 min: 55% under 10 min, 36% at 20–30 min, 9% at 60–90 min |
| Another whale seen | never | to 45 min | humpbacks 24% under 10 min, 13% at 30–45 min; gray whales 15% and 5% |

Detections are from 2026-10-10 to 2026-12-22, by moderators' confirmations; sightings are from daylight hours. Both understate how often the whales stayed, since quiet or unwatched whales leave no report, which is why about half counts as "likely". A window long enough to be 90 or 95% sure of no further report is hours long, and was rejected as too long to be useful (Peter).

**A bout keeps its line for an hour after it ends, however few detections it has,** as a run of three or more does, because a person marked it.

**An unconfirmed detection counts** (Peter), and its dot is hollow, as everywhere ([080](080-a-sighting-is-unconfirmed-until-someone-else-agrees.md)).

**Whales heard at a hydrophone and a group last reported in its hearing range are one line,** as two groups of a name in the same waters are in the brief: two lines would say there were two events. The line has the group's name and the later of the two reports.

Choices the build made:

- **Only whales.** Seals, otters, dolphins and porpoises are left out: nothing was measured for them.
- **When nothing is happening there is no list,** rather than a line saying so: no reports is not the same as no whales.
- **Nothing pulses or slides.** The list changes as reports arrive and the clock moves, which the visitor didn't ask for (style guide, rule 13).

## What it can't say

- Reports reach us some minutes after the whales were seen (GitHub [#1064](https://github.com/salish-sea/salishsea-io/issues/1064) measures how many), so "seen 12 min ago" may be the newest there is.
- The list starts afresh at midnight, as the day's reports do: whales heard at 23:55 are not in it at 00:05.

## Open

- **How many people are listening** at a hydrophone, asked of Orcasound by the browser. A crowd is good evidence of whales nearby, heard or not. Peter wants it; it is the next step (`salish-zwdo`).
- **Shading the water on the map** where whales likely still are, in place of the "now" and "in 30min" rings (`salish-zwdo`).
