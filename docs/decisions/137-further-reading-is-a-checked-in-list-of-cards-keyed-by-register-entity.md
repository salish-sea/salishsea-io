# 137 — Further reading is a checked-in list of articles and news, keyed by register entity, each shown as a card with a summary in our words

**Status:** accepted; built on the animals pages · **Decided:** 2026-12-16 · **Context:** bd `salish-majj`, [GH #1025](https://github.com/salish-sea/salishsea-io/issues/1025) · **Builds on:** [136](136-an-animals-page-and-a-page-for-each-group.md) (the animals pages)

## Context

The PSEMP Marine Mammal Work Group publishes its species accounts and profiles as articles in the Encyclopedia of Puget Sound. The animals pages linked only each species' page there, which often doesn't link the articles. Scott asked for them in #1025. The pages will later list news about the animals as well, and news is often about a pod or one whale, so it belongs on the profile pages too.

Peter asked for links more inviting than a list of titles. Each article page has a description and, all but one, a lead photo. The work group's articles are CC BY-NC-SA, but each photo is credited to its photographer and states no licence. The encyclopedia has no default image to fall back on: its only site-wide pictures are a favicon and a wordmark.

## Decision

- **One list, `data/reading.json`, for every page about an animal.** Each item names the register entities it is about (a species, an ecotype, a population, an individual), its title, its address, who published it, the day it was published where the page says, and a summary. Keyed by entity, not nested in the field guide, so a profile page can read the same list, and a news story about J pod can name J pod. The animals pages are the first to show it.
- **Each item is a card under the animal's photos, headed "Further reading":** its title, then who published it and the month, then the summary ([`src/reading-card.ts`](../../src/reading-card.ts); the pattern is in [the style guide](../style-guide.md#further-reading-decision-137)). Newest first, so news will lead when it comes; an item with no date last.
- **The summary is a sentence of our own,** not the page's description. It copies nothing, so it needs no one's licence, keeps the site's voice and spelling, and reads the same for an article and a news story.
- **No thumbnail yet, and no stand-in when there isn't one.** A lead photo is shown only once we may show it: for the encyclopedia's photos, with the work group's permission. A card without a photo takes the full width; a placeholder or the publisher's logo would look like a missing picture, or like their branding.
- **The species' encyclopedia page stays a link beside its name,** where it was: it is a page about the species, not an article.

## Rejected

- **A list of the articles' titles under the encyclopedia link,** the first version: correct, but a column of long titles in the name column's 11rem said nothing about what each was.
- **Quoting the page's own description.** Allowed for the work group's CC BY-NC-SA articles with their attribution, but the SeaDoc Society's profile and the Science Review chapter state no licence, and a news site's description is its own.
- **Fetching each page's preview tags at build time.** Half of the encyclopedia's articles have a broken `og:image`, and a build that fetches other sites can fail for reasons that aren't ours; a checked-in item is reviewed once.
