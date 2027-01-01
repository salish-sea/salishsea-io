/**
 * What the Sentry client declines to send, and why (decision 046).
 *
 * Pure predicates over a Sentry event, so the rules are unit-testable without a
 * browser or a transport. `src/sentry.ts` wires them into the client; nothing
 * here does I/O.
 *
 * The problem this solves is not volume — it is that ignoring an issue in the
 * Sentry UI answers a per-issue-group question when the thing we know is a
 * per-error-class fact. An ignored group is still quota, still has to be
 * recognised by whoever opens the list, and stops applying the moment a new
 * release re-fingerprints the same error into a new group.
 *
 * One thing here sends an event rather than dropping it: {@link beforeSend}
 * gives every network failure the same fingerprint, so Sentry files them as
 * one issue (see {@link groupNetworkFailures}).
 *
 * Four mechanisms, because the noise arrives four ways:
 *
 *   1. `DENY_URLS` — the error's own frames point at a scheme that is not the
 *      web page: an in-app browser's injected bridge (`iabjs:`) or a browser
 *      extension. The SDK matches these against the top stack frame's URL.
 *   2. `IGNORE_ERRORS` — the frames were rewritten to blame `salishsea.io`
 *      because the host injected its script INTO our document, so (1) cannot
 *      see it, but the message is unambiguously not ours.
 *   3. `isThirdPartyFrame` in `beforeSend` — the message is too generic to
 *      match on ("Maximum call stack size exceeded"), but a frame names a
 *      function that is provably not in our bundle.
 *   4. `isCrawler` in `beforeSend` — the error is real, but the browser that
 *      had it is a crawler, so it says nothing about any visitor.
 *
 * Every entry is evidenced by an issue we actually received; none is
 * speculative. Adding one without an observed event is how a filter starts
 * hiding real failures.
 */

/**
 * Schemes that are not our page. An error whose top frame lives here is running
 * in somebody's in-app browser or extension, in our tab but not from our code.
 *
 * `iabjs:` is the Android in-app-browser bridge (SALISHSEA-IO-3E: frames at
 * `iabjs://navigation_performance_logger_android`, four users, still recurring
 * on 2026-09-14). The extension schemes cover SALISHSEA-IO-39, a visitor's
 * extension calling `runtime.sendMessage` at a tab that had gone.
 */
export const DENY_URLS: readonly RegExp[] = [
  /^iabjs:/,
  /^chrome-extension:/,
  /^moz-extension:/,
  /^safari-web-extension:/,
  /^safari-extension:/,
  /^webkit-masked-url:/,
];

/**
 * Messages that identify a third party even when the frames blame us.
 *
 * An in-app browser injects its bridge into the document it is showing, so the
 * script's origin IS `salishsea.io` and {@link DENY_URLS} never sees it. The
 * message is the only thing left that distinguishes it, and these three name
 * host APIs that do not exist in a browser and appear nowhere in our source:
 * `webkit.messageHandlers` is the iOS WKWebView bridge (SALISHSEA-IO-3F),
 * `sendDataToNative` and `sendPageShowMessage` its Android counterparts.
 *
 * `Script error.` is the cross-origin placeholder the browser substitutes when
 * it will not tell a page anything about a script from another origin. It
 * arrives with no message, no frames and no file — SALISHSEA-IO-Q, three users.
 * It is dropped not because it is third-party but because it is *empty*: there
 * is no version of it that anyone could act on.
 */
export const IGNORE_ERRORS: readonly (string | RegExp)[] = [
  /Error invoking postMessage: Java object is gone/,
  /window\.webkit\.messageHandlers/,
  /sendDataToNative/,
  /sendPageShowMessage/,
  /runtime\.sendMessage/,
  /^Script error\.?$/,
];

/**
 * Function names that are provably not ours, for errors whose MESSAGE we must
 * not filter on.
 *
 * `findTopmostVisibleElement` is an in-page translation widget, injected into
 * our document and recursing until the stack gives out (SALISHSEA-IO-36, nine
 * events, fifty identical frames). Its message — "Maximum call stack size
 * exceeded" — is one our own code could legitimately produce, so matching on it
 * would hide a real defect. The frame name cannot: it is not in our bundle, and
 * `src/sentry-noise.test.ts` asserts that.
 */
export const THIRD_PARTY_FRAME_FUNCTIONS: readonly string[] = [
  'findTopmostVisibleElement',
  'sendDataToNative',
  'sendBeforeUnloadMessage',
  'sendPageShowMessage',
];

/**
 * User agents of crawlers that run our scripts, whose errors describe the
 * crawler rather than any visitor.
 *
 * `meta-externalagent` is Meta's crawler: a headless Chrome without WebGL2, so
 * every page it renders reports that the map can't be drawn (SALISHSEA-IO-4B).
 * On 2026-10-26 it loaded the map page 133 times between 20:00 and 23:46 UTC,
 * by CloudFront's logs, and set that issue escalating, which is the signal the
 * issue exists to give about real visitors. Facebook's link-preview fetcher,
 * `facebookexternalhit`, never runs a script, so it is not here.
 *
 * Sentry's own crawler filter, which is on for this project, covers this
 * agent too, but only for events that carry a user agent. This rule holds even
 * if that setting changes.
 */
export const CRAWLER_USER_AGENTS: readonly RegExp[] = [
  /\bmeta-externalagent\//i,
];

