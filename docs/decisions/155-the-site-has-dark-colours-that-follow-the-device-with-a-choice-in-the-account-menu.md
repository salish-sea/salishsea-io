# 155 — The site has dark colours that follow the device, with a choice in the account menu

**Status:** accepted · **Decided:** 2026-12-27, by Peter, from a mockup of the real pages · **Work:** bd `salish-abc3`, whose design field has the steps · **Follows:** [095](095-the-site-takes-orcasounds-palette.md) (colours named by role), [029](029-map-symbology.md) (the animals' colours), and the basemap's [dark map](https://github.com/salish-sea/basemap/blob/main/decisions/035-a-dark-map-is-published-beside-the-light-one.md)

## Context

People look at the site in the evening, often on a phone in a dim room, where a white page and a pale map glare. The basemap publishes a dark map from version 2026.12.5. A dark map beside a white panel would be worse than either, so the pages have to follow.

Interface colours are already named by role in [`src/site.css`](../../src/site.css) (095), so a page can turn dark by giving the roles a second value. The animals' colours are not: a sighting is handed a fixed colour when it is made, and killer whales are black, which vanishes on dark water.

## Decision

**The site follows the device's setting.** A choice of Device, Light or Dark in the account menu, signed in or not, overrides it and is remembered in that browser for every page.

**Each role has a light and a dark value, side by side,** in `src/site.css`. The dark palette is held to the contrast rules the light one is, but for links, which have a rule of their own: a pale teal, at least 7:1 on every background, and in running text the Regular weight. ~~Its link colour is close to Orcasound's own Pacific Teal, which those rules darken by day.~~ (Amended 2026-12-28: Peter found those links, about 5:1, dark on dark in the Light weight. Measured on screen, a brighter colour alone still gave its thin strokes only about 5:1.)

**A sighting carries its kind of animal, not a colour,** and the page or the map looks the colour up. The dark colours are the ones checked for colour blindness with the dark map: killer whales near-white, and an unconfirmed dot dark inside.

**It is turned on all at once,** after Peter has seen the finished site on a phone. Until then the dark values are built but nobody gets them.

**Preview cards stay light,** because they are seen on other people's pages. The small maps on the animals and profile pages are pictures of the light map, and are dimmed. ~~**Two things stay light.** Preview cards, which are seen on other people's pages, and the curators' review page, whose map has colours of its own to check.~~

**The review page follows the choice too** (amended 2026-12-31, by Peter). It now has the site's header, as the map page does, and with it the account menu; a choice of Dark offered there has to do something there. Its map's own colours, which were the reason to leave it light, have dark values: the posts' groups, the four speeds and the ring round the selected report ([`src/review-palette.ts`](../../src/review-palette.ts)).

## Rejected

- **A button on the map for light or dark.** It would be one tap for someone whose phone is dark all day and who is out in sunlight. Peter: "this doesn't justify another button on the map".
- **Darkening the page with a CSS filter.** It would change the animals' colours, which carry meaning.
- **A second stylesheet for the dark.** Every new role would have to be added twice, and the one forgotten would show only at night.
- **A dark set of map pictures for the small maps, now.** It would mean drawing and storing every picture twice. The dimmed ones are rather grey, so it may come later.
