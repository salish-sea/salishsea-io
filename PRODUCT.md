# SalishSea.io — Product

## What This Is

SalishSea.io is a whale sighting platform for the Salish Sea serving two distinct audiences: **sighters** who want to share observations in the moment, and **researchers** (often the same people in a different mode) who want a reliable, comprehensive historical record of marine mammal observations. The app presents an interactive map of dated sightings, lets authenticated users log observations with photos and location, and links observations into travel segments by species.

**Core value:** the most convenient place to share and discover whale sightings in the Salish Sea — combining real-time community reporting with curated, authoritative marine mammal data.

**Mission:** a place for people who live in the region to connect, deepen their understanding of the ecology, and fight to protect it.

## Audiences

- **Sighters** want speed and convenience in the field. The primary uptake persona is the **shore regular**: mission-driven, lives on the water, already in the Orca Network Facebook orbit. We are deliberately not optimizing first for newcomers, tourists, or operators. See [docs/strategy/community-uptake.md](docs/strategy/community-uptake.md).
- **Researchers / data consumers** want completeness, reliability, and downloadability — served by the nightly DarwinCore Archive export with correct attribution.

## Requirements

### Validated

- User can log a whale sighting with species, location, time, and photos
- User can view an interactive map of sightings for a selected date
- User can sign in with Google to submit and edit sightings
- App preserves map position, selected date, and focused occurrence in URL (`d`, `x/y/z`, `o`)
- User can edit their own sightings
- User can copy a shareable link to a specific occurrence; following it sets date and map view from the occurrence — v1.0
- Shared links generate rich previews in RCS, Facebook, Bluesky — v1.0
- Partner organization names in occurrence body text auto-link to their websites — v1.1
- Visitors can search, from any page, for a whale, matriline, population, haul-out site or map region by designation or nickname, and go to its page or an animal's most recent sighting; or for a hydrophone or one of the Salish Sea's places the map labels, such as a bay, a point, an island or a town, and go to it on the map ([decision 071](docs/decisions/071-a-search-field-in-the-nav.md))
- Data consumers can download occurrences as a nightly-regenerated DwC-A + GeoParquet sidecar with sha256 verification — v1.2
- Exported records are correctly attributed under the SalishSea.io aggregator pattern via the provider/collection/organization/contributor provenance graph — v1.3
- An organisation that backs a collection has a page about it: who it is, its programs, how its reports reach us, and the people credited on 100 or more of them, without counts. Orca Network's is built and nothing on the site links to it yet ([decision 153](docs/decisions/153-a-contributors-page-says-which-animals-and-photos-never-which-days-and-stays-private-until-they-publish-it.md))
- A person with a sighting entered here has a page about it: the animals they reported and for which their reports name individuals, a count for each year and water region, and their photos, nothing finer than a year. Only they and curators can see it until they make it public. Nothing on the site links to it yet (decision 153)

### Active (near-term)

Tracked as bd issues; the durable statements:

- Emit `coordinateUncertaintyInMeters` on occurrence records (GBIF validator flagged absence, 2026-06-19). Our own sightings carry it, and Maplify's records carry a value we state ourselves, by who placed the point (1,500 m for a collection's staff; by the point's position for the public's phones), labelled as our estimate in `georeferenceProtocol` and `georeferenceRemarks` ([decision 124](docs/decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md), `data/README.md`)
- Enrich `eml.xml` resource contacts (GBIF `RESOURCE_CONTACTS_MISSING_OR_INCOMPLETE`; re-check after Phase 13 fix)
- Populate contributor ORCIDs for the 28 native contributors. The `contributors.orcid` column shipped in v1.3; the `recordedByID` emit did not, despite an earlier version of this line saying so, and landed later as occurrence column 26. Sourced from iNaturalist where a contributor has linked an ORCID there, and curated by hand otherwise — the two contributor records are not yet linked, so that sourcing is a curation practice rather than machinery

### Future directions (unscheduled)

