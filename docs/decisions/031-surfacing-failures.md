# 031 — Failures reach the user through one toast, and Sentry through the same call

**Status:** accepted · **Decided:** 2026-08-28 · bd `salish-i7v`

## Context

The app had no way of telling anyone that something had failed. Three call sites had each
made their own arrangement, and all three amounted to silence:

- `receiveIdToken` reported sign-in failures to Sentry and rethrew — visible to us, invisible
  to the person clicking a Log in button that appeared to do nothing ([030](030-google-signin-nonce.md)).
- `obs-summary`'s delete handler logged to the console behind a standing
  `TODO: surface to user via a toast/state property`.
- `fetchOccurrences` let a failed query reject into a `console.error`, or in several callers
  into nothing at all. An empty sighting list is indistinguishable from a quiet day on the
  water, so a failed load silently misrepresents the data.

The precipitating case is worth stating plainly, because it is the argument for coupling the
two halves. Decision 030 was a bug that reached *neither* audience: Supabase returns auth
failures in the result rather than throwing, the Supabase Sentry integration only wraps
PostgREST, and the `{error}` was discarded. Nothing was reported and nothing was shown, for
weeks, until someone mentioned in passing that they could not sign in.

## Decision

**One toast, owned by `<salish-sea>`.** [`error-toast.ts`](../../src/error-toast.ts) hangs from
the top-right of the content area, directly under the Log in button and over the top of the
sightings panel — the two places a person is when an action of theirs fails. It is positioned
against `main` rather than the page, so it clears the header without anyone hardcoding the
header's height, and it stays out of the layout, so nothing reflows when a failure appears.
The newest failure replaces the current one rather than stacking: a pile of toasts over the map
is worse than the latest fact about what is broken.

It first went bottom-left, over open water, which is the calmest place to put it and the wrong
one. Feedback that far from the control that produced it is feedback nobody reads: the Log in
button is in the opposite corner, and a person who clicks it and sees nothing change has
already concluded the button is broken before their eye reaches the message.

**One call reports to both audiences.** [`reportError(source, message, {cause, persist})`](../../src/report-error.ts)
captures to Sentry *and* dispatches a `report-error` event that bubbles composed to
`<salish-sea>`. Telling the user and telling ourselves are one action because the failure that
motivated this reached neither, and two calls are two chances to do half the job. Anything in
the tree can call it; nothing in between has to relay it.

**Two lifetimes, one flag.** A failed action clears itself after 8s. A `persist` failure stays
until dismissed, for a condition that is still true after the toast would have gone — sightings
that never loaded is the case that forced the distinction.

![The toast over the map](../images/031-error-toast.png)

![The toast in detail](../images/031-error-toast-detail.png)

| Token | Value | Role |
|---|---|---|
| Surface | `rgb(8, 13, 38)` | The header's navy, so a failure reads as chrome rather than map content |
| Accent | `rgb(229, 115, 115)` | Left rule and ⚠ glyph; the only colour this pattern introduces |
| Anchor | top `1rem`, right `1rem` of `main` | Under the Log in button; clear of `user-location-control` (top-left) and the feedback button (bottom-right) |

## Rejected alternatives

**A status line in the header.** No new layout, no timers, nothing floating over the map.
Rejected on width: the header already carries the lockup, the about link and the Log in button,
and on a phone there is no room left for a sentence worth reading. A message truncated to
"Couldn't s…" is worse than the console.

**A bespoke message at each call site.** What the code was already drifting toward, and what
`sighting-form`'s inline `output.error` still does for validation — correctly, because a field
error belongs beside its field. Rejected for failures of *actions*, which have no natural place
on screen and would have produced three unrelated treatments of the same idea.

**Letting `reportError` do only the user-facing half.** Tidier separation, and it would have
left the Sentry call at each site where someone can forget it. The coupling is the point.

**Stale failures stay quiet.** A failed occurrence load reports only if its date and region
still match what is on screen, the same guard `receiveOccurrences` applies to a successful one
and for the same reason — a slow request for the day you just left must not speak for the day
you are looking at. Without it, a late failure would claim a current, complete list was
incomplete.

