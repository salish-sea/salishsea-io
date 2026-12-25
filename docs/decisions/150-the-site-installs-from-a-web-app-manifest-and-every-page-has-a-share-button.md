# 150 — The site installs to a home screen from a web app manifest, and every page has a share button

**Status:** accepted · **Decided:** 2026-12-25 · **Work:** bd `salish-tgg5`

## Context

Peter added the site to his phone's home screen and found two faults.

- **The name was cut off.** No page gave a name for the home screen, so the phone offered the page's title, "Salish Sea — Whale & Orca Sightings Map". A phone shows about twelve characters under an icon.
- **The icon opened on the day it was added.** On load the map page writes the day into its address (`?d=2026-12-25`), and a map move adds `x`, `y` and `z`, so that a link copied from the address bar is a permalink to that day and view. With nothing naming another address, the phone saved that one, and the icon would have shown that day's sightings for ever.

A web app manifest fixes both: it names the site and the address an icon opens. It also says how an installed site is displayed, and that choice bears on sharing. People pass the site's links around, mostly by copying the address. An installed site shown without an address bar leaves a visitor no way to get the link to the day, the map view or the animal's page in front of them. The one control the site had for it was "Copy link" in a sighting card's menu.

## Decision

**Every page links one manifest, `/manifest.webmanifest`.** A page's home-screen name and start address then don't depend on which page the visitor was on when they added the icon. The manifest says:

- **`name` and `short_name`: "SalishSea.io"**, the name the pages already give as `og:site_name`. It is twelve characters. Each page also carries it as `apple-mobile-web-app-title`, which is where iOS looks first.
- **`start_url: "/"`**, so the icon opens the map on the current day, and **`id: "/"`**, the installed site's identity, so that a later change of start address doesn't make a phone treat it as a different app.
- **`display: "minimal-ui"`.** On Android the site installs in a window of its own with a slim bar that still shows the address and offers the browser's share menu. iOS doesn't know this value; from iOS 26 it opens a home-screen site without an address bar whatever the manifest says.
- **Icons at 192 and 512 pixels, and a 512 pixel maskable one,** all made from the diamond icon by [`scripts/branding/build-icons.sh`](../../scripts/branding/build-icons.sh). Android takes its icon from the manifest, not from `apple-touch-icon.png`. A phone that crops icons to a circle crops a maskable icon, so that one keeps the diamond inside the middle four fifths and fills the rest.
- **`theme_color`: the header's black; `background_color`: the page's white.** Android colours the installed window's bar with the first and shows the second while the page loads.

**The site's nav has a share button on every page, after the search button.** The nav is the one row every page has ([`src/site-nav.ts`](../../src/site-nav.ts)), and a profile page is as likely to be shared as the map. Pressing it hands the page's address and title to the device's own share sheet where the browser has one (`navigator.share`). Elsewhere it copies the address and says "Link copied". The address is the page's own at that moment, so on the map it carries the day, the view and whatever is selected, as the address bar would.

The button is always shown, not only where the address bar is missing. One header is then true of every device, the control can be found and tested in an ordinary tab, and a visible button asks for the thing we want people to do.

## Not included

- **Shortcuts** (Android's long-press menu): each needs an address that opens its screen, and the sighting form has none.
- **A share target** (the site in Android's share sheet): the Facebook app shares only a link, and what we need from a post is its comments, which [the bookmarklet](117-sightings-from-a-facebook-group-arrive-when-a-signed-in-person-sends-the-days-post.md) reads from the page. Receiving a shared photo into the sighting form would need a service worker.
- **A service worker.** Chrome installs a site without one, and a map of today's sightings has little to show offline.

## Rejected

- **`display: "standalone"`:** no address bar anywhere, for a site whose links are its main way of spreading. One thing would force it later: on iOS, web push reaches only a site opened from the home screen without the browser around it, which the manifest asks for with `standalone`. Push is out of scope today ([PRODUCT.md](../../PRODUCT.md)); if alerts on iPhones are ever wanted, this choice is revisited, and the share button is already there.
- **`display: "browser"`,** the default: the icon would be a shortcut that opens a browser tab. It keeps the address bar on Android, as `minimal-ui` does, without the window of its own, and it changes nothing on iOS.
- **Showing the share button only in an installed site** (`@media (display-mode: standalone)`): it keeps the header as it was for most visitors, at the cost of a control that almost nobody developing or reviewing the site would ever see.
- **A share button on the map alone,** as a map control: the profile and animals pages would have none.
- **No longer writing the day into the address,** so that the saved address was `/`: it would undo the permalink the address bar gives, and the name would still be wrong.