- **Community uptake** — the biggest open product direction. Partnership-first with Orca Network; blocked on discovery conversations, not engineering. See [docs/strategy/community-uptake.md](docs/strategy/community-uptake.md) and [decision 007](docs/decisions/007-community-uptake-strategy.md).
- **Whale information for ship crews, with the Marine Exchange of Puget Sound.** The Marine Exchange wants whales as a layer in PortLink, its shared picture of vessel traffic, so that ships can avoid them; Orca Network gathers the sightings and SalishSea.io makes them usable on a ship's bridge. What a ship needs is our best judgement of where whales may meet vessels in the next half hour or so, not the reports behind it ([decision 103](docs/decisions/103-what-a-port-needs-is-where-whales-may-be-next.md), amending [086](docs/decisions/086-what-we-know-now-is-a-file-to-poll.md)); so it needs reports quickly ([decision 120](docs/decisions/120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md)) and where in a channel the animals are, not only which channel (bd `salish-i1a.3.13`).
- Sighter sees contextual data enriching their sighting (nearby historical sightings, salmon runs, tides, individual-whale biography)
- Sightings from Facebook community groups surfaced on the platform (cold-start / lock-in mitigation). Arrival is decided ([decision 117](docs/decisions/117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md)); the production version also needs a way to **review a day's data**: curators (Orca Network's staff, Scott Veirs, others named later) see a day from every source on a map and a timeline with implied speeds, approve or withhold points, and correct what was read from text. A point read from Facebook waits for a curator until the reading has proved itself ([decision 120](docs/decisions/120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md), bd `salish-i1a.3.17`). The demo grows into the place Orca Network's staff record sightings, replacing their spreadsheet and, when they are ready, their entries on the Cascadia Web Map: a reading replaces the hand-placed point and staff adjust it, several people work in it at once, and it shows how each report was read so a person can correct it. Peter and Claude use it first, then the staff, perhaps later the public ([decision 130](docs/decisions/130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md)). Collecting posts on salishsea.io comes first and doesn't wait for that tool; what is collected is shown to nobody until then.
- Comprehensive catalog of individual Salish Sea cetaceans; occurrence records carry `organismID`; registration with GBIF/OBIS
- **Computer-vision individual identification via Flukebook** (Wildbook) — automatically match a photographed sighting to known individuals, turning every photo into a candidate identification. A strategic differentiator; builds on the individuals catalog and identification model.
- Inbound ingest of in-region GBIF records (mirror-image of SRC-01; must not re-import our own contributions)
- **Our own basemap** — [salish-sea/basemap](https://github.com/salish-sea/basemap), built from open data and served from tiles.salishsea.io in place of Esri's; it covers the killer whale range and keeps the depth shading that made Esri's ocean basemap the choice ([decision 068](docs/decisions/068-the-map-stays-on-openlayers.md), [074](docs/decisions/074-the-basemap-is-its-own-project-and-the-cards-draw-on-it.md)). The map page draws on it, and the profile pages' maps, the ecotype page's small maps and the preview cards are stitched from its image tiles.
- **Editors can split and link travel segments.** No rule computed from sightings can get segments right every time: groups join up and split all day, individuals wander off, and what people on the water have worked out is often written in a narrative (a Facebook thread) rather than in any one sighting. Named identities make the computed segments better but don't settle membership. An edit is stored as a claim that two sightings are, or are not, the same animals, and segments stay derived ([decision 062](docs/decisions/062-segment-edits-are-claims-about-sightings.md)).
- **A first measure of how far each hydrophone hears, by species and call.** With sightings placed well enough to trust apart from the hydrophones (decisions [124](docs/decisions/124-reports-are-placed-by-simple-readings-that-curators-correct-and-measured-before-any-modelling.md) and [130](docs/decisions/130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md)), each hydrophone's record can be set beside the sightings near it: those it detected and those it didn't, while it was recording, to show how the chance of hearing animals falls with distance. Whether the animals were calling is unknown for most sightings, so the first measure is of hearing given the hydrophone and the animals' presence, not of hearing a call. Today's hearing ranges are our estimate, except at two hydrophones where the distance of the whales seen while it was hearing them set it ([077](docs/decisions/077-a-ring-shows-where-the-animal-may-have-been.md)); none is by species or call.

### Out of Scope

- **Native mobile app** — web-first; mobile web is sufficient for in-the-moment sighting
- **Real-time push notifications** — not needed for current use cases; for machines too, until a named subscriber asks. What we know now is a file to poll ([decision 086](docs/decisions/086-what-we-know-now-is-a-file-to-poll.md))
- **Marine species outside the PSEMP Marine Mammal Working Group scope** — no fish, seabirds, or invertebrates are ingested, mapped or archived. Taxonomic scope is Salish Sea marine mammals (cetaceans, pinnipeds, mustelids), all of which are already ingested via iNaturalist. The animals page describes the fish Southern Residents eat, with photos, as context for the whales; it shows no reports of them ([decision 136](docs/decisions/136-an-animals-page-and-a-page-for-each-group.md)).

## Constraints

- **Stack:** Lit + Vite + TypeScript — no framework changes planned
- **Backend:** none hosted by others: a small write API and SQLite store on the Fly machine for what people submit, with Google Sign-In verified there; photos in S3; everything else built from its sources by the read-path build (decisions 059, 065). Supabase was retired in October 2026 (bd `salish-9uu`).
- **Deployment:** the site is served by a Fly app behind CloudFront since 2026-10-03 (decision 061): static files written every five minutes by the read-path build on that machine, deployed by hand; AWS CDK infra for CloudFront and the card renderer, deployed by GitHub Actions on push to `main`; map-link previews are written by a handler on the Fly machine (decision 129), and the only server-side code on AWS is the card renderer, a regional Lambda
- **Auth:** Google Sign-In only
- **Spatial scope:** killer whales across their full range — Acartia's boundaries, central California to northern BC, which is where the Southern Residents go — and every other species only in the Salish Sea and the Strait of Juan de Fuca. Southern Residents cannot be told from other killer whales at ingest, so the rule is the species ([decision 036](docs/decisions/036-ingest-scope-killer-whales-range-wide.md)). Applied to Maplify and, since 2026-09-18, to iNaturalist, whose mirror was 63% out of scope — mostly Californian sea lions and elephant seals ([decision 044](docs/decisions/044-inat-ingest-scope.md)). HappyWhale ingest is off.
- **Taxonomic scope:** that of PSEMP's Marine Mammal Working Group (Puget Sound Ecosystem Monitoring Program) — Salish Sea marine mammals broadly (cetaceans, pinnipeds, mustelids). All are ingested via iNaturalist today (taxa Cetacea / Phocoidea / Lutrinae). PSEMP defines the *boundary*; we do not ingest PSEMP's own datasets. See decisions [009](docs/decisions/009-taxonomic-scope-marine-mammals.md) and [027](docs/decisions/027-marine-mammal-scope-whale-centric-identity.md).
- **Whale-centric positioning, marine-mammal record:** statements about what the data contains are marine-mammal-wide and must be true; statements about what the product is for stay whale-forward. The deep investment — individual catalogs, matrilines, ecotypes, photo-ID — is cetacean by design ([decision 027](docs/decisions/027-marine-mammal-scope-whale-centric-identity.md)).

## Decisions

Product and technical decisions, with rationale and rejected alternatives, live in [docs/decisions/](docs/decisions/). Rights and licensing policy: [docs/rights-policy.md](docs/rights-policy.md). Data provenance model: [docs/data-provenance.md](docs/data-provenance.md).

## History

- **v1.0 Link Shareability** — shipped 2026-04-17
- **v1.1 Partner Org Links** — shipped 2026-04-18
- **v1.2 Export to DarwinCore Archive** — shipped 2026-06-18
- **v1.3 Providers, Collections & Contributors** — shipped 2026-06-24

Engineering lessons from these milestones: [docs/engineering-lessons.md](docs/engineering-lessons.md).
