# What the reading prototypes taught us, for a curator interface

*Written 2026-12-02, after the reading-areas map (bd `salish-i1a.3.18`, #982). Decision [130](../decisions/130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md) says the Facebook demo grows into the place Orca Network's staff record sightings, with a view that shows how each report was read and lets a curator correct or flag it (bd `salish-i1a.3.25`). This note keeps what worked and what didn't in the two prototypes Peter and Claude used to judge readings, so that view starts from them.*

## The prototypes

**The reading-areas map** (2026-12-02, served from Hostess, not kept). For one place at a time, it drew the water a reading of that place would claim, over the points Orca Network's staff had placed for the Maplify reports that name it. A list of the points outside the area sat beside the map, and clicking a point or a list entry showed the report's text. Its data came from the checked-in staff points ([`scripts/read-path/fixtures/staff-points/`](../../scripts/read-path/fixtures/staff-points/README.md)) and the place finder.

![Point No Point: the area (a circle), the staff's points outside it hollow, the list of them, and one report's text open](images/reading-areas-outside.png)

![Vashon, the final form: the island's outline and Maury's, widened by 2.8 km and kept to water](images/reading-areas-vashon.png)

**The Facebook demo** ([`tools/facebook-demo/`](https://github.com/salish-sea/salishsea-io/blob/b27e9d9490c9560a9dc44d79ac34c70679a67e3d/tools/facebook-demo/README.md), from 2026-11-13 to 2026-12-22, since removed). It read a day's post from the Orca Network Community Group and listed every line and comment with what was read from it, and people marked whether the reader got each one right.

## What worked

**Drawing a reading over an independent answer.** The staff's points weren't truth, but they were placed by someone else, and seeing the claimed area and the points together made every disagreement visible at once. In one sitting Peter found:
- "towards Vashon" was a destination, not where the animals were
- "Vashon" means Vashon and Maury
- Edmonds needs a shape, since all its reports are on the water west of it
- "closer to PT than Whidbey" names Whidbey only as a comparison
- "parallel to the T137s who are on Whidbey side" gives the T137s' place, not the T36s'
- "between X and Y" is a relation of its own

Each became an issue or a fix the same day. A curator interface should keep this: the reading drawn on the map beside whatever else places the same animals, such as the day's other reports, a track, or a hydrophone's detections.

**The report's own words, one click from its mark.** Peter asked for this as soon as the map existed. The popup showed the text, the time in Pacific time, the Maplify id and how the reader took the place, as a destination, where the animals were, or where the observer stood. Without the text a mark is a puzzle. With it, most misreadings explain themselves in a sentence.

**A list of the cases that disagree.** "Outside the area (19)", each entry linking to its point, turned a map into a work list. A curator's queue could start the same way, with the readings that disagree with something.

**Switches between alternatives on the same data.** Shape or circle, clipped to water or not, all reports or only those that place the animals there. Each design question was settled by looking, in minutes, not argued. The switch for only the reports that place the animals there also separated the reader's mistakes from the staff's habits.

**A number beside the picture.** "Shape plus margin holds 85% of the staff's points" kept the eye honest. A picture alone invites anecdotes, while the share shows whether a change helped.

**From the Facebook demo** (as its README records):
- A mark applies to the version of the reading it judged, and lapses when the text or the reading changes. So an old mark never vouches for a new reading.
- What a report borrows from its context, such as the animals its parent comment names, is shown dashed, apart from what its own text says.
- Long repeated text, such as Orca Network's standing notes on the laws, is folded away.
- Everything exports to CSV for a spreadsheet, the tool the staff already use.

## What didn't

**A shape that was missing said nothing.** The Narrows was drawn as a point because its name didn't match the water regions' "Tacoma Narrows", and nothing on the page said why. A diagnosis view should show where each place came from (which list, which region or outline) and say plainly when a shape was not found.

**The prototype had its own copy of the rules.** The first version computed areas with a geometry library and hard-coded margins, which drifted from the measured ones. It was right only once it called the code the build uses. A curator interface should show what the build computes, never its own copy of the rules: two copies drift, and every disagreement between them looks like a finding.

**It showed one place per report.** The map used the reader's first place and hid the rest, so a report naming two places ("between Point No Point and South Whidbey") looked like a report about one. The diagnosis view needs the whole reading: every place, its role, and the relation between them.

**Observations had nowhere to go.** Everything Peter noticed went into chat and then, by hand, into issues. The production view needs a way to flag a reading where it is seen, with a reason, kept beside the reading it judged, as decision 124 already asks of corrections.

**Raw text and raw times.** Maplify's text arrived with `<br>` tags and "Submitted by…" boilerplate, and its times are UTC with no zone, which was misread as Pacific time once. Clean the text for reading but keep the original one click away, and always say which time zone a time is in.

**Fixed examples.** The page showed the two or three most-reported places of each kind, and there was no way to search for a place or open any report. That was fine for judging a rule, but a curator needs to reach any report from its day.

**A static page rebuilt by hand.** Each change meant rerunning a script and reloading, and the page lived on one machine's tailnet. That suits a prototype, but decision 130's interface is live and shared.
