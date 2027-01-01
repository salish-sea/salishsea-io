# Style guide

How SalishSea.io sets text, links, colour and space. Read it before changing anything a visitor sees. Each rule gives its reason, so a case it doesn't cover can be decided the same way. The values live in [`src/site.css`](../src/site.css), and the link rule in [`src/icons.ts`](../src/icons.ts) as well; [`src/style-guide.test.ts`](../src/style-guide.test.ts) fails a build that breaks the rules it can check. Why we follow Orcasound, and what was rejected: [decision 094](decisions/094-the-site-follows-orcasounds-typography.md).

Not yet covered: icons other than the link mark. Until they are, match what the component's neighbours do. Motion has its own section, [Motion](#motion-rule-13).

## The rules in brief

1. One typeface, Work Sans. Weight, not family, carries the hierarchy.
2. Light for running text, Regular for labels, buttons, headings and emphasis, Bold for a page's title.
3. Every size is a step of the scale. Never write a size in a component.
4. A list of records is set one step smaller than prose.
5. Text at 12px is Regular, except text meant to be passed over, which is Light in a darker grey.
6. Values a machine produced (times, coordinates) are Noto Sans Mono at `--fs-mono`. Counts and estimates are not. A time of day names its clock, "14:05 PST" (Washington's, `PST` or `PDT`, [decision 127](decisions/127-days-and-times-are-on-washingtons-clock-and-say-so.md)), and a range names it once, after its end. Where a name on each of a row of times would be noise, as on a timeline's axis, the element names it once.
7. Headings are in sentence case. Capitals only for a kicker, the label above a page's title.
8. A link in running text is underlined, or, if it leaves the site, ends in the "open in new" mark instead. A link that stands on its own is neither. A link that leaves the site opens a new tab.
9. A component names a colour's role (`var(--color-text-muted)`), never its value. Only a colour that encodes data says its value, and says why.
10. Text a visitor must read is at least 4.5:1 against every background it can sit on (white, the pale grey, and the teal and grey washes); a field's edge, at least 3:1.
11. Space between components is a multiple of 8px; space inside one, a multiple of 4px, or of 2px on a dense line. Corners are 4px for a control, 8px for a card or dialog, round for a pill or a dot.
12. Anything a visitor taps is at least 44px each way.
13. Motion shows what changed, takes 200ms with plain easing, animates the cards' own heights and never the map, slides the sidebar's new view or day in from the side it comes from, cross-fades one page into the next with the header held still, and is gone under `prefers-reduced-motion: reduce` ([decision 140](decisions/140-a-card-that-opens-grows-in-place-animated-on-the-cards-themselves.md)).

## Typeface and weight

Work Sans, from Orcasound's brand, in three weights:

| Weight | For | Why |
|---|---|---|
| Light 300 | running text: paragraphs, a sighting's comment, descriptions; the page default. On a dark page, not the links in it | The text a visitor reads at length should be the quietest, so labels and headings stand out from it by weight alone. |
| Regular 400 | labels, buttons, form fields' labels, section headings, `<b>` and `<strong>` | One step up from the running text is enough to mark something to act on or to find. |
| Bold 700 | a page's title, or a subject's name heading its view in the sidebar; today on the calendar | Reserved so it means "the one thing on this screen". Bold at text size reads as shouting. |

A component never names a typeface: it inherits Work Sans, or asks for `var(--font-mono)`. The one exception is a label that sits inside the map's container, which sets its own face (Helvetica Neue) for everything in it; it asks for `var(--font-sans)`, which is Work Sans. A button or input doesn't inherit a font by default, so give it `font-family: inherit` (it then takes Regular, the browser's default weight for controls).

## Sizes

| Property | Size | For |
|---|---|---|
| `--fs-h4` | 34px | a page's title |
| `--fs-h5` | 24px | the sidebar's title; a subject's name in the sidebar |
| `--fs-h6` | 20px | a section's heading |
| `--fs-body1` | 16px | prose: the about page, profile pages |
| `--fs-body2` | 14px | a list of records (rule 4); secondary text beside prose; most buttons |
| `--fs-caption` | 12px | attribution, hints, field errors, table headings |
| `--fs-mono` | 13px | times and coordinates (rule 6) |

These are Orcasound's (Material UI's) steps, plus `--fs-mono`. Text set side by side takes the same step: a sighting's count and the time beside it once differed by a pixel, and it showed. If nothing fits, the design is asking for a new step; add it to `src/site.css` with its reason, rather than writing a size in place.

## A list of records is set smaller than prose (rule 4)

The day's sightings are a list a visitor scans, comparing one record with the next, rather than reads. A sighting card is set at `--fs-body2`, its name in Regular and its comment in Light.

Why: scanning wants more records on a screen and each record's heading on one line, so the eye can run down a column. The right-aligned times make the list a timeline. Orcasound's app shows one feed at a time and never needed this. At 16px, Work Sans, about 15% wider than the Mukta it replaced, wrapped "Southern Resident killer whale" in the sidebar; at 14px no heading wraps (223 sightings over five days).

On one heading line, the name, count and standing are one run of text, and the time keeps the line's right edge. When something has to give, the run wraps and the time stays put.

## Small text (rule 5)

Text at `--fs-caption` is Regular. Light's stroke is 0.05em, 0.6px at 12px, which anti-aliasing turns grey; Regular's is 0.08em, about 1px. At 14px and up, words are read by their shape, and Light holds; at 12px, text is read letter by letter (a hint, a number, an error), so it needs the stroke.

The exception is text meant to be passed over, like a sighting card's attribution ("via Orca Network", "Added via Maplify"). Such text has to be quieter than the Light comment above it, and the other ways to quieten it are used up: it is already the smallest size, and a paler grey would take it under 4.5:1 contrast (WCAG AA). So it is Light, in a darker grey (`#475569`, 6.6:1 or better on every card background), and reads as thinner rather than paler. The rule's CSS says "Light at 12px" and why; the test accepts nothing else.

## Values (rule 6)

Times and coordinates are Noto Sans Mono, at `--fs-mono`. Its digits are all one width, so times line up down the list and a coordinate reads as something to copy exactly. Its lowercase letters are 9% taller than Work Sans's, so 13px mono matches 14px Work Sans (both 7px tall).

A count is not mono: "×27" is someone's estimate of what they saw, part of the name, not a value a machine produced. A date written out ("Tue, Oct 20, 2026") is prose, not mono.

## Headings and capitals (rule 7)

Headings are in sentence case. Capitals, letter-spaced 0.08em, are kept for a kicker, the label above a page's title naming what kind of thing the page is ("Species"). Capitals elsewhere are harder to read and compete with the title.

## Links (rule 8)

A link is blue (`#1976d2`). Inside running text, colour alone doesn't mark it: our blue is only 2.7:1 against our body text (`#213547`), and WCAG asks for 3:1 or a cue besides colour. No blue reaches 3:1 against that text while keeping 4.5:1 against white, so the cue is an underline, or the mark:

- **A link to another page of SalishSea.io, in running text,** is underlined, a little below the baseline (`text-underline-offset: 0.15em`): "Biggs T65A5" in a sighting's comment, "Last reported October 27" on a profile.
- **A link that leaves the site** opens a new tab and ends in Material Symbols' "open in new" mark instead of an underline, so the visitor knows they are leaving; it is underlined on hover. In grey secondary text, such as a card's "via Orca Network", it takes the text's grey, turns blue on hover, and the mark alone says it is a link.
- **A link that stands on its own,** where its place says it is a link (the nav, a chip, a heading, a list of names, a button-like "Open the full page →"), has no underline and no mark. Its rule sets `text-decoration: none`.

`linkStyles` in `src/icons.ts` sets the first two for a component; include it, as `src/obs-summary.ts`, `src/obs-panel.ts` and the profile pages' styles do. `src/site.css` sets them for the plain pages, outside any shadow root, and a test keeps its mark the same as `src/icons.ts`'s.

## Colour (rules 9 and 10)

Every colour is a custom property in `src/site.css`, named by its role. A component names the role, so a change of palette is one edit and two shades can't drift apart doing one job; a test fails a component that writes a colour of its own. The palette is Orcasound's where it passes the contrast rule (rule 10), and adjusted where it doesn't:

| Role | Value | Why |
|---|---|---|
| `--color-text` | Orca Black | Most contrast for Light, the thinnest weight. |
| `--color-text-secondary`, `--color-text-muted` | slate `#475569`, `#607086` | Orcasound's only grey, Seal Grey, is 2.8:1 on white: too light for text. The muted grey is the lightest slate that passes on the washes as well as on white. |
| `--color-text-disabled` | `#cbd5e1` | A disabled control is exempt from the contrast rule, and should look unavailable. |
| `--color-primary` | `#1f7893`, Pacific Teal darkened | One colour for everything a visitor can act on: links, buttons, the focus ring, a selection. It is the lightest Pacific Teal that passes 4.5:1 on every background a link sits on, and it is 4.2:1 against black text, so a link reads as one by colour as well as by its underline; white on it, for a button's label, is 5.0:1. Deep Blue, Orcasound's choice for links, is 1.5:1 against black text: a link in it is told apart by nothing but its underline, and a list of names can't show which are links. |
| `--color-primary-hover` | Deep Blue | Darker on hover, as the brand's other blue. |
| `--color-primary-fill`, `-fill-hover`, `--color-on-primary` | `#1f7893`, Deep Blue, white | A filled button or the selected choice in a row, its hover, and the label on either. Apart from `--color-primary` because a colour that reads as a link on a dark page is too bright to fill a button with ([decision 155](decisions/155-the-site-has-dark-colours-that-follow-the-device-with-a-choice-in-the-account-menu.md)). |
| `--color-primary-tint` | `#eff7f7`, Kelp Green at 18% | Behind a selection or a highlighted card. Light enough for teal text on it to pass 4.5:1. |
| `--color-chrome`, `--color-chrome-accent` | Orca Black, Kelp Green | The header and the controls that float over the map; Kelp Green, 12.8:1 on black, marks the current page. Orcasound's own pairing for dark surfaces. |
| `--color-on-chrome` | white | Text and icons on `--color-chrome`. Never `--color-surface`, which is white only by day. |
| `--color-button`, `--color-on-button` | Orca Black, white | The one button a dialog or page asks for, such as Send. Apart from `--color-chrome`, which stays black on a dark page, where a black button would vanish. |
| `--color-border` | black at 12% | Dividers and cards: hairlines, not boxes, as Orcasound has them. |
| `--color-border-strong` | black at 32% | Outlined buttons and chips. Their label shows they are there, so their edge needn't pass 3:1. |
| `--color-border-field` | `#7f8ca0` (3.4:1 on white, 3.0:1 on the form's grey) | An empty field shows nothing but its edge, so its edge is the one border held to 3:1 (WCAG 1.4.11). |
| `--color-error`, `--color-warning`, `--color-success` | `#d81f2b`, `#9f5e22`, `#007f48` | Orcasound's state colours, darkened just enough to pass 4.5:1 as text on every background: as given they are 4.4:1, 2.3:1 and 2.3:1 on white, and a field's error sits on the form's grey. The originals are `--color-error-border` and `--color-warning-border`, for borders, which carry no text. |
| `--color-surface`, `-subtle`, `-tint`, `--color-fill`, `--color-scrim` | white; pale greys; black at 40% | Backgrounds, from the page to a hovered row to the shade behind a dialog. |
| `--color-surface-raised` | white | What stands on the page or floats over it: a card, a menu, a field, a pill. By day a border or shadow sets it apart; on a dark page, where shadows hardly show, it is a step lighter. |

**Each role has a colour for the light page and one for the dark** ([decision 155](decisions/155-the-site-has-dark-colours-that-follow-the-device-with-a-choice-in-the-account-menu.md)), written side by side in [`src/site.css`](../src/site.css) with `light-dark()`; the table gives the light one. A component names the role and never asks which page it is on. The build rewrites `light-dark()` for older browsers only in that file, on `:root`, so it appears nowhere else. One rule elsewhere is allowed, `iframe { color-scheme: light }` in a component that holds Google's sign-in button: the frame is a light page, `src/site.css` can't reach into the component, and without it a browser puts a white box behind the frame in the dark. Both palettes are held to the contrast rules by [`src/style-guide.test.ts`](../src/style-guide.test.ts). What differs in the dark, besides the colours:

- **A link is bright, at least 7:1 on every background.** By day its colour passes 4.5:1 on the page and is still 3:1 against the black text around it. Against near-white text nothing can be both, so in the dark its underline or its mark tells it apart (rule 8).
- **A link in running text is Regular** (`--link-weight`, unset by day). The Light weight's thin strokes blur into a dark page: on an ordinary monitor a 14px link whose colour is 9:1 reached only about 5:1. A link that takes the colour of the text around it, such as an animal's chip, takes its weight too.
- **What stands on the page is lighter than it, not shadowed.** A shadow hardly shows there, so what floats has a hairline round it as well.
- **One's own sightings, and the form, are a little darker than the page,** where by day they are greyer. A lighter wash looked like every other card.
- **Pictures drawn for white paper are helped.** The small maps are dimmed (`--picture-map-shade`), and an organisation's logo gets a white plate (`--logo-plate`).
- **Fade text with a colour, not with `opacity`,** which takes a link below the contrast rule without the test seeing it.
- **The main map is drawn again in other colours.** MapLibre can't read a custom property, so its light and dark colours are two palettes in [`src/map-palette.ts`](../src/map-palette.ts), and `obs-map` changes from one to the other in place, on the basemap's light or dark style. A component that has to know which scheme the page is in, because CSS can't do what it needs, uses `SchemeController` from [`src/theme.ts`](../src/theme.ts).

A page follows the device's setting unless the visitor has chosen Light or Dark in the account menu, which puts the choice on the page's root as `data-theme` and saves it in that browser. Paper is always light. To see the dark page while developing, build the site and use `vite preview`, because the development server doesn't rewrite `light-dark()`.

**Data colours** are not interface colours: the map's symbols for each kind of animal ([decision 029](decisions/029-map-symbology.md)), the maps drawn on profile and species pages, and encodings such as the calendar's activity dots and a profile's presence table. Each is named in [`src/site.css`](../src/site.css) or, for the small maps, which are pictures of the light map, kept in place with a comment saying "data colour" and why. Where an encoding echoes the interface, it takes the interface's teal: the calendar's dots, and the presence table's steps (teal over the page at 15%, 30% and 50%).

Data colours have role names too, such as `--animal-orca` and `--presence-1`, so that they can have a dark value ([decision 155](decisions/155-the-site-has-dark-colours-that-follow-the-device-with-a-choice-in-the-account-menu.md)). Code that makes a sighting's dot carries its kind of animal, never its colour: a page asks `animalColour` in [`src/symbology.ts`](../src/symbology.ts) for the role, and the map, which can't read CSS, looks the kind up in [`src/map-palette.ts`](../src/map-palette.ts). A test checks that the two agree.

A **matriline's reports** are drawn in three data colours by how each reached it ([decision 110](decisions/110-a-matrilines-page-gathers-its-sub-lineages-and-members-reports.md), the `--report-` roles in [`src/site.css`](../src/site.css)): its own in the profile map's blue, a sub-lineage's in a lighter blue of the same hue, and those naming only members in a blue-grey. Directness is ordered, so the colours step down in strength rather than differing in hue: the most direct reads first, and the least direct, which says least about the matriline, is the quietest. They are the same on the page's map and on the main map while the matriline is open in the sidebar, where they replace the species' colour, so a legend beside either map says what each means.

## A track's tie (decision 126)

A track's line is slate at 85%, 2px, with a white casing, and runs through the sightings (in two pieces where a bout between two sightings contradicts the route: a gap is no line, not a thinner one). Where the animals were last heard, not seen, and the last sighting is outside the range of the latest bout (no tie when it is inside), a **tie** (`tie` in the day file, `tie_start` at the track's start) runs on from the last sighting (or, at the track's start, to the first sighting) to the edge of the bout's ring: round dots, 1.75px, the same slate at 60%, no casing and no arrowhead. A hedge must look quieter than a plain mark, and the tie is the line's hedge: it says the animals went somewhere out that way, not that they went there. Round dots, not a dash, because a dash is the edge of a ring on this map (decision 077), and the ring the tie ends at would then seem to continue into it. The tie's colour is the line's, since it belongs to the track, and its strength is lower, since it says less.

**The half-hour ring's label** where the ring is a bout's hearing range grown by how far the animals could have swum since reads "heard here, now within 8 km", in whole kilometres, rounded up so that "within" stays true (6.4 km reads 7): the radius is an estimate good to a kilometre at best, so a decimal would claim more than is known. The outer ring's label stays "in 30min", and a ring round a sighting keeps "now at 6.6km/h" ([decision 126](decisions/126-a-bout-is-an-area-the-animals-were-in-not-a-point-a-tracks-line-runs-to.md)).

## A heading with an organisation's logo ([decision 153](decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md))

An organisation's page ([`src/organization-profile.ts`](../src/organization-profile.ts)) sets the organisation's logo right of its kicker and name, centred on them, 8rem wide and 5.5rem on a phone.

- **The logo is beside the heading, not above it,** so that the name stays the first thing read and the page's words don't start below a picture.
- **It is shown as the organisation draws it,** with no box, border or tint round it: it is their mark, and our colours are not theirs. On a dark page it has a white plate behind it, because a logo is drawn for white paper. Its width and height are written into the page, so nothing moves when it loads.

## A list of an organisation's programs

Each program is its name, linked to the organisation's own page about it, over a line or two in our words. The name is a heading at `--fs-body1` in Regular with no underline, because a linked heading stands on its own (rule 8), and it carries the mark of a link that leaves the site. The text is running text, Light at the body's size. There are no bullets or boxes: the headings mark the entries.

## A list of the names credited

The people who report through an organisation are names alone, in alphabetical order, in as many 11rem columns as fit (two on a phone), at `--fs-body2` because it is a list scanned for a name (rule 4).

- **No counts, no positions, no links.** A number beside a name is a ranking, and a ranking of these names would be led by staff who pass reports on and would reorder on a miscount (decision 153).
- **Some names carry a mark,** an asterisk after the name, with the key above the list so that it is read before the names it explains. A screen reader hears the words the asterisk stands for ("Orca Network staff") in place of it, so the mark is never the only sign.

## A contributor's page ([decision 153](decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md))

A contributor's page ([`src/contributor-profile.ts`](../src/contributor-profile.ts), [`src/contributor-page.ts`](../src/contributor-page.ts)) is set as the other profile pages are. What it adds is below. Nothing on it is finer than a year.

### A table of animals, with how often an individual was named

One row for each animal: its name, a bar, its count of reports, and how many of them name an individual, with that as a share. It is a list scanned for one animal, so it is at `--fs-body2` (rule 4), and the counts, which are people's reports and not a machine's values, are in Work Sans with digits of one width (rule 6).

- **The bar is there to compare rows at a glance, and says nothing the count doesn't,** so it is hidden from a screen reader. Its colour is data: the interface's teal for a species and a lighter step of it for a population, with no key, since a population's row is also indented under its species.
- **A share never rounds to none or to all** ("<1%", "99%"), because "0%" beside a count of 3 reads as a mistake. No individual named is a dash, read aloud as "none".
- **A species' row counts each report once,** and a report of two populations is in both their rows, so those can add up to more than the species'. A note below the table says so.
- **The note says what "Individuals named" counts,** below the table rather than in the heading, because it takes two sentences.
- On a phone the bars give up width so that a name takes two lines at most, and the last heading takes two.

### A list of water regions with their counts

Each region's name, and its count at the line's end in the secondary grey, with a rule between lines, in as many 14rem columns as fit (one on a phone). Every region is named, however few reports are in it (decision 153). It is a list and not a map, because points would gather off the shore where a person watches.

### A contributor's photos

A grid of 4:3 crops with 4px corners, two to a row on a phone, each with a caption at `--fs-caption` in Regular (rule 5): the animal, the year, and the licence, linked to its deed. A haul-out page's strip is small squares with the credit in a tooltip, because its photos illustrate a place; here they are one person's work, and the licence has to be read. A photo entered with all rights reserved says so. Each photo links to its sighting, loads only when scrolled near, and at most twelve are shown, the number a haul-out page shows, with a sentence counting the rest.

### Who can see a page, said above it

Above the page a block says who can see it, with the button that changes that, as [a page's own notices](#a-pages-own-notices) do: a grey edge while only some can see it, the teal edge once anyone with the link can.

- **The words name the people,** "Only you and SalishSea.io's curators can see this page", rather than a state such as "Private".
- **The button says what pressing it does,** "Make this page public" or "Make it private again", and is outlined: it is a choice on offer, not something the page asks for.
- **The line states only what the API has confirmed,** because a page that says it is private and isn't would be the worst thing it could get wrong. It changes once the API has answered, and a failure is said in the block. After a refusal that says nothing changed, it stands. After a failure that doesn't say (a lost answer), the page asks the API again; until it answers, and if it doesn't, the block says so, with no claim about who can see the page and no button.
- **A visitor to a public page sees no block.**

![A contributor's page as its owner sees it while it is private; the person and every figure are invented](images/153-contributor-page-owner-private-1280.png)

![The same page once public, on a phone](images/153-contributor-page-public-390.png)

## A field guide's photos and sizes ([decision 136](decisions/136-an-animals-page-and-a-page-for-each-group.md))

The animals pages show each species by its photos and its length beside where it has been reported. What they add is a captioned photo and a chart; neither is a new kind of type or colour.

- **A photo is 4:3 and cropped to fill its box,** two to a row, four to an entry (two for an animal two photos say all of), so that a species' four photos together are about as tall as the small map beside them and leave no hole under the photos ([`src/field-photo.ts`](../src/field-photo.ts)). iNaturalist's photos come in every shape; a fixed shape keeps a row level, and each photo was picked so that the crop keeps the animal. Its width and height are written into the page, and it loads only when scrolled near, because /whales carries 32 of them. Its corners are 4px (rule 11), the smallest step: a photo is an object on the page, not a container. The small map keeps square corners, as on every profile page.
- **A photo's caption says what it shows, then who took it and under what licence,** at `--fs-caption` in Regular (rule 5): "Hauled out · David Badke, CC BY-SA". The name links the observation and the licence links its deed, as Creative Commons asks of a credit ([docs/rights-policy.md](rights-policy.md)); both leave the site, so they open a new tab and carry the mark (rule 8). What the photo shows comes first, because it is what a reader compares with the water; the credit is in the secondary grey.
- **Lengths are one chart on one scale, with a person on it** ([`src/length-chart.ts`](../src/length-chart.ts)), because what a watcher asks first is "how big was it?", and a harbour porpoise and a harbour seal, or a minke and a killer whale, are told apart partly by size. A row for each sex the table gives, shortest animal first. A species' name is set as a list's (rule 4, `--fs-body2` Light); "female" and "male" at `--fs-caption` in Regular (rule 5); a figure in the secondary grey, not mono, because it is an estimate, not a machine's value (rule 6). The chart is drawn at about its own size, never shrunk to fit, because shrinking it would take its text under 12px (rule 5): where the column is narrower than its 720 units, as on a phone, the page shows a second drawing 360 units wide, each name on a line of its own above its bars and edged in the page's white so the grid's lines don't cross it, and the axis labelled at a coarser step. On a screen narrower still, it scrolls sideways rather than shrink.
- **The bars are data colours** (rule 9): a typical adult in a dark slate and the stretch up to the longest in a light one, so the pair reads as one bar whose end is less certain, and a bar that is all light says only the maximum is known; the person in an orange no animal's bar uses, so it stands out as the thing to compare with. The key under the chart draws the same two swatches and links the table of figures, each with the words of its source.

## Further reading ([decision 137](decisions/137-further-reading-is-a-checked-in-list-of-cards-keyed-by-register-entity.md))

An article or news story elsewhere about an animal is a card ([`src/reading-card.ts`](../src/reading-card.ts)), listed under the animal's photos below a heading, "Further reading", at `--fs-body2` in Regular.

- **The whole card is one link,** so it is one target, 44px tall at least (rule 12), and it opens a new tab (rule 8). The mark goes after the title, not after the card's last line, where it would sit alone below the summary; the card has no underline but its title gains one on hover, with the card's edge turning `--color-primary`.
- **Title, then publisher and month, then a sentence on what it is about.** The title is in `--color-primary` at the body's size, because it is what a reader chooses by. Publisher and month are at `--fs-caption` in Regular in the secondary grey (rule 5), as a photo's credit is: who said it and when, which a reader weighs but doesn't read first. The month, not the day: a reader wants to know whether it is recent, and the day adds nothing to that. The summary is `--fs-body2` Light (rule 4, a list's size), in our words, so every card reads in the site's voice.
- **A card is a bordered box with 8px corners** (rule 11, a card's), because several in a column read as one list only when each has an edge; without one, a summary runs into the next card's title.
- **A thumbnail goes on the card's left when we may show one, and nothing takes its place when we may not.** A grey box or the publisher's logo looks like a picture that failed to load, or like their branding.

## A page's own notices

What a page has to tell the visitor about their own standing, such as whether they are signed in, sits in the page's column as a block with a 4px left edge ([`src/bookmarklet-page.ts`](../src/bookmarklet-page.ts)), at the body's size.

- **The edge and the tint say how it stands:** grey for something still to do, the interface's teal when all is well, the warning colours when something stops the visitor. The words say it as well, so the colour is never the only sign.
- **What to do about it goes inside the block,** below the sentence that asks for it.
- **A button that can't be used yet leaves a dashed outline in its place,** and the outline says what is missing ("Sign in to get your button"), so the steps around it still make sense.

## The share button ([decision 151](decisions/151-the-site-installs-from-a-web-app-manifest-and-every-page-has-a-share-button.md))

Every page's nav ends with a share button, after the search button ([`src/share-button.ts`](../src/share-button.ts)).

- **It is in the nav, and always shown,** because the nav is the one row every page has, and a site opened from a home screen may have no address bar to copy a link from. One header is then true of every device.
- **It looks like the search button:** a 44px target (rule 12) with a 24px outline icon in the header's text colour, dimmed until pointed at, so the two read as one pair.
- **Where the device has a share sheet, a press opens it** with the page's title and address, and the page says nothing: the sheet is the answer, and closing it is a choice that needs no reply.
- **Elsewhere a press copies the address and says "Link copied"** for 1.2 seconds, as long as a sighting card's "Copied!", or "Couldn't copy the link". A press that changed nothing on screen would look broken. If the share sheet itself fails, the button says "Press again to copy the link", and from then on a press copies without the sheet. It doesn't copy on the press the sheet used up, because Safari copies only straight from a press, and the button should do the same in every browser.
- **The note is a box under the button,** anchored to its right edge so it stays on a phone's screen, and laid over the page so the header doesn't move. It is `--fs-caption` in Regular (rule 5), with the 8px corners and shadow of the search popover, and it doesn't animate (rule 13): it appears and goes.

## A field that finds a name ([decision 157](decisions/157-the-observers-location-can-be-typed-as-a-viewing-locations-name.md))

The sighting form's observer location lists viewing locations as a name is typed ([`src/viewing-location-picker.ts`](../src/viewing-location-picker.ts)).

- **It looks and works like the search's results:** white, with the popover's shadow and 8px corners, the marked row in the light teal, and a second line at `--fs-caption` in the muted grey for what tells two names apart. Arrows move, Enter or a tap takes the marked one, Escape closes it. One way to pick a name is enough to learn.
- **It hangs over the fields below** rather than pushing them down, so nothing moves as the list grows and shrinks. It is as wide as the field and the buttons beside it together, because the names are long.
- **The field then holds the value, and the name goes under it** as a hint, because the value is what is saved. Text that can't be used stays where it was typed, with a field error saying what to do.

![The list under the field, and the chosen place named under its coordinates](images/viewing-location-picker.png)

## Space and corners (rules 11 and 12)

Space is written in `rem` (or `px` for a hairline nudge), never named: unlike a colour, a step of space has no role beyond its size, so a name would only hide the number.

- **Between components and sections: multiples of 8px** (`0.5rem`, `1rem`, `1.5rem`, `2rem`, …). Orcasound's grid; a coarse step keeps the rhythm of a page visible.
- **Inside a component: multiples of 4px,** because 8px is too coarse beside 14px text on a 21px line. **2px** is allowed where a dense line needs it or to align something optically: the gaps on a sighting card's heading are 6px, because 8px wraps "Southern Resident killer whale ×27" and 4px crowds it.
- **Corners:** 4px for a control (a button, a field), 8px for a card or a dialog (Orcasound's two), `999px` for a pill (a region button, a chip), `50%` for a dot.
- **Touch targets:** 44px each way at least, by padding or by `min-height`/`min-width`, even where the visible control is smaller (a card's "…" button is 44px around a 20px mark).

The test holds every margin, padding and gap to whole steps of 2px, and every corner to the four above. Values written before the rule, which it lists, are converted when their component is next changed; the list only shrinks. Whether a gap sits between components or inside one, the test can't tell, so the 8px rule is the reviewer's.

## Motion (rule 13)

Three things move. Within a page, a card in the day's list that opens or closes ([decision 139](decisions/139-cards-in-the-days-list-are-short-until-opened.md)). The card that opens grows in place, the card that was open shrinks, and the cards below are pushed along. The cards themselves are animated, with the Web Animations API ([decision 140](decisions/140-a-card-that-opens-grows-in-place-animated-on-the-cards-themselves.md)); the mechanism is in [`src/card-motion.ts`](../src/card-motion.ts). A first version used the browser's view transitions and was dropped because Safari left the page broken after them and their pictures covered the page; decision 140 has the reasons.

The sidebar, when it changes view: into an animal's or group's page or a line of the day in brief, and back out (`salish-gnrf.2`); and the day's list, when the day changes (`salish-gnrf.4`). The new view's content slides in from the side it comes from; the mechanism is in [`src/sidebar-motion.ts`](../src/sidebar-motion.ts).

Between pages, the old page cross-fades into the new one, and the header holds still where both have the same one (`salish-gnrf.3`); the rules are at the end of [`src/site.css`](../src/site.css).

- **Motion shows what changed; it never decorates.** Without it, opening a card makes every card below jump at once, and the eye loses the card it was on. A card's outline pulses after it is selected ([`src/reveal.ts`](../src/reveal.ts)) for the same reason: to say where to look.
- **A move takes 200ms, with the plain `ease` curve.** Both are `--motion-duration` and `--motion-easing` in `src/site.css`, so one place changes them, for the cards and for a change of page; the cards' script reads them when a move starts. Under about 150ms a card seems to jump anyway, and over about 250ms the list feels slow to answer a press, which the visitor does again and again while reading a day. A curve with overshoot or bounce draws attention to itself, not to the change.
- **What moves is the card's height, and the cards below move by layout.** The list notes the height of every card before a change, lets the page draw the change, and animates each card whose height changed by more than a pixel from the old height to the new one, with its overflow clipped while it runs, so a card that opens unrolls and one that closes rolls up. Nothing else is animated, so a card's text keeps its size and the cards below need no animation of their own.
- **A change made while cards are moving starts from where they are.** The height noted is the one drawn at that moment, and the running animations are cut off before the new ones start, so a quick second press does not make a card jump back to where the first press left it.
- **Presses reach their target throughout.** The real cards move inside the list's own scroll box, so nothing covers the page, and nothing draws over the header or the map when a card is partly scrolled out of the list.
- **The map does not move on our account.** MapLibre draws the map and its marks on a canvas and animates its own camera; the page animates nothing on it.
- **Motion is for the sidebar, and it moves only when the visitor made it: a press, Back or Forward.** Anything the visitor didn't ask for (a new report arriving, a refresh of the list, a line of the brief that a link named but the day doesn't have) changes without motion, because the page moves under their eyes while they read.
- **Under `prefers-reduced-motion: reduce` nothing moves, and the result is the same as in a browser without `Element.animate`:** the change happens in one frame. The script asks the question before it starts, and the rest of the page's motion needs the same still form (the pulse in `src/reveal.ts`, the locate button's in `src/obs-map.ts`).
- **A card after it opens scrolls to the middle of the list only once the move has ended,** so the scroll does not fight the unrolling.
- **The sidebar's new view slides in 3rem and fades in: from the right going in, from the left coming back.** Going in is opening an animal's or group's page, or a line of the brief; coming back is closing it, by its own Back button or the browser's. The direction is the point, as in a phone's apps, where going deeper comes from the right. Back and Forward take the way the browser went where it can tell (the Navigation API), so Forward into a page slides in from the right too. The two views share nothing on screen, the list's date picker and the page's Back button standing in the same place, so nothing is held still. Only the new view's content moves, inside the sidebar's box, which clips it; the border and the map stay. Opening or closing a line of the brief keeps the list, so only what changed moves: the brief, whose content is replaced, and the cards new to the list; a card that was there before stays put (Peter, 2026-12-18, after every card slid). The old view is not animated out: it is gone the moment the new one is drawn, and a short slide says the direction without a moment where both are on screen. A change of day or region is a new list, not a move into or out of one, and doesn't slide; leaving an animal's page for a report on another day (its "Last reported") still slides the list back in, because the visitor is coming back out of the page.
- **A new day's list slides in from the side of the day it is on: a later day from the right, an earlier one from the left,** whether the day changed by the arrows, the calendar, a typed date or Back. The date picker above it holds still. It slides when the new day's reports arrive, not when the date changes: until then the old day's whole list stays on screen, brief, cards and detections together, and the map with it. The brief used to go at once, and the old cards jumped up into its place (Peter, 2026-12-18). A new month's reports wait up to 300ms for the month's brief file, so the brief gives its reasons from the start; one that comes later adds them when it does. A day whose reports fail to load shows an empty list under its date, beside the warning, not the last day's list looking whole; the detections arrive on their own, and slide in with the reports if they came first, or appear without moving if they come after. A change of region on the same day doesn't slide, nor does a new day behind an animal's page.
- **The sidebar slides with the Web Animations API, not a view transition,** for the reasons the cards do (decision 140): Safari left the page broken after a same-page view transition, and its pictures cover the map and swallow presses while they run.
- **A change of page fades rather than blanking the screen, and the header doesn't move.** The browser does it, from `@view-transition { navigation: auto; }`, which both pages must carry; every page links `src/site.css`, so every move between the site's pages has it, and a browser without it loads the page as before. The header is the one thing the two pages share, so it is held still: given one name, it is drawn once over the fade. Its name is set from `src/site.css`, not from a component's styles, because Firefox and Safari ignore a name set inside a shadow root: a plain page's nav by its class, a component page's through `::part(site-nav)`.
- **The header holds still only when it is in view on both pages.** Held still, it is moved from where it was to where it is; from a page scrolled down, where it was is above the screen, and it slid down from the top (Peter, 2026-12-18). So a page leaving or arriving with its header out of view, and any move by Back or Forward or to a section of a page (which land wherever the page was scrolled or below its top, and the page shown may not know it when its picture is taken), fades the header with the rest ([`src/page-transitions.ts`](../src/page-transitions.ts)).
- **The header is in the same place on every page but the map.** The plain pages' column is 40rem, a measure for reading, and the animals and profile pages' 44rem; a plain page's header row reaches out to the wider column, so the header holds still from About to a profile instead of sliding 2rem. The map's header is a black bar with the logo and the account menu, unlike the white row elsewhere, so it isn't held still: it fades with the rest of its page. The curators' review has the same bar as the map, and fades too.

## A hydrophone's mark and a stretch's card ([decision 125](decisions/125-a-hydrophones-day-is-one-mark-and-each-stretch-of-its-detections-is-a-card.md))

A hydrophone that heard something that day carries a label on the map, a line for each species, and a card in the day's list for each stretch of detections. Nothing in them is a new kind of type or colour; what they add is how they say a detection is unconfirmed, and one departure.

- **A species is the colour its dot has on the map** ([decision 029](decisions/029-map-symbology.md)), by the taxon group of its scientific name: killer whale near-black, humpback blue, a whale of no species grey. It is a data colour, from the kind that `speciesGroup` gives in [`src/stretches.ts`](../src/stretches.ts).
- **Unconfirmed is outlined, not faded** ([decision 080](decisions/080-a-sighting-is-unconfirmed-until-someone-else-agrees.md)). A line's dot, and a detection's tick in the strip, is white inside and edged in the species' colour when nobody has confirmed it, and filled when someone has. A line with no confirmed detection is drawn so as a whole, and its text stays at full strength: unconfirmed detections are what moderators should go and check, so they must not look less important.
- **A label is one line for each species, and the whole label is one button.** A line gives the species, its ecotypes where the detections name any ("Killer whale: Southern Resident, Bigg's?", a person's confirmed answer plainly, a detector's unanswered claim hedged with a question mark, as on the card) and the times of its latest stretch, the times in a column of their own, so they start at the same place on every line. It says nothing of earlier stretches or of how many detections are unconfirmed; the card has both. A line with no confirmed detection keeps its hollow dot. On the current day the head adds "heard 2 min ago". Pressing the label opens the card of the stretch heard most recently there. Why one button: a row to touch for each species would be 44px tall (rule 12), and three of them would cover the map they label, so the label is one target of that size or more, and the list is where one picks among stretches. Labels show from zoom 13 (MapLibre's), and a label that would lie over a report's dot or a track's label is hidden: the reports are what the map is for, and the hydrophone's icon still opens the card. At zoom 11.5 a label of about 300px covered the water between Orcasound Lab and Andrews Bay, 1.5 km apart, and the sightings in it (Peter, 2026-12-02). Below zoom 13 a hydrophone that heard something carries a badge on its icon's top-right corner instead: a white pill with a dot for each species, as the label's lines are drawn, hollow where none is confirmed. Without it nothing said a hydrophone had heard anything until the label showed (Peter, 2026-12-02). The badge is drawn by the map, under the reports' layers, so it gives way to a report's label as the basemap's names do, and on a busy stretch of water it can be hidden; pressing it opens the card as the label does.
- **The type is the page's, not the map's.** The label sits inside MapLibre's container, which sets its own face (Helvetica Neue) and which the label would inherit, so it asks for `var(--font-sans)`, Work Sans (rule 1). It is set as a sighting's card is: the species and the hydrophone's name in Regular at `--fs-body2` (rule 4, the label is a list of records; rule 2), a time in mono at `--fs-mono` in the muted grey and the card's Light (rule 6), "heard…" at `--fs-caption` in Regular (rule 5). The names the map itself draws on a track ("Biggs / Seen 4× over 4h") are glyphs from the basemap's files, Noto Sans at 10px, which no stylesheet can set and the scale has no step for; HTML text can't go below the caption's 12px (rule 5), so the label is not made to match their size, only their white box.
- **A card's type is a sighting card's** ([`src/obs-summary.ts`](../src/obs-summary.ts)): the name in Regular at body2, the time in mono at `--fs-mono` muted, its secondary lines (the hydrophone, the counts) in the secondary grey, its chips at body2, and the timeline's captions (row names, "which hears the same water", the key) in Regular at caption (rule 5). The axis' times are values, so they are mono at `--fs-mono` (rule 6).
- **The card's timeline covers the stretch's own time**, not the day: the stretch with a tenth of its length either side, and at least ten minutes in all, so a stretch of one detection can still be read. The axis is labelled on Washington's clock, named once in the column beside it ("Times in PST"), at the smallest step (a minute up to a day) whose labels fit the track as measured on screen: four at most, counted, and eight pixels or more between one and the next (a label is 39px of 13px mono, set against the track's edge where centred it would leave it), so a narrow card has longer steps than a wide one. A row for each taxon, and on it a bar for each detection, 6px wide and 16px tall so a burst of calls reads as a block: solid in the species' colour when someone has confirmed it, white inside and edged in the colour when nobody has (outlined, not faded). Unconfirmed bars are drawn in two layers, every bar's edge first and then every bar's white interior, inset by the edge's 1px, over them, so that overlapping bars merge into one outlined block rather than stacking their edges into something that looks solid. The solid bars are drawn over all of them. A label at either end of the axis is set to stay inside the card. The stretch itself is shaded in the interface's teal, and the detections of a hydrophone that hears the same water are drawn beneath on the same axis. On an open card a press on a bar opens Orcasound's recording there. Bars 6px wide that overlap can't each be a 44px target (rule 12), so one link lies over the rows and goes to the nearest bar within 22px of the pointer, naming its time on hover; a press with no bar that near does nothing. The card names no bouts. Its key is drawn from the same classes the timeline uses ([`src/stretch-card.ts`](../src/stretch-card.ts)).

## Now ([decision 146](decisions/146-the-sidebar-opens-with-what-is-happening-now.md))

On the current day a list headed "Now" stands above the day in brief ([`src/now-list-element.ts`](../src/now-list-element.ts)). Its lines are the brief's, from the same styles (`lineStyles`), so the two read as one page.

- **How sure we are is in words, under the name,** where the brief gives its reason: "likely still there" or "may still be there", in Regular at caption, in the secondary grey. Nothing is said by colour alone.
- **How many are listening follows on the same line,** "may still be there · 16 listening", in the same type: a fact about the hydrophone, with no colour or mark of its own, since a crowd is not evidence of whales (decision 146). Where the line's place is where the whales were seen, it names the hydrophone: "16 listening at Orcasound Lab".
- **"Heard 5 min ago" is not a time of day,** so it is in Work Sans at caption, muted, as on a hydrophone's label (rule 6), not in mono.
- **It takes no room when nothing is happening, and it doesn't move** (rule 13): lines come, change and go with the clock, which is nothing the visitor pressed.

## The shade on the water ([decision 148](decisions/148-the-map-shades-the-water-where-whales-likely-are-fading-as-they-spread.md))

On today's map, the water is shaded where each group in the "Now" list may be, from the forecasts file ([`src/shade.ts`](../src/shade.ts)). For now the "now" and "in 30min" rings are drawn as well.

- **Red on the water, and only the water.** It is a data colour. The shade lies over the depth bands and under the basemap's tidal flats and land, so the coast stays crisp whatever the size of the forecast's cells, the flats keep their own colour (red over their tan made a rust-coloured rim round every shore), and the isobaths, tracks and labels stay readable above it.
- **Stronger where the chance per square kilometre is higher,** not by which share of the chance a place falls in, so that a group reported some time ago is paler than one just reported. Where two shades overlap the stronger is drawn, not their sum, because two lines are often the same animals.
- **It fades to nothing at its edge,** with no line around it, and the map smooths between the cells: a line would claim a boundary the forecast doesn't have.
- **It shows the list's groups and goes as they go,** weakening over a line's last minutes, so that the map and the list can't disagree and nothing blinks out. A link to a past moment has none, because the file says where groups may be now.
- **The colour, the greatest opacity (0.55), the curve (the square root of the value over the file's "full") and the ten-minute fade are first values,** waiting on pictures of real days. They are named constants in [`src/shade.ts`](../src/shade.ts).

## The day in brief ([decision 138](decisions/138-the-sidebar-opens-with-the-day-in-brief.md))

The day's sidebar opens with a few lines that say what happened, above the cards ([`src/day-brief-element.ts`](../src/day-brief-element.ts)). Nothing in it is a new kind of type or colour: a line is set as a card's heading is, and the rest as running text.

- **A line is one button, set as a card's heading** ([`src/obs-summary.ts`](../src/obs-summary.ts)): the dot in its taxon's colour, outlined where the newest report is unconfirmed ([decision 080](decisions/080-a-sighting-is-unconfirmed-until-someone-else-agrees.md)); the name in Regular at `--fs-body2` (rule 4); its place in the secondary grey; and the time of its newest report in mono at `--fs-mono`, muted (rule 6), on the name's first line. A reason ("the first in 54 days") sits under the name in Regular at caption (rule 5), in the secondary grey. A line is 44px tall or more (rule 12), with a rule between lines as between cards.
- **The animals counted in a sentence are links in running text**: underlined, in the interface's teal (rule 8), in the secondary grey sentence at `--fs-body2` Light. Each is a target the height of the line it sits on, which is what running text allows.
- **A line pressed narrows the list below it**, and the brief shows only the way back and the line's name. "‹ Back to the day" is set as a subject's way back is: teal, at `--fs-body2`, 44px tall. The line's name is at `--fs-body1`, as the brief's heading. Pressing a line moves focus to the way back, and going back moves it to the line again, since each press replaces the button pressed.

## A curator's working table and map ([decision 152](decisions/152-the-review-of-a-day-is-a-page-of-the-site-and-an-approval-keeps-the-report-as-approved.md))

The review of a day ([`src/review-page.ts`](../src/review-page.ts), [`src/review-table.ts`](../src/review-table.ts), [`src/review-map.ts`](../src/review-map.ts)) is a tool for comparing many records at once, used on a computer. The general rules it follows where the rest of the site's pages don't go:

- **A page for comparing records fills the window, and only its records scroll.** The column headings and each group's heading stay at the top while their rows pass, and the map stays beside them (62% and 38% of the width; below 60rem, one above the other), because a curator reads a report against the map and against the reports round it. The site's other pages are a column to read down.
- **Where records are compared field by field, they are a table,** as Orca Network's staff keep a day's reports in a spreadsheet, at a list's size (rule 4). A field's own note (where a time came from, what kind of place) goes under it at `--fs-caption` in Regular (rule 5).
- **One highlight: the selected record.** Its row is tinted, and the map marks its point and area and draws the line into it thicker, so the curator can see which line “Since the one before” measures. Pointing at a row only tints that row, as a table does, and marks nothing on the map. The earlier report is not marked as well: it is almost always the row below, which the track line and “from 11:50” already name, and a second tint left two rows looking chosen.
- **A colour that tells groups or speeds apart is never the only sign.** A group has a heading and its own stretch of the track line; reports that fit none are under “Not in a group yet” at the end; a speed beyond what the join rule allows is dashed, red and said in words. Both sets are data colours (rule 9) and share no hue, so a line's colour is never read as a group's: speeds run from blue through amber and orange to a dashed red and are only ever lines; groups are green, purple, pink, brown and olive.
- **A curator's decision is made in the selected record, and says who made it.** The buttons and the note are a row under the selected one, each button 44px tall (rule 12) with its key beside its name, and a button that can't be used is disabled with the reason written below. A column of the table holds each report's state, with who last changed it and when; it is always there, so another curator's change alters its words and moves no row. A decision shows as saving until the API answers. A change refused because another curator got there first says so in the row and in a notice laid over the page, which stays until closed, since a decision has already moved the selection on. Approved is in the interface's teal and the other states in the secondary grey, and every state is a word, so colour is never the only sign. “Only waiting” leaves out the reports decided when it was turned on and those the curator decides after, never one that another curator's change would take away.
- **A corrected value shows in its cell, and says it is corrected.** For the place, the panel has a “change…” menu of the places read and “No place”, each with its kind, town and role; “Put it back” appears once there is a correction. A corrected place says “corrected” in every row, selected or not, and the map and “Since the one before” follow it. A point is moved after pressing “Move it on the map”, which stays pressed until the next drag of the point or click on the map (mouse or touch), Escape or a second press, so that an ordinary drag still pans and a press can't move a report by accident; holding Option (Alt) is the shortcut. While it can be moved, the cursor over the point says so. A moved point asks why in a menu that starts unset, outlined and said in words in the error colour, and the report can't be approved until it is answered: no reason is assumed. A move not yet saved is said in the row and the Decision column, with the buttons to save or discard it.
- **Corrections are made in a panel under the selected record, not in its cells.** A cell is too narrow for a group's name or a typed time, and a field in it widens a column as a row is selected. The panel has Time (with an “about” box), Animals, Group and Place, each under its label, each with its own “Put it back”, beside the decision's buttons and note; the cells keep showing the values, saying what was read (“was 9:01”, “was Facebook's rough time”, “moved from” the group it was in). A time is typed as 24-hour text (or with am or pm), since a browser's time field follows the computer's locale and the table doesn't. A time or the animals are saved on Enter or on leaving the field and its buttons, never at each keystroke; a value that can't be read is refused and said so, and stays to be put right. No reason is asked: only a moved point needs one.
- **A row moves only for its own curator's saved change.** A saved time moves the row to its place in time order, and a saved move takes it to the group chosen, or to one of its own; the selected row is kept in view. A correction that would have changed which group a report joins moves nothing until the day is opened again ([decision 159](decisions/159-the-review-of-a-day-groups-reports-by-the-join-rule-and-a-move-names-reports.md)). A time or a group another curator corrects shows in the row where it stands (“moved to … by …”), with no line joining it to rows it isn't measured from, and takes its place when the day is next opened or its new reports are shown.
- **Nothing moves under the curator** (rule 13): new reports wait behind a bar until pressed, the map jumps rather than flies, is fitted to the day once, and after that moves only when another report is selected.
- **The selected report is in the address** (`?d=` and `r=`), so a reload or a link opens the day on it, scrolled into view. The address is replaced rather than added to, so Back doesn't step through reports, and it carries no words a member wrote. A report that only a later reading brings is selected without scrolling or moving the map.
- **A tool explains itself in a guide beside the date,** “How this page works”: a popover, closed until pressed and laid over the table and map, so that nothing moves. It says in a few short sections what the page shows, how to read a row, what selecting does and which keys work, in the words of the person using it. Focus moves into it when it opens and back to its button when it closes; Esc, its Close button or a press outside closes it. Something is added to it when it starts to work, not before.
- **It has the map page's header,** the black bar with the lockup, the site's nav (no page marked, because the review isn't in it) and the account button ([`src/site-header.ts`](../src/site-header.ts)). It signs in and out from the account menu, as the map does, so a signed-out curator is told to press that button; the menu's line under “Sign in with Google” is the page's own. On either page, once “Sign in with Google” has been pressed the menu has Google's own button where the row was, because Google may show no prompt and not say so (it hides it for hours once someone has closed it). The menu opens by itself only when Google says it showed none. Keys pressed in the menu decide nothing. The review's own row, with the day's title, date, filter, guide and counts, is under the bar.
- **A curator picks a size from a menu, not by dragging a circle.** The “Area” menu in the selected report's place panel offers 0.5, 1.5, 3 and 5 km, with the place's own size where it is another, and the row says what it was (“area widened to 5 km · was 3.7 km”). A ferry route has no menu, being drawn as its line. Between two Facebook reports, only area a curator added is forgiven in judging the speed: what they set beyond the place's own, or a moved point's area where they set it wider than 1.5 km. So widening a place can bring a speed within reason, and narrowing one excuses nothing.
- **It is light or dark as the rest of the site is** ([decision 155](decisions/155-the-site-has-dark-colours-that-follow-the-device-with-a-choice-in-the-account-menu.md)). The group and speed colours, and the ring round the selected report, have a role each in [`src/site.css`](../src/site.css), which the table and the key use, and the same values in [`src/review-palette.ts`](../src/review-palette.ts) for the map, which can't read CSS. Changing the choice redraws the map on the other basemap without moving it.
- **Its two views are tabs under the site's header,** “Curate” and “ONCG Posts” (posts in the Orca Network Community Group), marked as the navigation marks the page you are on. They are links, so each has its own address (`?view=posts`) and opens in a new tab as any link does. A plain press switches inside the page, as a day in the list of posts does: the header, the tabs and the row under them stay where they are, nothing fades, and Curate keeps its map, its selection and its place in the table. A load of a new page cross-faded one view over the other.
- **A guess says it is one, and on what.** A report whose own words don't settle its group is listed in the likeliest, and says under its place what put it there (“in this group by when it was posted”). Its Group menu starts at “Likely …”, which can't be chosen, so that confirming a guess is a choice the curator makes.
- **What a record was taken from is a press away, not all round it.** Selecting a report shows the whole Facebook thread it is from in its panel, each other report in it linked to its row and saying which group that is in. What a post held that became no report is folded at the end of the page, by post.
- **What can't be done yet isn't offered, and the page says what a change does.** A report already published has the same fields as any other, but no Approve or Withhold, since the map would go on showing it ([decision 160](decisions/160-curators-correct-published-reports-in-the-review-before-they-can-withhold-one.md)). Its panel says that it is published and that changes don't reach the map yet. Its Decision cell is blank until someone changes something, then says “published”, who and when, and, where it is published differently since, which part. A decision whose report has left the day is folded at the end of the page, not dropped.
- **A record links to where it came from.** A Facebook report's “Facebook” opens its comment or reply there, or for a line of a post, the post, and the post's name under it opens the post. Both leave the site, so they open a new tab and carry the mark (rule 8), and a press on one selects nothing.
- **A list says in words what it can't know, and counts nothing as left to do.** The ONCG Posts tab ([`src/review-posts.ts`](../src/review-posts.ts)) lists every post sent, by day, with a link to it on Facebook, when it was last sent and by whom. Its status column says in plain text whether the post was sent after its day ended. No count of posts to send again heads the list, since thousands of the group's posts will never be sent. Days with no post, and numbers skipped among a day's groups, are listed too, as “may not have been sent”: the site hears only of the posts people send, so it can't say that one exists.

![The review's header before and after it took the site's](images/review-header.png)

![The review in the light, with a report selected](images/review-light.png)

![The same in the dark](images/review-dark.png)

![The account menu open on the review](images/review-account-menu.png)

![The account menu after “Sign in with Google” was pressed, with Google’s button in place of the row](images/review-sign-in.png)

![The same on a light page](images/review-sign-in-light.png)

![The ONCG Posts tab in the dark](images/review-posts-dark.png)

![Switching tabs, before and after it happened inside the page](images/review-tabs.png)

![The review of an invented day](images/review-day.png)

![A report selected: its area on the map, the line into it drawn thicker, and its Facebook thread in its panel](images/review-selected.png)

![Decisions on the invented day: one report withheld, and the selected one only likely in its group, with its buttons and note](images/review-decisions.png)

The pictures of a refused change, of moving a point and of the “Area” menu were taken when each post headed a group of its own.

![A change refused because another curator decided first](images/review-conflict.png)

![The guide, open over the table and map](images/review-guide.png)

![The selected report's “change…” menu, drawn open in place: the places read and “No place”](images/review-place-menu.png)

![A point dragged by hand: the row says it is corrected and asks why it moved](images/review-place-moved.png)

![“Move it on the map” pressed, waiting for a drag or a click](images/review-place-armed.png)

![The panel under the selected report: time, animals, group and place, with a corrected time saying what was read](images/review-fields.png)

![A report moved to another group, listed there and saying where it was moved from](images/review-moved-group.png)

![What each post held that is in no group, folded at the end of the page](images/review-left-out.png)

![A published report corrected, above it one published differently since a curator's note](images/review-published.png)

![A decision whose report is no longer published, folded at the end of the page](images/review-unpublished.png)

![The ONCG Posts tab, with invented posts, and the second group and three days with no post](images/review-posts.png)

![The selected report's place panel, with its area widened from the “Area” menu and the row saying what it was](images/review-area.png)
