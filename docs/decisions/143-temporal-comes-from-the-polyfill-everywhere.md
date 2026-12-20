# 143 — Temporal comes from the polyfill everywhere, never from the browser or Node

**Status:** accepted · **Decided:** 2026-12-19, by Peter · **Work:** bd `salish-kool`

## Context

The site, the read-path build and the tests do their date and time arithmetic with Temporal, imported from `temporal-polyfill`. Up to 0.3, that package always supplied its own implementation. From 1.0 its main entry point (`temporal-polyfill`) hands back the host's own `Temporal` when there is one, and its own otherwise. Node 26, on which the build and the tests run, has `Temporal`, and so do some browsers, but not every browser a visitor might use.

With the main entry point, the same code would run on three implementations: Node's in the build and the tests, a browser's own in tabs whose browser has one, and the polyfill in the rest. The build and the browser share date code, such as the one reader of sighting text ([decision 105](105-the-build-and-the-browser-read-sighting-text-with-one-reader.md)) and the rule for Washington's days ([decision 127](127-days-and-times-are-on-washingtons-clock-and-say-so.md)). A day's boundaries or a rounding that one implementation gets wrong would then put a report on one day in the published files and on another in some visitors' tabs, and the tests, running Node's, would not see it.

A smaller sign of the same split showed up in the upgrade: a test that fakes the clock through `Date` failed, because Node's `Temporal.Now` reads the real clock while the map reads `Date.now()`. Vitest can fake `Temporal` too, but the polyfill keeps its own reference to Node's, so faking the global doesn't reach it.

## Decision

**Every import is from `temporal-polyfill/implementation`, which always uses the polyfill** (`src/temporal-import.test.ts` refuses the main entry point). The build, the tests and every browser run the same code, as they did on 0.3.

The cost is nothing in bytes: the map page's Temporal chunk is 19.2 KB compressed either way, and 20.1 KB on 0.3.2 (measured 2026-12-19). The main entry point bundles the polyfill too, for hosts without their own. What is given up is the speed of a native implementation. No slowness in the site has been traced to Temporal.

## Rejected

- **The main entry point,** which uses the host's `Temporal` where there is one: three implementations behind one import, and tests that run a different one from many visitors.
- **The main entry point, with the clock read in one place through `Date.now()`** so that tests could fake it: it fixes the failing test and leaves the build and the browser on different implementations.
- **No polyfill at all,** relying on the host's `Temporal`: every browser the site supports would need to have it first. Worth taking up then, when the polyfill can go.