/** The minimum of Sentry's event shape these predicates read. */
/**
 * Whether a breadcrumb records the map page's read of a day's sightings (decision 158). The
 * page makes it every two seconds, and Sentry keeps the last hundred breadcrumbs, so these
 * would leave no room for what came before an error. `sentry.ts` drops them; every other
 * request, the API's included, is still recorded.
 */
export function isDayReadBreadcrumb(breadcrumb: {category?: string, data?: {[key: string]: unknown}}): boolean {
  const {method, url} = breadcrumb.data ?? {};
  return breadcrumb.category === 'fetch' && method === 'GET'
    && typeof url === 'string' && /\/api\/sightings\?day=/.test(url);
}

export type NoiseCandidate = {
  /** Set by `httpContextIntegration`, from the browser's own `navigator.userAgent`. */
  readonly request?: {
    readonly headers?: Readonly<Record<string, string>>;
  };
  /** Sentry's grouping; set here only for a network failure. */
  readonly fingerprint?: string[];
  readonly exception?: {
    readonly values?: readonly {
      readonly stacktrace?: {
        readonly frames?: readonly { readonly function?: string; readonly filename?: string }[];
      };
    }[];
  };
};

/**
 * Whether any frame names a known third-party function or a denied scheme.
 *
 * Reads EVERY frame rather than the topmost one, deliberately: the SDK's own
 * `denyUrls` looks at the top frame, and an injected script that calls into
 * itself can put one of our frames — or a blank one — on top. This is the
 * backstop for exactly those, so it is the one place that looks all the way
 * down. It reads only `function` and `filename`, never the message.
 */
export function isThirdPartyFrame(event: NoiseCandidate): boolean {
  const frames = event.exception?.values?.flatMap((v) => v.stacktrace?.frames ?? []) ?? [];
  return frames.some((f) =>
    (f.function !== undefined && THIRD_PARTY_FRAME_FUNCTIONS.includes(f.function))
    || (f.filename !== undefined && DENY_URLS.some((re) => re.test(f.filename!))));
}

/**
 * Whether the browser that had the error is a crawler. Reads the user agent
 * `httpContextIntegration` puts on the event, so without that integration this
 * is always false; `src/sentry-wiring.test.ts` checks the two meet.
 */
export function isCrawler(event: NoiseCandidate): boolean {
  const userAgent = event.request?.headers?.['User-Agent'];
  return userAgent !== undefined && CRAWLER_USER_AGENTS.some((re) => re.test(userAgent));
}

/**
 * Drop the event (return null) or send it unchanged.
 *
 * Deliberately NOT a place to drop network failures. `TypeError: Failed to
 * fetch` and `Load failed` against our own host (SALISHSEA-IO-37, -38, -3B,
 * against Supabase when it was the backend: 24 events, 19 users) look like noise
 * one at a time and are the only signal we have that distinguishes a boat losing
 * cell signal from an outage of ours or a botched CSP deploy. Volume is the whole message, so the client
 * keeps sending them, {@link groupNetworkFailures} files them as one issue, and
 * Sentry keeps that issue ignored-until-escalating.
 */
export function dropThirdPartyNoise<T extends NoiseCandidate>(event: T): T | null {
  return isThirdPartyFrame(event) || isCrawler(event) ? null : event;
}

/**
 * Whether `err` is the browser saying a request never got a response: the
 * connection dropped, the device is offline, or the server couldn't be reached.
 * Each engine words it its own way, and all three throw a TypeError from `fetch`:
 * Chromium "Failed to fetch", WebKit "Load failed", Gecko "NetworkError when
 * attempting to fetch resource." An HTTP error status is a response, so it isn't one.
 */
export function isNetworkFailure(err: unknown): boolean {
  return err instanceof TypeError
    && /^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource)/.test(err.message);
}

/** The one Sentry issue every network failure is filed under. */
export const NETWORK_FAILURE_FINGERPRINT: readonly string[] = ['network-failure'];

/**
 * File every network failure under one fingerprint, whichever request failed.
 *
 * Sentry otherwise groups an error by its stack, so the same dropped connection
 * became a separate "TypeError: Load failed" issue for each request that can
 * fail (the day's file, the build's list of files, the id index, `/api/me`:
 * SALISHSEA-IO-4J, -4N, -4M, -4K, -4P, -47), and a new one whenever a refactor
 * moved the calling code. One page load that loses its connection fails several
 * requests at once and opened two of them in the same millisecond. Split like
 * that, no issue's volume can show an outage. Grouped, one issue's can.
 *
 * Which request failed is still on each event: the SDK records it as a `fetch`
 * breadcrumb, and the stack names the caller.
 *
 * Reads the error the browser threw, and the errors it was wrapped in, through
 * `cause`, a few deep so that a cycle of causes can't hang the hook. A
 * fingerprint the caller chose stands.
 */
export function groupNetworkFailures<T extends NoiseCandidate>(event: T, originalException: unknown): T {
  if (event.fingerprint) return event;
  let err = originalException;
  for (let depth = 0; depth < 5 && err !== undefined; depth++, err = err instanceof Error ? err.cause : undefined) {
    if (isNetworkFailure(err)) return {...event, fingerprint: [...NETWORK_FAILURE_FINGERPRINT]};
  }
  return event;
}

/** The client's `beforeSend` hook: what is dropped, then how what is kept is grouped. */
export function beforeSend<T extends NoiseCandidate>(event: T, hint: {originalException?: unknown}): T | null {
  const kept = dropThirdPartyNoise(event);
  return kept && groupNetworkFailures(kept, hint.originalException);
}
