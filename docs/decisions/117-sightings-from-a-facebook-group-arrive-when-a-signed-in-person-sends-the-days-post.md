# 117 — Sightings from a Facebook group arrive when a signed-in person sends the day's post

**Status:** accepted · **Amended by:** [130](130-the-demo-grows-into-the-place-orca-networks-staff-record-sightings.md) (the demo, where sends are read, grows into Orca Network's tool rather than retiring) · **Decided:** 2026-11-12, by Peter, after a prototype in Chrome and Firefox · **Amended:** 2026-11-15, a day has a post for each group of animals, not one post (bd `salish-i1a.3.11`); 2026-11-16, who may send and how long a send's HTML is kept, under *Settled since* (bd `salish-i1a.3.3`); 2026-12-22, the store keeps every comment, shown to nobody, and collecting posts doesn't wait for curation, under *Settled since* (bd `salish-i1a.3.5`), and what the bookmarklet people install does (bd `salish-i1a.3.8`) · **Work:** bd `salish-i1a.3` (the build-out is `salish-i1a.3.3` to `.9`; the prototype was `salish-i1a.3.1`) · **Relates to:** [007](007-community-uptake-strategy.md) (partnership-first; see below), [004](004-rights-and-licensing.md) and the [rights policy](../rights-policy.md), [105](105-the-build-and-the-browser-read-sighting-text-with-one-reader.md) (one reader of sighting text)

## Context

Orca Network's Community Group on Facebook is where much of the region's whale watching is reported first. ~~Each day has one post, which the group's staff start with the day's first report and edit as reports come in.~~ Each day has a post for each group of animals being followed: the group's staff start one with the first report of a group and edit it as reports come in. Its title gives the date and the animals, numbered when several groups are out, as in *Tuesday, November 10th - GROUP TWO ORCAS (Possession Sound)*, and baleen whales share one post, *Baleen whale post for today*; the ecotype goes into the title once it is known. On 8–15 November 2026 a day had up to five such posts. (Amended 2026-11-15: the prototype saw one post, and the demo's sends of 8–15 November showed one for each group.) Observers report sightings as comments on the post for the animals they saw, as in this one from 2026-11-12: *T137s currently westbound here 11:50* (Orca Behavior Institute). Staff copy sightings by hand into the Cascadia Web Map, which feeds Acartia, and so most of them reach SalishSea.io through Maplify, after a delay that depends on when someone has time to copy them.

Any way of reading the group sooner has to meet two conditions. It must not add copying work for the group's staff, whose time goes to running the group. And it must be quick, because some uses of a sighting need it minutes after it is posted, not hours.

What doesn't work:

- **Meta's API.** Meta removed the Groups API, its permissions and the ability of a group's admins to install apps on 2024-04-22 ([Graph API v19.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0/)). No app can read a group, even with its owner's blessing. The Meta Content Library API covers public groups only, for vetted academic researchers working in a sandbox Meta controls, so it can't feed a public site.
- **Scraping.** A program that reads the group logs in as a member and reloads it every few minutes, which is how Facebook recognises a robot. Accounts get challenged or suspended, and when Facebook changes its markup a scraper returns nothing rather than failing, so a gap looks like a quiet day. Meta's terms forbid automated collection by a logged-in member.
- **Facebook's notifications.** They announce new posts, not comments on a post, and the sightings are comments. Facebook doesn't promise one for every post either.

What the group tells its members matters for what we may take. Its About page discloses that reports shared there may go into Orca Network's Whale Sighting Reports, be shared with researchers and appear on Orca Network's website and social media. Photos and videos are shared with Orca Network for a listed set of its own uses, with credit, and for "any other uses we would ask your permission". Orca Network already publishes observers' names with their reports.

## Decision

**A person who is reading the group, and is signed in to SalishSea.io with an approved account, sends one of the day's posts with a bookmarklet** (amended 2026-11-15; it was ~~the day's post~~). One click sends the whole post as it is on their screen: its own text and every comment loaded on the page. SalishSea.io reads the sightings from it. Sending again later sends the post again, and SalishSea.io keeps what is new.

**The senders are Orca Network's staff, or people it names.** Then each send is Orca Network sharing its sighting reports with us, as it already does through the Cascadia Web Map, which is what the group's disclosure tells members to expect. We don't read the group on our own account.

**We take the text, never the photos or videos.** The group's media permissions cover Orca Network's own uses and leave others to the photographer's permission.

**An observer is credited by name, as Orca Network credits them.** The commenter's name goes into the map and into the archive's `recordedBy`.

**The bookmarklet sends only the post, never the whole page.** The page around it carries the sender's chats, notifications and friends.

**The post travels in the address of a window the bookmarklet opens on salishsea.io.** The bookmarklet compresses the post's HTML with gzip, encodes it in base64url, and opens that window with the result after `#`. Browsers never send that part of an address to a server. The window reads it, clears it from the address, and sends the post to the write API with the sender's own session. The post of 2026-11-12, 395 KB of HTML, became 54 KB of text, well within the address limits of Chrome and Firefox. Two other ways failed in the prototype:

