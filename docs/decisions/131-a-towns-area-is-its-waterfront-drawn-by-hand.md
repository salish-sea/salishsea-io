# 131 — A town's area is its waterfront, drawn by hand

**Status:** accepted, not yet built · **Decided:** 2026-12-02, by Peter · **Work:** bd `salish-i1a.3.18.2` · **Amends:** [124](124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) (simple readings that curators correct)

## Context

A reading of a named place claims an area: the place's shape, widened by a margin for its kind, on water only (124, amended 2026-12-02). A town has no shape, so it claims a circle of 6.1 km round its listed point. Looked at on a map of real reports, that is wrong in two ways at once. The point is the town's middle, often inland, so Tacoma's circle missed Point Defiance and the Narrows, where reports that name Tacoma are. And 6.1 km reaches into water that has other names: Mukilteo's takes in Clinton's, and Kingston's reaches past Apple Cove Point and President Point and into Port Gamble.

## Decision

A reading of a town claims the town's waterfront, drawn by hand, widened by a margin and kept to water as other shapes are. The waterfront is the stretch of shore a reporter means by the town's name: Edmonds's downtown waterfront and ferry landing, not the city's limits. They are drawn for the towns the reports name often first; a town not yet drawn keeps its point and margin. Its margin is measured as the other kinds' were, on the staff-points set, once the waterfronts exist and once reports that say the animals were between two places are read as such (124, amended 2026-12-02), since those are many of the reports that sit mid channel and pulled the town's margin outward.

**Where and who** (Peter, 2026-12-02): the waterfronts are kept in the basemap ([salish-sea/basemap#58](https://github.com/salish-sea/basemap/issues/58)), which has the shore and the tools to trace it. Each is a hand-kept entry giving its two ends on the shore, with who asked and why. The basemap's build traces the shore between them and publishes the waterfronts with the place outlines, as kind `waterfront`, and `scripts/read-path/place-shapes.ts` finds a town's waterfront as it finds an island's outline. Peter reviews the waterfronts on a map before a basemap version publishes them. Neighbourhoods that reports name, such as Magnolia, are kept the same way.

## Rejected

Each was drawn on a map of ten towns with the points Orca Network's staff placed for the 91 reports that name a town, city or village as where the animals were (2026-12-02):

- **The circle round the town's point, smaller.** A quarter smaller (4.7 km), it holds 57 of the 91 points, against 74 for 6.1 km, and it still sits round the wrong spot where the point is inland.
- **The town's legal boundary (the Census's places for Washington, BC's municipalities), cut to land and widened.** Nine in ten of the staff's points lie within 4.2 km of the boundary's land against 6.6 km of the point, and it brings Tacoma's area round Point Defiance. But a town's legal limits are not what a reporter means: Edmonds and Mukilteo run far north and south along the shore, Everett reaches the shore south of Mukilteo and so takes its water, Bellingham runs to Chuckanut Bay and Fairhaven, and Kingston's reaches Port Madison at Indianola. Smaller margins (3.2, 2.5 km) keep those shapes.
- **Cutting each area where another named place is nearer.** Cut where another town is nearer, the boundary's area holds 78 of 91, the best of any rule, but no town lies between Kingston and Apple Cove Point, so it doesn't stop there. Counting named points as well bounds Kingston only by dropping to 55 of 91, because the staff placed Kingston's reports up to 7 km out, past both points.
- **A circle round a point on the waterfront.** Better placed than the town's middle, but a circle still can't follow a shore and stop at the next headland.
