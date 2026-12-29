# 058 — The map's reference layers are switchable, haul-out sites among them, and their visibility is in the URL

**Status:** accepted · **Decided:** 2026-09-29 · **Context:** GitHub [#453](https://github.com/salish-sea/salishsea-io/issues/453), bd `salish-4v7` · **Extends:** [040](040-haul-out-sites-list-first.md) (which left the haul-out map layer to #453)

*Amended 2026-10-12 (`salish-9uu`):* the haul-out layer now always reads `profiles/haulouts/sites.json`, which the build writes; the PostgREST branch and the `VITE_READ_SOURCE` switch were deleted on 2026-10-09 (#663). The sites come from the checked-in [`data/catalogue/haulouts.tsv`](../../data/catalogue/haulouts.tsv) ([064](064-what-users-do-not-write-leaves-postgres-first.md)), not from `public.haulouts`, so the map and the pages still read the same list, as this record requires.

*Amended 2026-12-16 (`salish-brwe`, `salish-xg2c`):* two more rows show layers the basemap draws hidden in its own style, as the water regions' row does: "Anchorages", where tankers and cargo ships wait ([the basemap's decision 032](https://github.com/salish-sea/basemap/blob/930f95f/decisions/032-anchorages-are-drawn-from-the-charts-and-canadas-list.md)), and "Habitat", its kelp and eelgrass beds ([its decision 033](https://github.com/salish-sea/basemap/blob/930f95f/decisions/033-kelp-and-eelgrass-beds-are-one-hidden-layer-from-surveys.md)). **Habitat also takes in the haul-out sites, whose row is gone** (Peter, 2026-12-16): seals' haul-outs, kelp and eelgrass answer the same occasional question, where the animals live, and one row for them keeps the menu short. The sites are still fetched the first time the layer is switched on, and a link made before, with `l=haulouts`, opens with Habitat on. Both rows are off by default (Peter, 2026-12-15 and 16). Anchorages is offered only by a basemap version that has them. Their markers take their colours from the basemap's style, so the legend can't drift from the map. Habitat's rights are in the [rights policy, §7.6](../rights-policy.md).

*Amended 2026-12-16 (`salish-o1cm`):* **the layers that have something to say about a place say it the same way, in the note at the bottom left of the map** (Peter, 2026-12-16). Pointing at a place, or tapping it on a phone, lists a line for each shown layer that has one there, from the most particular to the broadest: the haul-out site ("Haul-out site: Bare Island"), what the kelp or eelgrass is ("Eelgrass bed, surveyed in 2019 by Mayne Island Conservancy"; the beds have no names, so the line says what kind of evidence the shape is, its year and who surveyed it), the anchorage, and the water region. Before, only the water region had the note, and a haul-out site's name was the browser's tooltip on a computer and, on a phone, only its label from zoom 12. **A phone's first tap on a haul-out site now shows its line, and a second tap on the same site opens its page**; a mouse click still opens it at once, since hovering has already shown the name. The lines are written in [`src/map-note.ts`](../../src/map-note.ts). Hydrophones and salmon counting sites keep the tooltip and open their pages on the first tap.

## Context

Four kinds of place are drawn on the map that nobody saw today: Orca Network's viewing locations, Orcasound's hydrophones, the salmon counting sites, and now the 362 haul-out sites of [040](040-haul-out-sites-list-first.md). The first three were fixed layers with no switch. Haul-out sites can't be one, because they line every shoreline. They answer an occasional question, "is this a known haul-out?", and the rest of the time they bury the sightings. #453 asked for a switch, and left three questions open: desktop only or mobile too, whether the layer reads the table the haul-out pages read, and whether visibility belongs in the URL.

BeeAtlas has the same control for its region layers: a button in the map's top-right corner that opens a menu, with the choice in the URL as `bm=` and absent while it is the default. That is the model here, with one difference. BeeAtlas's regions are clickable fills that tile the map, so only one can be shown at a time. These are points that coexist, so each one is a checkbox.

## Decision

**One control switches all four layers.** A button beside the zoom buttons opens a checkbox per layer. Each row shows the layer's own marker, so the menu is also the legend. The set of layers is spelled once, in [`src/reference-layers.ts`](../../src/reference-layers.ts), so adding one (the herring spawning grounds #453 also named) means adding a row there and a layer in `obs-map`.

**The defaults keep today's map.** Viewing locations, hydrophones and salmon counting sites stay on. Haul-out sites start off, and their data is fetched the first time someone switches them on, so a visit that never asks costs nothing.

**Desktop and mobile both.** It is an OpenLayers control, like the location button, so it follows the map wherever the mobile redesign ([#67](https://github.com/salish-sea/salishsea-io/issues/67)) puts it. Under a coarse pointer the rows get bigger touch targets. While the menu is open, a press on the map only closes it. Tapping the map is how a phone dismisses a menu, and with haul-outs on, that tap would otherwise land on a site and leave the page, which is what happened the first time this was tried on a phone-sized screen. A touch screen has no hover, so there a site's name shows only from zoom 12, where its label appears (until the amendment of 2026-12-16 above: a first tap now names it).

![On a phone: the menu open, haul-outs across Puget Sound, and a site's ring up close](../images/058-mobile.png)

**Visibility is in the URL as `l=`.** The value is the visible layers in a fixed order, separated by spaces, which a URL spells `+`: `l=viewpoints+hydrophones+salmon+haulouts`. A comma would come out as `%2C`. The parameter is absent while the set is the default, so ordinary links don't change, and `l=` with an empty value turns everything off. It lists the whole visible set rather than what differs from the default, so a link means the same thing if a default changes later. An unknown name is dropped and the rest of the link still works. A change replaces the history entry rather than pushing one, because showing a layer is a view setting and not a place to go Back to. Being in the URL is what lets a haul-out's page be a same-tab link: Back returns to the map with the layer still on.

**The haul-out layer reads `public.haulouts`, and each site links to its page.** As 040 intended, it reads the same rows the pages are built from, taking each site's id, name, point and radius. Production reads them from PostgREST. Under `VITE_READ_SOURCE=static` ([056](056-the-logged-out-read-path-is-built-as-static-files.md)), the `haulout-pages` build task writes them to `profiles/haulouts/sites.json`, beside the pages it already writes. That directory is already a declared output of the task, and the snapshot already holds the table, so the Stelis graph doesn't change.

**A site is drawn as a place, not a report.** It is a hollow slate diamond. A sighting is a filled circle in its taxon's colour, and seals and sea lions are the orange ones, so a site drawn in either would pass for a report. From zoom 12 each site also shows its name and a dashed ring at its radius. That is the circle a report must fall in to count for the site, drawn as the site's own page draws it. Sightings stay on top: a click on a sighting over a site selects the sighting.

![The layer menu, open](../images/058-layer-menu.png)
![Haul-out sites up close: the ring is the attribution radius](../images/058-haulouts-close.png)

## Rejected

- **One layer at a time, as BeeAtlas does.** Its regions are exclusive because they are clickable fills. These points don't conflict, and someone checking a seal report wants the viewing locations and the haul-outs together.
- **A permanent haul-out layer.** It would bury the sightings, which are the map's purpose.
- **Encoding only what differs from the default (`l=+haulouts`).** It is shorter, but a link's meaning would change whenever a default did.
- **Opening a site's page in a new tab,** as hydrophones and salmon sites open their external pages. The page is ours, and the URL now keeps the map's state, so the ordinary same-tab link is the right one.
- **A static GeoJSON asset, like the viewing locations.** 040 rejected this for the pages. The map should read the same list the pages do, and a hand-added site must reach both.

## Consequences

- The herring spawning grounds are not in this change. The prototype #453 mentions is not in any repository we hold, and a layer needs a data source whose licence has been checked against the [rights policy](../rights-policy.md) first. That work is tracked in bd.
- The haul-out layer's attribution names the WDFW atlas (Jeffries et al. 2000) in the map's attribution control while the layer is on.