- *A form submitted from Facebook's page* arrived as a `GET` with no data: Facebook's page turned the form into a plain page load.
- *`postMessage` to the window* worked in Chrome. Firefox opened a bookmarklet's window with no link back to the Facebook tab (`window.opener` was null), so the message had nowhere to go.

Facebook's Content Security Policy doesn't allow a page to `fetch` from any other site, so the bookmarklet can't send the post straight to the write API.

**SalishSea.io reads the HTML, not the bookmarklet.** The code in a bookmark stays as it was when it was saved, while Facebook changes its markup often. Parsing on our side means a fix reaches everyone at once. The prototype found what the reading relies on today: each comment is an element with `role="article"` and an `aria-label` such as *Comment by … 2 hours ago* or *Reply by … to …'s comment*; each carries a `comment_id`, and a reply carries the `reply_comment_id` of the comment it answers; the post's own text is the text outside every comment. When the reading finds nothing, it fails loudly instead of reporting a quiet day.

**Comments are known by `comment_id`, and the post's lines by their text.** The post is edited during the day, so each send compares its lines with the ones already seen: a line whose text is new is a new line, with the time of the send that first carried it; a line that has been reworded counts as new, and the old wording as gone. Lines with no letters or digits (the group uses a lone `.` as a spacer) are ignored, and two lines with the same text in one post are told apart by their order.

**Before sending, the bookmarklet loads the comments Facebook has hidden, and the window says when some are still missing.** It clicks *View more comments* and *View N replies* until none are left. ~~It can't set the comment sort, so~~ It also chooses *All comments* when Facebook is showing only the most relevant or the newest (amended 2026-12-22). That may fail when Facebook changes its menu, so the window still warns when the sort is not *All comments*, which hides some comments, and when collapsed threads remain. A send that misses a comment doesn't lose it for good: the next complete send carries it, with the time Facebook gives it.

**Desktop Chrome and Firefox only.** Bookmarklets don't run in Facebook's app and are awkward in mobile browsers. The prototype worked in Chrome, and in Firefox 159 with uBlock Origin.

## Relationship to 007

Decision 007 rejected bridging Facebook in both directions, because that leaves the real-time coordination of sightings inside Facebook. This decision reads from Facebook in one direction, and it does accept that the coordination stays there for now. It also delivers 007's first offer to Orca Network, the end of their staff's hand copying from Facebook into a report form, if their staff use it. 007's aim, coordination on SalishSea.io itself, is unchanged.

## Not decided

- **Orca Network's agreement.** The footing above holds only if Orca Network agrees to send its reports this way, and on terms like Acartia's CC-BY. That is agreed outside the tracker; the rights policy records the result (bd `salish-i1a.3.9`).
- **How a sighting that arrives from Facebook and again through Maplify is shown once** (bd `salish-i1a.3.7`).

## Settled since

*Added 2026-11-16, with the write API's endpoint (bd `salish-i1a.3.3`).* These were open above.

