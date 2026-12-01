# The roles of places that reports name

[`mentions.json`](mentions.json) holds 200 mentions of places in Orca Network reports, each labelled by hand with the role the place plays in the report: where the animals were, where they were heading, where the observer stood, and so on (`salish-i1a.3.13`). A rule that gives each mention a role is scored against these labels.

## How the mentions were drawn

By [`scripts/gold/place-roles.ts`](../../../gold/place-roles.ts), on 2026-12-01, from the [staff-points reports](../staff-points/README.md). A mention is one place the place finder ([`src/place-finder.ts`](../../../../src/place-finder.ts)) placed in a report, at one of the places in the text where it names it: 2,164 mentions. They are split by whether the clause before the mention holds a word that often gives a place another role (*to*, *towards*, *from*, *of*, *on*, *for*, *via*, *past*, *passing*, *cam*, *webcam*, *hydrophone*): 120 are drawn from the 1,285 that do and 80 from the 879 that don't, seeded (20261201). The first draw is weighted so that the rarer roles are labelled often enough to count. Estimates for all mentions weight each stratum by its size. The mentions are never redrawn.

## The columns

`maplify_source` and `maplify_id` identify the report; `text` is its text as the staff-points set has it; `start` and `end` are the mention's offsets in `text`, and `mention` the words there. `name` and `kind` are the place the finder read. `stratum` is `cued` or `plain`, as above. `role` is the label:

- `animals`: where the animals were. *At*, *in*, *off*, *near*, *past*, *between*, *close to X*, *on the X side*, and entering it (*northbound into Carr Inlet*).
- `destination`: where they were heading, including *approaching X*, *nearing X* and *heading into X*.
- `origin`: where they came from or were earlier (*out of Stretch Island*, *exiting Penn Cove*).
- `observer`: where the observer, a webcam or a hydrophone was.
- `offset`: a place that a direction or a distance is measured from (*N of Clinton*, *3-4 miles north of Langley*).
- `extent`: one end of a spread group (*spread from Clinton to Hat Island*).
- `not_a_place`: the finder read words that don't name this place (*Delta* the whale).
- `other`: a real place in another role (*the Coho ferry heading to Victoria*).

Claude labelled them first. The same rows are in Peter's Google Sheet [Roles of places in sighting reports](https://docs.google.com/spreadsheets/d/1j3zlmhNC_Vt-E4w-6jJ5dhiz2JYqDKn2Gj5M9gesvKk/edit), where he checks them; a change in one is made in the other.
