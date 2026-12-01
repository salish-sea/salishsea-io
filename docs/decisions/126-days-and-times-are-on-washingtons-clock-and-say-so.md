# 126 — Days and times are on Washington's clock, every time says so, and the form reads the device's clock

**Status:** accepted · **Decided:** 2026-12-01, by Peter · **Work:** bd `salish-vzsl` · **Relates:** [086](086-what-we-know-now-is-a-file-to-poll.md) (how late reports reach us), [063](063-segments-join-by-space-and-time-and-never-across-ecotypes.md) (the join rule, which reads times)

## Context

British Columbia stopped changing its clocks in 2026 and stays on UTC-7 all year. Washington still falls back to UTC-8. So from 1 November 2026 to 14 March 2027, and every winter after, a clock in Victoria reads an hour later than one in Friday Harbor. For the rest of the year the two agree.

The site was written for one Pacific clock. A review on 2026-12-01 found:

- **Every time is shown in `America/Los_Angeles` with no zone named** (`observedClock` in `src/constants.ts`, the preview cards, the edge handler). A reader in Victoria sees a time an hour behind their own clock and has no way to know.
- **A day is Washington's day** (`scripts/read-path/pacific-day.ts`, the `d` parameter, the calendar, "today"). A sighting off Victoria at 00:30 by a Victoria clock is filed under the day before.
- **The sighting form reads the time typed as Washington's**, wherever the person is. Someone on BC's clock has their sighting saved an hour late, and one from the last hour is refused as "Must be in the past".
- **A Maplify time is the event time its entry form held, and we can't see which clock a typed one was on** (Peter, 2026-12-01). Most of the input systems fill the time in with the current time. Someone who reports from a boat at once probably leaves it, and that instant is right wherever they are. Orca Network's staff always edit it, because they transcribe reports from elsewhere, and they ask reporters to clarify their times. The times reach us as UTC instants, so something upstream converts what staff type, in a zone we can't see: a time a reporter in BC gave on their own clock, typed by staff in Washington, may be an hour off. The data can't show it: November 2026 has 729 Orca Network reports and 6 from Whale Alert, and the reports' text states no times.
- iNaturalist, Orcasound and our own sightings are stored as instants, and the Darwin Core archive writes `eventDate` in UTC. Those are unaffected.

Whale Alert's Alaska reports have always been shown on the Pacific clock, an hour ahead of where they were made, so a single unnamed clock was already not quite true.

## Decision

**Days and times stay on one clock, Washington's (`America/Los_Angeles`).** The day files, the calendar, the `d` parameter, "today", the cards and the preview cards keep the zone they have. Groups of animals cross the border within a day, in Haro Strait above all, and a day's list or a track with times on two clocks would read out of order.

**Every time the site shows names that clock,** as `PST` or `PDT`: "14:05 PST". A range names it once. "Pacific time" won't do as the name, because BC calls its own year-round clock Pacific time as well. The name is shown all year, though the clocks differ only in winter, so that a reader never has to know which months those are.

**The sighting form reads the time on the clock of the person's device, and says which clock that is beside the field.** That is the time they read off their phone. The form has no date field: a sighting is entered on the day the site has selected, which is a Washington day. So the time typed means the moment within that day when the device's clock read that time. For a device on BC's clock in winter, 00:30 on the selected day is 23:30 PST of that day, and 23:30 is 22:30 PST. When the device's clock agrees with Washington's, the field names `PST` or `PDT`. When it doesn't, the field says so and by how much ("this device's clock, 1 hour ahead of PST"). Opening a saved sighting to edit it shows its time on the device's clock too, so saving it unchanged doesn't move it. The check that a time is in the past compares instants, as it does now.

**A saved sighting is shown as every other is:** on Washington's clock, named. A person in Victoria who enters 14:30 sees their card say "13:30 PST".

## Consequences

- A sighting in BC waters in the first hour of a BC winter day is filed under Washington's day before. Its card's time, with the zone named, says why.
- The device's zone and its rules come from the browser (`temporal-polyfill` reads the browser's `Intl` data). A browser whose time zone data predates BC's change will still treat a BC device as on Washington's clock, and the field will say `PST`, which shows the person what the form assumed.
- Nothing asks Node for a BC zone, so the build and the Lambdas are right although Node 24.13 carries time zone data from 2025. Moving to Node 26 is bd `salish-41vs`.
- **Open: which clock a time typed into Maplify was on.** Until someone at Orca Network or Conserve.io says how the entry form converts it, and whether staff adjust a BC reporter's time, a transcribed report from BC waters in winter may be an hour off, and the join rule (063) reads those times. It is recorded here and in bd `salish-vzsl`, and is not ours to settle from the data.
- `docs/data-provenance.md` and the rights policy still call a Maplify time the time of receipt. Correcting them is bd `salish-8g4w`.

## Rejected

- **Each sighting's time on the clock of the place it was made.** True to the observer, but a track that crosses Haro Strait would list 14:10, 15:05, 14:20, and every time would need its own zone name. The archive already gives instants to anyone who wants local times.
- **The reader's device's clock for display.** The same day's list would read differently in Victoria and Seattle, a shared link would show different times to each person, and the prerendered pages and preview cards can't know the reader.
- **BC's clock as the site's.** It would need no fall change, but most reports come from Washington waters, and it would move every winter day's boundary for them.
- **Naming the clock only in winter.** Fewer characters in summer, at the cost of a rule the reader has to know about.
- **UTC on the site.** Unambiguous, and unreadable for someone standing on a beach.
- **Reading the form's time on the clock of the place the animals were put.** It would need the border as data in the browser, and the person knows their own phone's clock, not which side of a line in the water they pointed at.