- **Which accounts may send.** A contributor marked `facebook_sender` in the store, granted by hand on the machine ([runbook](../runbook/read-path-build.md#the-write-api)). The mark is its own: `editor` may change anyone's sightings, and [decision 120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md)'s curators need not be senders.
- **How long the raw HTML is kept.** A week for a send that was read, and a month for one that couldn't be, since that is the send a fixed reader is for; never more than 200 MB in all. It is kept as gzipped files on the volume, not in the store. A busy post is 700 KB, and the build makes a temporary copy of the whole store every five minutes, from which its snapshot takes only the columns it names, while Litestream keeps its pages for 30 days. The files also hold what the store never needs: ~~comments from members who report nothing, and~~ the sender's own name in Facebook's page around the post. (Amended 2026-12-22: the store does keep those comments; see below.)
- **What the sender learns.** The window is told at once whether the post could be read. A post that can't be read is refused with a reason, and the first such send in a day files an issue through the feedback notifier, since every send will fail until the reader is fixed. A page that isn't one post, such as the group's feed, is refused without an issue: that is the sender's mistake, not Facebook's.
- **Whose clock dates a comment.** Facebook's *2 hours ago* counts back from when the bookmarklet took the post, by the sender's clock. A send whose time is more than ten minutes from when it arrives, by a delay or a clock that far out, is refused, and the sender sends it again, rather than dating every comment from a moment we can't trust.

*Added 2026-12-22, by Peter.*

- **Collecting posts, curating them and showing them on the site are separate, and collecting comes first.** The bookmarklet's page (bd `salish-i1a.3.8`) had been waiting for the review of a day (bd `salish-i1a.3.17`), because nothing sent would show until a curator approved it. It no longer waits. Once salishsea.io takes the posts and keeps what they say, the demo that takes them today can be switched off, and with it the server it runs on, Maderas (bd `salish-i1a.3.31`). Nothing about [120](120-curators-review-a-days-reports-from-every-source-and-facebook-points-wait-for-them.md)'s wait changes: a point read from Facebook still shows only once a curator approves it.
- **The bookmarklet's page is `salishsea.io/bookmarklet`, and that address can't change,** because it is written into every bookmark people install, and an installed bookmark can't be updated. For the same reason the code people install is a file of its own (`src/send-post.bookmarklet.js`), shipped as it is written, and what it sends carries a version number. When a fix needs a new bookmark, the window tells whoever sends with an older one that it is out of date, and links to the page (`OLDEST_GOOD_BUTTON` in `src/bookmarklet.ts`, bd `salish-i1a.3.36`), so people replace it only when it matters. A fix to how a post is read, stored or answered needs no new bookmark. Before a new bookmark reaches the page, Peter tries it on real posts from a private one: the first two passed on made-up pages and failed on Facebook's. The page is in no menu and asks search engines to leave it out. Only an account that may send gets the button; anyone else is told whom to ask.
- **Sending takes two clicks.** Opening the comments can take a minute or more, and a browser lets a page open a window only within a few seconds of a click, so the bookmarklet shows a box on the post, and a second click there sends it. If that click comes more than five minutes later, it takes the post again, so that the send isn't refused for its age.
- **The bookmarklet runs only on an open post,** and says so on the group's feed, so the feed never leaves Facebook. A post opened from the feed is a dialog with the feed still behind it, though the address is the post's own. The first bookmarklet, which only Peter installed, took that feed when the post had no comments (bd `salish-i1a.3.33`). It now takes the dialog, ~~and the server refuses a feed~~ and the server refuses a page that is marked as a feed or holds two posts (amended the same day: on the live page the feed behind a post had neither sign, so keeping it out is the bookmarklet's job). Facebook also keeps dialogs that show nothing, some with a comment in them, and marks the feed behind a post as hidden rather than as a feed, so the bookmarklet looks only at what is on the screen: the second one took an empty dialog for the post, and waited on it.
- **A long post's comments load only as they come into view.** The first live sends showed it: one carried 19 comments of a post that Facebook said had 80, and was taken for complete (bd `salish-i1a.3.34`). The bookmarklet now scrolls to Facebook's *Loading…* placeholders until none is left, and the server counts any that remain as hidden comments, so the window says that the send is not all of the post. With that, the same post arrived with 79 comments. Facebook's own count can be higher than what it shows: another post says 39 comments, but opening every thread by hand gives 28. So a count below Facebook's doesn't by itself mean that a send missed something. The demo's bookmarklet doesn't scroll, so its long posts may be short of comments as well.
- **The window says how much was new, and never shows what was read.** It keeps the post while its sender signs in, and sends it then without another click.
- **The store keeps every comment of a sent post, including those that report nothing, as long as none of them is visible to any user or published.** A comment that reports nothing can still say what another one means, and a better reader needs the whole thread. Every wording of an edited comment is kept too, so an observer who edits an earlier report into a later one doesn't erase the first. So no response of the write API returns the comments, and the build's snapshot, everything in which can be published, doesn't take them. What a curator sees of them is settled with the review of a day. A sighting reported in a comment reaches the build as the report a curator approved, never as the thread it came from (bd `salish-i1a.3.6`), on terms that bd `salish-i1a.3.9` records.

## Rejected

- **A browser extension.** It isn't bound by Facebook's CSP, can update itself, and could send new comments without a click. It costs more to build and install, and needs a store listing or a side-loaded package. Kept as the next step if the bookmarklet stops working.
- **A script running in a group admin's own browser that forwards posts by itself.** That is automated collection under Meta's terms, and it runs only while that browser is open.
- **Asking the group's staff to send sightings to us as well as to the Cascadia Web Map.** It doubles their copying.
- **Sending the whole page.** It carries the sender's private messages.
- **Reading the group on our own account,** with anyone of ours clicking the bookmarklet. The group's disclosure tells members their reports go to Orca Network and onward through it, not to others who read the group.

## Consequences

- The write API gains an endpoint for sent posts, open only to approved accounts (bd `salish-i1a.3.3`), and salishsea.io gains a page that offers the bookmarklet and the window it opens (bd `salish-i1a.3.8`).
- The build derives occurrences from the post's lines and comments with the same reader of sighting text as Maplify reports (105), under a new collection of kind `facebook_group` (bd `salish-i1a.3.6`).
- How soon a sighting arrives depends on how often someone sends the post. A complete send carries everything on the post, so it picks up whatever earlier sends missed; an incomplete one says so.
- When Facebook changes its markup, sightings from the group stop until the reading is fixed. The failure is loud, and old sends can be read again.
