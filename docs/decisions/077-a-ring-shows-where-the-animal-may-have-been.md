# 077 — A ring shows where the animal may have been, when the source says so about the animal

**Status:** accepted; amended 2026-12-23 (`salish-32j1`): the hearing ranges are measured where the sightings allow · **Decided:** 2026-10-12 · **Context:** bd `salish-hb8k`; Orcasound asked for ranges in [orcasound/orcasite#1080](https://github.com/orcasound/orcasite/issues/1080) · **Amends:** [029](029-map-symbology.md) (which rejected drawing location uncertainty) · **Relates:** [013](013-orcasound-acoustic-occurrences.md) (bouts as occurrences), [076](076-the-map-moves-to-maplibre.md) (the map this is drawn on)

## Context

An Orcasound bout is drawn as a dot on the hydrophone that heard it. That dot says the animals were at the hydrophone, when they were somewhere within hearing range of it, perhaps several kilometres away. Someone reporting a sighting from shore has the same problem in a smaller way: they place the animal on the map, and may know it could be a kilometre either side.

029 rejected drawing location uncertainty, for two reasons that still hold for most of what we hold:

- **The values describe the wrong thing.** iNaturalist's positional accuracy is usually how well the observer's phone knew where *the observer* was. A 31 m circle around an orca seen from Lime Kiln would be a precise, confident, wrong claim about the orca.
- **They don't fit one picture.** iNaturalist's values run from a few metres to thousands of kilometres, HappyWhale's are three fixed buckets that record coordinate precision, and 64% of records state nothing.

Both objections are about values that describe the reporter. A bout's hearing range and a reporter's own estimate of how far off the animal was both describe the animal, which is what a ring on the map would claim.

## Decision

**The map draws a ring for a position whose stated uncertainty describes the animal, and for nothing else.** Two sources qualify:

*Amended 2026-11-30 ([decision 124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md)):* the radius we set for Maplify occurrences, and the floor we set for iNaturalist cetacean points, will describe the animal too, but are not drawn until their presentation is settled with pictures. They are several kilometres wide and would surround most of the map's dots.

- **Our own sightings**, whose author can say how far the animal may have been from the point they placed. The form takes it as a distance in metres, and on the map as a ring around the subject with a handle to drag its radius. Empty means not stated. The write API stores it (it used to accept the value and drop it, as Postgres had), and the export carries it as `coordinateUncertaintyInMeters`, which in Darwin Core describes the location of the occurrence, the same sense.
- **Orcasound bouts**, whose ring is the hydrophone's hearing range.

**A new sighting suggests a value, a quarter of the distance from observer to subject.** Our judgement is that someone estimating range by eye over water is often 20 to 30% out, and a bearing 10° out puts the animal about a sixth of the distance to one side, so a quarter is about right and doesn't sound alarming: an orca seen 2 km from shore gets a 500 m ring. It is rounded to two significant figures and never less than 20 m, about how well a phone knows its own position. The suggestion is only made once both points are placed, follows them while they move, and is shown as a suggestion: lighter in the field, with a line saying how it was worked out. Once the author types in the field, drags the handle, or clears the field, the value is theirs and stays. A copy of another source's sighting is a new sighting of ours, so it gets a suggestion too; a copy of one of ours keeps the value it had. A suggestion left in place is saved, because the author saw it and let it stand. Editing a saved sighting suggests nothing, so a sighting saved without a value keeps none.

iNaturalist's and HappyWhale's values stay in the data and in the export as they are, and are not drawn. 029's reasoning stands for them.

**One field, decided by source.** Every occurrence already carries `accuracy` in metres. Whether the map draws it depends on the provider: ours (`direct`) and Orcasound's (`orcasound`). The rule lives in one place in the map's code.

**A bout's range is Orcasound's to state, and until it does, ours to estimate.** How far a sound carries depends on the species and on how loud the call was when it arrived, so it belongs on the bout, where Orcasound's moderators know the conditions (#1080). Until bouts carry it, each hydrophone has a range in `data/reference/hydrophones.tsv`, one row per Orcasound feed: 6 km, our rough estimate, except at the two hydrophones below (~~every one 6 km~~, until 2026-12-23). It was 5 km until 2026-11-30, when a quarter of the sightings near a bout were found to lie beyond 5 km of its hydrophone and nine in ten within 5.8 km (52 pairs from 26 bouts, mostly where people watch).

**A hydrophone's own measurement replaces the 6 km where it rules 6 km out** (2026-12-23). The range is the distance that holds nine in ten of the killer whales seen while the hydrophone was hearing whales, as decision [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) defines a radius we state, rounded to the kilometre. Orcasound Lab becomes 5 km and Beach Camp at Sunset Bay 10 km. The others keep 6 km, either because the measurement agrees with it or because there is too little to say.

| Hydrophone | Half-hours with a sighting (days) | Half within | Nine in ten within | 95% interval | Range |
|---|---|---|---|---|---|
| Andrews Bay | 64 (32) | 2.4 km | 6.3 km | 4.1 to 7.0 | 6 km |
| Beach Camp at Sunset Bay | 66 (30) | 5.7 km | 9.7 km | 8.7 to 12.5 | **10 km** |
| Bush Point | 19 (9) | 2.8 km | 7.3 km | 3.7 to 9.0 | 6 km |
| MaST Center Aquarium | 10 (4) | 5.4 km | 10.1 km | 3.5 to 14.2 | 6 km |
| North San Juan Channel | 13 (8) | 1.6 km | 5.2 km | 2.6 to 18.3 | 6 km |
| Orcasound Lab | 50 (31) | 1.7 km | 4.6 km | 2.9 to 5.4 | **5 km** |
| Port Townsend | 8 (4) | 4.3 km | 9.0 km | 5.7 to 9.0 | 6 km |

How it was measured: the published day files from 2024-11-23 to 2026-12-22. A hydrophone was hearing whales in a half-hour (on the clock) that held a detection a moderator confirmed, or part of a bout. For each such half-hour, the nearest killer whale sighting made within 10 minutes of a sound, in a straight line, leaving out those over 20 km away and the reports that only relay a hydrophone ([128](128-a-report-that-only-repeats-what-an-orcasound-hydrophone-heard-leaves-its-tracks-line.md)). The interval comes from drawing the days again with replacement 1,500 times. With 15 minutes in place of 10, Sunset Bay is 9.0 km (8.4 to 12.5) and Orcasound Lab 5.0 (2.9 to 5.4).

What it can't say: a sighting's own place is often a kilometre or more out, which widens every range; people watch some waters and not others; the nearest whales seen may not be the ones heard, though taking the nearest leans the other way; and it is of killer whales only, whose calls differ by population. It is still ours to replace when a bout states its own range.

**How it looks.** A faint fill in the taxon's colour with a thin dashed edge, the radius true on the water, drawn under every track, dot and label so it never hides another sighting. The dot stays at the stated position. A ring smaller than its dot on screen adds nothing visible.

**Where it isn't drawn.** The profile pages' pictures and the ecotype page's small maps (076, 067) draw their dots as before, and won't get rings: Peter decided against them on 2026-10-13, after the map's rings shipped.

## Rejected

- **Drawing every source's stated accuracy.** Most rings would be invisible and a few would cover the map, and the large ones would claim the animal could be anywhere in them when the value is about the observer.
- **Also drawing iNaturalist's values above some size**, such as 1 km. A large iNaturalist value is more often a location blurred on purpose than a statement about the animal.
- **Replacing the dot with the ring.** It would say more honestly that there is no precise point, but the dot is what the label, the track and the click all hang on.
- **A blurred halo.** It reads as "somewhere around here", but the radius, which is the claim, can't be read off it.
- **One fixed range for every bout, in the code.** A per-hydrophone file costs little more and is where Orcasound's numbers will land feed by feed.
- **No suggestion, so a value is only ever typed or dragged.** Most authors would leave the field empty, and the map would draw most of our own sightings as more precise than anyone believes they are.
- **Saving the suggestion as not stated**, or in a field of its own. The author saw the value on the form and on the map, and could change it; one they accept is as much theirs as one they type. A separate field would be a distinction the export has no way to carry.
- **No ring for bouts until Orcasound states a range.** Bouts are the case that prompted this, and a labelled estimate is better than a dot that says the animals were at the hydrophone.

## Consequences

- When orcasite publishes a range per bout (#1080), the derivation uses it and the file becomes the fallback for bouts without one. Ranges by species or signal strength may mean one bout's occurrences get different rings.
- `observed_from`, the observer's own position on our sightings, remains the other honest answer to "where was the animal", and the form now asks both.
