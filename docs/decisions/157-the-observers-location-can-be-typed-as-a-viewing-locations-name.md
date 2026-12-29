# 157 — The observer's location can be typed as a viewing location's name, and only its coordinates are saved

**Status:** accepted; built · **Decided:** 2026-12-29, by Peter (that a viewing location's name can be typed); the rest follows from it · **Work:** bd `salish-cnmv` · **Relates to:** [058](058-reference-layers-are-switchable.md) (the map's layer of viewing locations), [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) (what the observer's location is used for)

## Context

The sighting form asks where the observer stood, and took only coordinates: typed, placed on the map, or from the device. Many people watch from a place with a name, and enter the sighting later from somewhere else, so the device's position is no help and they had to find the place on the map. The map already draws those places: its layer of viewing locations is Orca Network's list of 220.

## Decision

**The observer location field finds a viewing location as its name is typed.** Up to eight are listed under the field, by the rule the site's search uses ([`src/search.ts`](../../src/search.ts)), with the area the list gives in parentheses, which is what tells the three Westside Preserve pullouts apart. "Fort" and "Ft", "Point" and "Pt" and a few such words are taken as the same ([`src/viewing-locations.ts`](../../src/viewing-locations.ts)). Choosing one, or typing a whole name that only one has, fills in its coordinates and puts the observer's marker there, and the map moves to show the marker if it was out of view.

**Only the coordinates are saved, as before.** While they are a viewing location's, to the four decimals the field shows (about 10 m), the form says which under the field. That is worked out from the coordinates each time, so it also names the place on a sighting opened for editing, and stops as soon as the marker is dragged away.

**Text that is neither a name nor coordinates stays in the field, with what to do about it, and the sighting can't be saved until it is corrected.** Before, either location field emptied itself without a word, so a sighting could be saved without the observer's location its author believed they had given.

## Rejected

- **Saving the name with the sighting.** It would need a new column, and nothing would use it yet. The list is corrected from time to time, so a stored name and position could come to disagree with it.
- **Every place the site knows** (the search's towns, islands and points, and the parks in `landmarks.tsv`). Those positions are a label's, such as the middle of a town, not a spot someone stands on. They would give a wrong position that looks exact, from which the form then suggests how far off the animal may be ([077](077-a-ring-shows-where-the-animal-may-have-been.md)). A place people watch from that the list lacks belongs in Orca Network's list.
- **Taking the nearest match when someone leaves a name unfinished.** "Fort Casey" is three viewing locations. A wrong guess would be saved unnoticed.
- **The browser's own list of suggestions (`<datalist>`).** Each browser matches and shows it in its own way, none reads "Fort Worden" as "Ft Worden", and it can't show the area on a line of its own.

## Consequences

- The names come from the file the map's layer reads, so a visit downloads it once, and refreshing it (`src/fetch-viewing-locations.ts`) updates both.
- The subject's location still takes only coordinates: a viewing location is where people stand, not where animals are.