## Follow-through — 2026-08-30 (bd `salish-rot`)

The pattern above landed at three call sites and left the rest of the app as it found it.
`salish-rot` brought the remainder onto it, and settled one thing the original decision did
not have to:

**A confirmed delete removes the row; the broadcast only reconciles.** Deleting a sighting used
to remove nothing locally — the row left the list when the `occurrences_changed` realtime
broadcast came back and re-fetched. That makes a websocket the mechanism by which a button
works, so a dropped or missed broadcast leaves a sighting on screen that the server deleted,
and nothing on screen says so. `obs-summary` now announces `sighting-deleted` once the server
has confirmed it; `<salish-sea>` drops the row and re-fetches behind it. Rejected: an
*optimistic* removal, i.e. dropping the row before the server answers. It reads faster and it
lies — the failure case then has to put a row back, which is worse than the wait.

Editing the list locally needed a third staleness guard. This record's *"stale failures stay
quiet"* pairs a response with the date and region that asked for it, and a request issued a
moment before the delete matches on both — same day, same region — so it lands afterwards and
repaints the row that was just removed. What is wrong with it is not where it was pointed but
when it left. *Amended 2026-12-19 ([142](142-the-days-loading-is-one-task-and-only-its-newest-run-draws.md)):*
the re-fetch the delete starts aborts any load already under way, so a response from before the
delete is never drawn. ~~So `fetchOccurrences` now also carries a `#listRevision` the delete bumps, and a
response from before the bump is dropped rather than drawn.~~

The other paths needed no new decision, only the existing one applied: geolocation failures
(both the map's locate control and the report form's "My location" button) now name which of
the three ways they failed, via [`geolocation-message.ts`](../../src/geolocation-message.ts) —
a browser refusing, a device with no fix, and a timeout are three different things for the
person holding the phone, and only one of them is worth retrying. The map's locate control
keeps its own red state and its tooltip, now carrying the same sentence rather than the
browser's raw `error.message`.

![The locate control reddened, and the toast it produced](../images/031-geolocation-denied.png)

Sign-out, contributor
loading, opening a sighting for edit, and a `?o=` permalink that won't resolve all report.
Fire-and-forget re-fetches go through `refetchOccurrences`, which exists so that the callers
with no `await` to hang a failure from — property setters, event listeners, the realtime
subscription — cannot reject into nothing.

## Consequences

Sentry now hears about the delete and occurrence-load failures it never saw, so expect those
classes to appear for the first time rather than to stay quiet.

The three profile-page entry points (`individual`, `matriline`, `ecotype`) have their own root
components and do not yet listen for `report-error`; a `reportError` call from one of them
reaches Sentry but shows nothing. Nothing calls it there today.

Sentry transmits from production only ([037](037-sentry-transmits-from-production-only.md)).
The `captureException` this record put behind every user-visible failure is the reason that
decision gates the *scope binding* rather than `init()`: binding is what makes a direct
capture transmit, so the old PROD guard on `init()` would have let all of them through from a
development session.

*Amended 2026-08-31 (`salish-280`).* This section previously ended with the note below, which
described the state that fix replaced:

> ~~Note also `salish-280`: Sentry init is PROD-gated in `salish-sea.ts` but unconditional on
> those three pages, so their dev sessions already report to the production DSN.~~

## Amended 2026-09-10 — a withheld permission tells the user only (bd `salish-ogb`)

The coupling above is right for a failed *action* and wrong for a *withheld permission*.
Someone taps "show my location", their browser asks, they say no, and we filed an error
report about it — Sentry carried it as SALISHSEA-IO-3H, `Error: [object
GeolocationPositionError]`, handled, no stack, nothing anyone could act on. That is the
feature working. The toast already says the useful thing to the person holding the phone
("your browser is blocking location access for this site"); the report added nothing.

`reportError` now takes `capture: false`, and both geolocation call sites pass it for
`PERMISSION_DENIED` via [`geolocationErrorIsReportable`](../../src/geolocation-message.ts).
The default stays `true`, and the default is the argument: an exception to the coupling
belongs here, named, rather than as a flag someone reaches for because a failure of ours is
noisy. It is for outcomes that are not failures, not for failures we would rather not hear
about.

