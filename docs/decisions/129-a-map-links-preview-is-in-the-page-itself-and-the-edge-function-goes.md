# 129 — A map link's preview is in the page itself, for everyone, and the edge function goes

**Status:** accepted; built (step 3 detached the edge function on 2026-12-02, step 4 deleted it) · **Decided:** 2026-12-01, by Peter · **Work:** bd `salish-2ljo` · **Amends:** [002](002-static-spa-edge-architecture.md) (Lambda@Edge for what crawlers see), [020](020-map-preview-cards.md) (who names a card's URL), [026](026-branded-fallback-preview-image.md) (who serves the brand card's tags on the map page) · **Relates:** [061](061-ingest-and-derivation-move-into-the-build.md) (the Fly app serves the site), [057](057-profile-pages-are-prerendered.md) (profile pages carry their own tags)

## Context

A link to the map can name a sighting (`?o=`) or a day (`?d=`), and the view it was shared from (`x`, `y`, `z`). The page is one static file, so its Open Graph tags are the same for every link. Since decision 002 a Lambda@Edge function has stood in front of every page request and, when one of twelve listed preview crawlers asks for the map page, answered with a small page of tags for that sighting or day. Everyone else gets the static page.

That made sense when the site was files in a bucket with no server. Since decision 061 the site is served by the Fly app, which has the build's files on its own disk. Peter agreed on 2026-10-12 to retire the function (`salish-2ljo`): it has a five-second hard limit with a fail-open path, a wait for edge replication before the smoke tests, and cleanup failures on deploys that change it.

Measured on 2026-12-01, over seven days:

- The function ran about 127,000 times, once for each request under CloudFront's default behaviour.
- The map page was asked for 34,500 times, 29,319 of them with a sighting in the address. Of those, 62 came from the listed preview crawlers. 21,356 came from other bots (an SEO crawler, search engines, AI crawlers) and 7,901 from user agents that look like browsers at about as many addresses, the pattern of scrapers. By the site's own count of human page views, people loaded the map 1,306 times, 793 with a sighting or a day in the address.
- CloudFront's default behaviour uses the managed CachingOptimized policy, which drops the query string, so the Fly app never sees `o` or `d`. Pages are sent `Cache-Control: no-cache`, so each page load already costs the Fly app a conditional request.
- On the dev distribution, CloudFront applied the default root object before matching a behaviour: a behaviour for `/index.html` answered `/` and `/index.html` with any query, and a behaviour for `/` matched nothing.

## Decision

**The Fly app writes a map link's tags into the map page, and everyone gets the same page.** A crawler reads the tags from the real page; a browser ignores them and starts the map. Nothing tests a request's user agent, so a crawler that is on no list gets a preview too, and people and crawlers are no longer answered differently.

**A preview handler on the Fly machine answers the map page when its address names a sighting or a day.** It returns the built `index.html` with its generic tags replaced: for `?o=`, the sighting's title ("Killer whale · November 29, 2026"), description ("4 Killer whales · 15:28 PST · Puget Sound, off Wing Point") and image (an open-licensed photo of the animal, else its map card, as decision 020 has it); for `?d=`, the day's. It reads the id index, the aliases and the day files from the build's export directory on local disk, and asks the write API on the same machine for a sighting saved since the last build. A sighting it cannot find gets the generic tags. The wording lives where it can use the site's own code for times and places, so a preview and a card on the site cannot say different things.

**It is its own process, and the static page is the fallback.** The handler has its own restart loop, as the write API has, and starts before the maintenance branch. It is not part of the redirect server, whose exit stops the machine. Caddy sends it the map page only when the query has `o` or `d`, with a short timeout, and serves the static page when the handler is down, slow or wrong. A plain `/` never reaches it.

**CloudFront gets a behaviour for `/index.html` that forwards `o`, `d`, `x`, `y` and `z` and keys its cache on them.** That behaviour serves the map page at `/` as well. No other path's cache key changes. It keeps the default behaviour's compression, minimum TTL and response headers.

**The view stays in the key** (Peter, 2026-12-01): a preview's card is framed on the view the sharer had, "to capture what the sharer wanted to convey". The cost, accepted, is that nearly every address of the map is its own cache entry and a full response from the handler, where today it is one entry and a `304`.

**Sighting links are not indexed; day links and the plain map are** (Peter, 2026-12-01). The page for `?o=` carries a robots `noindex`. Crawlers already walk these links by the thousand, and with real titles each would otherwise be offered to search engines as a page of its own, some 64,000 of them. The species and profile pages are what search should find. The tag goes in the page, not in `robots.txt`: a crawler barred there never reads the page, and that would also stop the preview crawlers that honour it. Preview crawlers ignore `noindex`.

**The steps, each its own deploy:**

1. The handler and the Caddy route. CloudFront still drops the query, so nothing reaches the handler through salishsea.io; it is checked on the Fly app's own address. Acceptance: with the handler killed, and with it sleeping past the timeout, a link with `?o=` or `?d=` still answers `200` with the static page.
2. The CloudFront behaviour. The edge function stays attached to it, so listed crawlers are still answered at the edge; everyone else gets the page with real tags. This is the step where people's traffic moves. Before the next step, measure the handler's latency while a read-path build runs, since CPU is what runs short on the machine.
3. Detach the edge function. The smoke tests ask for a link as anyone would and stop waiting for edge replication, and one of them asks for a link with a query, since Fly's health check asks only for a plain `/`.
4. A day or more later, once CloudFront has removed the replicas: delete the function's code and its build step from the repo, and by hand the us-east-1 stack (`cdk deploy --all` never deletes a stack that has left the app), the function's retained versions, and the log group of the same name in each region that served a request.

Reverts work only in the reverse order of the steps.

## Consequences

- Previews depend on the Fly machine, where today they depend on Lambda. A preview asked for while the handler is down gets the generic card, not an error.
- The handler answers about 30,000 loads a week at today's traffic, about three a minute, nearly all crawlers. Peaks are not measured.
- The listed crawlers now receive the page's scripts. One of them has run scripts before (`src/sentry.ts`), so some crawler noise in Sentry is expected.
- The response for a link is no longer the precompressed static file: the handler compresses it, and gives it a validator so a revalidation can answer `304`.
- The card renderer stays a Lambda. Each card needs an image library, about 18 tile fetches and a second of CPU, it ran 74 times in the same week, and on the Fly machine a burst of them would compete with the build. Whether production needs AWS compute at all is a separate question.
- A count of one reads "1 Harbour seals" in today's wording, which moves with the wording and is fixed there.

## Rejected

- **A CloudFront Function that spots crawlers and sends them to a preview path on Fly.** Lighter than Lambda@Edge, but it keeps the list of crawlers and code at the edge, and a CloudFront Function cannot make network calls, so Fly does the work either way.
- **A page per sighting and per day, prerendered by the build, that links point at.** No code on the request path. But people share what is in the address bar, which is `/?o=…`, so the site's addresses would have to become paths, breaking the URL conventions and every link already shared, for about 64,000 more files.
- **A tag fragment per sighting written by the build and included by Caddy's templates.** No Node process on the request path, at about the same count of files, and a sighting saved seconds ago would have no preview until the next build.
- **Keying the cache on the sighting and the day only.** One cache entry per sighting or day and far fewer requests to the handler, at the cost of the card's framing on the shared view, which Peter kept.
- **Keeping the function.** Its one real advantage is that previews would not depend on the Fly machine's CPU. It runs 127,000 times a week to answer 62 sighting links.
