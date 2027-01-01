# 158 — Every page lays the store's sightings of the day over the day file, and asks again every two seconds

**Status:** accepted; built · **Decided:** 2026-12-31, by Peter (the three-second bar, and that it is met by another route than the build); the design follows from it · **Work:** bd `salish-2sea` · **Amends:** [065](065-the-store-and-write-api.md) (a save is now seen by everyone at once), [056](056-the-logged-out-read-path-is-built-as-static-files.md) and [086](086-what-we-know-now-is-a-file-to-poll.md) (the manifest is no longer the only way a page learns of a change) · **Relies on:** [141](141-the-map-page-keeps-day-files-in-memory-and-checks-them-after-each-build.md) (the day's file is read from memory)

## Context

The bar for a command posted to an API is that it takes effect within three seconds. A save, an edit or a delete was seen at once by its author, whose page laid the author's own sightings over the built files ([065](065-the-store-and-write-api.md)). Everyone else waited for the build that the save wakes, about 10 seconds to the day file and 13.5 to the manifest (measured 2026-12-29), and then for their page's once-a-minute look at the manifest. Most of the build's time is spent by the build tool between its steps, and shortening that means changing how it decides what to rebuild, which is not being done now. Peter agreed that the bar is met if every visitor's page shows the save within three seconds, with the built files following later.

## Decision

**Each sighting in the store has a revision**, a number that changes whenever the sighting does. The database raises it by trigger, so that no writer can forget to, including a change to its photos alone. It is drawn from one counter for the whole store, so a number never comes back, even for a sighting deleted and saved again under the same id. The counter is also kept no lower than the time in milliseconds, so that a store restored from its replica doesn't hand out numbers that published files already carry. The API's public shape of a sighting carries it, and the build copies it into the sighting's row of the day file. Rows from other sources have none.

**`GET /api/sightings?day=YYYY-MM-DD` answers anyone with the store's sightings of one Pacific day**, each in the public shape with its revision. It has the build's one condition, that a sighting has a contributor, and the build's day ([`pacific-day.ts`](../../scripts/read-path/pacific-day.ts)). [A test](../../scripts/read-path/day-read.test.ts) takes sightings around midnight, and around both changes of the clocks, through the snapshot, the derivation and the day files, and compares each day's file with this read.

**Every page, signed in or not, lays that read over the day it shows** ([`overlayStore`](../../src/write-api.ts)). It keeps the file's row where the revisions match, which has what only the build works out. It takes the store's row where they differ, or the file has no such row, or the file's row has no revision. It removes a sighting of the file that the read doesn't list, because it has been deleted or moved to another day. This compares the two as they stand, so it does not matter in which order the files, the manifest and the answers reach a page, or what a cache held.

**A visible tab asks every two seconds**, and at once when it comes back into view, and again after the visitor's own save or delete. A hidden tab doesn't ask. A failure says nothing and leaves the last answer in place, since every deploy takes the API away for some seconds. The list is redrawn only when the answer changes what it shows. A signed-in tab waits for the answer before it draws a day, as it waited for its own sightings before; a signed-out tab draws the file at once and amends it.

The build is as it was, and still runs after each save.

## Rejected

- **A table of numbered changes in the store, with the manifest naming the number the built files include.** A page would apply the changes after that number. It needs a new table written with every change and a new field in the manifest, and it is right only while the files, the manifest and the changes reach a page in the order they assume. Comparing revisions needs neither. Such a table waits for something that needs the order of everything users wrote.
- **A hosted log service (s2.dev) to carry the changes.** The order of changes would still be the store's to decide, and the service cannot delete a single record.
- **Caching the read at CloudFront.** It would add a second or more of delay to a bar of three, and needs a new cache behaviour.
- **Server-sent events, or a request the server holds until the day changes.** Either would cost far fewer requests than a timer. Both need the server to know who is waiting and to let them go at a deploy. They stay open: the read is the same, so only when the page asks would change.

## Not done

- **Calendar counts wait for the build.**
- **A sighting shown from the store is the API's approximation** until its build lands: it lacks its place name, its landmark, its behaviour and its place in a track, beyond the segment and links its file row had.
- **Any future way to withhold a sighting** (a takedown, a curator's hiding, an unpublished draft) must apply to this read as well as to the build. A condition in the build alone would leave the sighting on every open page.
- **A report from another source** still arrives with the build and the manifest.

## Consequences

- Each visible tab asks the API for one day every two seconds, about 1,800 requests an hour, through CloudFront to the Fly machine. The work per request is one day's rows and their photos. It has not been measured under load.
- The first build after the deploy rewrites the days that hold a sighting reported here. Until it does, a page replaces those file rows with the store's, and so shows them without place names for that while. If the build at boot reads the store before the API has added the revision, the next build adds it.
- The signed-in contributor's read of their own sightings stays only for "My last observation".