`POSITION_UNAVAILABLE` and `TIMEOUT` stay reported. They are not defects either, but unlike
a refusal they can point at something real — a device that never gets a fix, or the 5s
timeout the report form chose — and volume is the only way to notice. Revisit if they turn
out to be as inert as the denial was.

One repair alongside it, for every caller: a cause that is not an `Error` (a
`GeolocationPositionError`, a plain result object) now reaches Sentry wrapped in one whose
message is the sentence the person saw, with the original as `cause`. The `[object …]`
above is what the unwrapped form looked like.

## Amended 2026-10-12 — the Realtime broadcast is gone ([065](065-the-store-and-write-api.md))

The Supabase Realtime broadcast that the follow-through reconciles against was removed with Supabase on 2026-10-09 (#663). A confirmed delete still removes the row at once and re-fetches behind it, and a response sent before the delete is still dropped (since 2026-12-19 by the abort of decision 142; ~~`#listRevision` still drops a response sent before the delete~~). Another person's save now reaches the map at the next build of the files. The Log in button is now an account menu (#647).

## Amended 2026-12-11 — the locate button waits for a fix before it reports (bd `salish-6qwt`)

The map's locate button stopped at the first error from its watch and reported it. In the Geolocation API only a refused permission ends a watch, and WebKit on iOS reports "no fix yet" as `POSITION_UNAVAILABLE` and keeps looking, so a position can follow the error by a few seconds. Sentry's SALISHSEA-IO-52 had three such reports from two iPhones on one day. One of them arrived four and a half minutes after the tap, when the page came back from the background, and cleared a dot that was already showing.

The rule is now [`watch-location.ts`](../../src/watch-location.ts): a refused permission ends the watch at once. Any other error before the first position starts a 20 s clock, and the watch ends only if no position has come when it runs out. The clock starts at the first error, not at the tap, because the time spent reading the permission prompt is not time spent waiting for a fix. The watch asks the browser for a timeout error after 10 s without a position (the browser doesn't count the prompt either), so a browser that never answers still starts the clock. The clock stops while the page is hidden. An error after a position is ignored. While it waits, the button pulses and says "Finding your location…" in its label, and a tap stops it, as a tap stops a position being shown: the button is an on/off switch. Rejected: a second tap that does nothing, because tapping again is what someone does when nothing seems to happen. That left no way out when nothing ever would happen: Firefox leaves the request pending, with no callback at all, if its permission prompt is closed unanswered. A second tap that starts the search again fixed that case but left a pulsing button nobody could turn off. The pulse already says a search is going on, and a tap that stops one too early costs one more tap.

![The locate button: off, searching (the two ends of its pulse, and held still for reduced motion), showing a position, and given up](../images/031-locate-states.png)

So codes 2 and 3 are reported only when the watch gives up, which is when the toast appears: the toast and the report still go together. Every geolocation report now goes through [`reportGeolocationError`](../../src/geolocation-message.ts), which gives each code one Sentry fingerprint and attaches the browser's own message (on iOS, CoreLocation's, which names its error code), the seconds waited and which control asked. Those are what will say whether 20 s is enough, or whether these failures are as inert as the refusal was.

The report form's "My location" button kept its single 5 s request at first, because no report had come from it. The next day one did (SALISHSEA-IO-53: Chrome on Windows, "Timeout expired"), so it now uses the same watch, stops at the first position, and is an on/off switch with the same pulse (bd `salish-7tgi`). Rejected: rewording code 2's sentence to mention Location Services. With Location Services off, WebKit reports a refusal (code 1), so the advice would land on the wrong case.

## Amended 2026-12-19 — the revision counter is gone ([142](142-the-days-loading-is-one-task-and-only-its-newest-run-draws.md))

The day's loading is now one `@lit/task` Task, and the re-fetch a delete starts aborts any load already under way, so a response sent before the delete is never drawn. `#listRevision` is gone with the other request counters.
