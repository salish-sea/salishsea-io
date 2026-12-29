# 150 — A report the staff enter from a text message, a call or an email is approved by entering it

**Status:** accepted · **Decided:** 2026-12-25, by Peter, on the prototype of the review of a day · **Work:** bd `salish-i1a.3.17` (the review of a day), `salish-i1a.3.17.1` (its prototype) · **Builds on:** [130](130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md) (the demo grows into the place Orca Network's staff record sightings), [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md) (curators review a day's reports, and Facebook's wait for them)

## Context

Decision 130 makes the review of a day into the tool Orca Network's staff record sightings in, in place of their spreadsheet. Decision 120 has a Facebook report wait until a curator approves it, because our rules read it and nobody has checked the reading.

Not every report reaches the staff through the Facebook group. People also send a text message, phone, write an email or tell someone in person. The prototype of the review had no way to enter such a report, which Peter pointed out.

## Decision

**The staff can add a report that came another way.** They say how it came (a text message, a phone call, an email, in person or another way), whose report it is, when the animals were seen (and whether that time is only "about"), which group of animals it belongs to, and what the person said, in their words where possible.

**The words are read by the same rules as a Facebook comment.** The reader of sighting text (`src/sighting-text.ts`) and the place finder (`src/place-finder.ts`) read them as they are typed, in the browser, and the tool shows what they found: the animals, heading, behaviour and place, and a time if the words give one. The staff correct the reading as they would a Facebook report's.

**Entering the report is its approval.** The person entering it is the curator who would otherwise approve it, so it does not wait. It shows on the public map once it has a place: one the reader found, or one the staff click on the map.

**The report is credited to the person by name.** A phone number or email address, if the staff record one, is kept for the staff and never published.

## Not now

**Anonymous reports,** credited to no one, are added if Orca Network asks for them.

## Rejected

**A second step to approve what the staff entered.** It would delay a report that could become a notice to ship crews within minutes, and it adds no check: the same person would read the same report twice.
