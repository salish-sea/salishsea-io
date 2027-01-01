import { describe, expect, test } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import {
  isDayReadBreadcrumb,
  beforeSend,
  CRAWLER_USER_AGENTS,
  DENY_URLS,
  dropThirdPartyNoise,
  groupNetworkFailures,
  IGNORE_ERRORS,
  isCrawler,
  isNetworkFailure,
  NETWORK_FAILURE_FINGERPRINT,
  isThirdPartyFrame,
  THIRD_PARTY_FRAME_FUNCTIONS,
  type NoiseCandidate,
} from './sentry-noise.ts';

/** An event with one exception and the given frames. */
const withFrames = (
  ...frames: { function?: string; filename?: string }[]
): NoiseCandidate => ({ exception: { values: [{ stacktrace: { frames } }] } });

describe('isThirdPartyFrame', () => {
  test('SALISHSEA-IO-3E: the Android in-app-browser bridge, verbatim', () => {
    // Frames exactly as Sentry received them on 2026-09-14.
    expect(isThirdPartyFrame(withFrames(
      { filename: 'iabjs://navigation_performance_logger_android' },
      { filename: 'iabjs://navigation_performance_logger_android', function: 'sendBeforeUnloadMessage' },
      { filename: 'iabjs://navigation_performance_logger_android', function: 'sendDataToNative' },
    ))).toBe(true);
  });

  test('SALISHSEA-IO-36: an injected widget blamed on our own origin', () => {
    // The filename IS salishsea.io — the widget is inline in our document — so
    // only the function name can tell this apart from our own stack overflow.
    expect(isThirdPartyFrame(withFrames(
      { filename: 'https://salishsea.io/', function: 'findTopmostVisibleElement' },
      { filename: 'https://salishsea.io/', function: 'findTopmostVisibleElement' },
    ))).toBe(true);
  });

  test('a browser extension frame', () => {
    expect(isThirdPartyFrame(withFrames({ filename: 'chrome-extension://abc/content.js' }))).toBe(true);
    expect(isThirdPartyFrame(withFrames({ filename: 'moz-extension://abc/content.js' }))).toBe(true);
  });

  test('our own code is never third-party, however deep or nameless', () => {
    expect(isThirdPartyFrame(withFrames(
      { filename: 'https://salishsea.io/assets/main-abc.js', function: 'fetchOccurrences' },
      { filename: 'https://salishsea.io/assets/main-abc.js' },
      { function: 'anonymous' },
    ))).toBe(false);
  });

  test('a real stack overflow in OUR code still reports', () => {
    // The guard that matters. SALISHSEA-IO-36's message is "Maximum call stack
    // size exceeded", which our own code could produce; only the frame name is
    // filtered, so the same message from our own recursion still sends.
    const ours = withFrames(...Array.from({ length: 50 }, () => ({
      filename: 'https://salishsea.io/assets/main-abc.js', function: 'dedupeOccurrenceLinks',
    })));
    expect(isThirdPartyFrame(ours)).toBe(false);
    expect(dropThirdPartyNoise(ours)).toBe(ours);
  });

  test('an event with no exception, no values or no frames is not noise', () => {
    // A message-only capture has no stacktrace at all; absence must not read as
    // a match, or beforeSend would silently swallow every such event.
    expect(isThirdPartyFrame({})).toBe(false);
    expect(isThirdPartyFrame({ exception: {} })).toBe(false);
    expect(isThirdPartyFrame({ exception: { values: [] } })).toBe(false);
    expect(isThirdPartyFrame({ exception: { values: [{}] } })).toBe(false);
    expect(isThirdPartyFrame(withFrames())).toBe(false);
  });

  test('looks past the top frame, unlike the SDK\'s own denyUrls', () => {
    expect(isThirdPartyFrame(withFrames(
      { filename: 'https://salishsea.io/assets/main-abc.js', function: 'handler' },
      { filename: 'iabjs://bridge' },
    ))).toBe(true);
  });
});

describe('dropThirdPartyNoise', () => {
  test('drops a match and passes anything else through unchanged', () => {
    expect(dropThirdPartyNoise(withFrames({ filename: 'iabjs://bridge' }))).toBeNull();
    const ours = withFrames({ filename: 'https://salishsea.io/assets/main.js', function: 'render' });
    expect(dropThirdPartyNoise(ours)).toBe(ours); // same object, not a copy
  });

  test('a network failure against our own host is NOT dropped', () => {
    // SALISHSEA-IO-37/-38/-3B (against Supabase, then): 24 events, 19 users. These
    // look like noise one at a time and are the only thing that distinguishes a boat
    // losing signal from an outage of ours. Volume is the message, so they keep arriving.
    const networkFailure = withFrames(
      { filename: 'https://salishsea.io/assets/main-abc.js', function: 'fetchOccurrences' },
    );
    expect(dropThirdPartyNoise(networkFailure)).toBe(networkFailure);
  });
});

/** An event as `httpContextIntegration` leaves it, from a browser with this user agent. */
const fromBrowser = (userAgent: string): NoiseCandidate => ({
  request: { headers: { 'User-Agent': userAgent } },
});

// Verbatim from CloudFront's logs, 2026-10-26.
const META_EXTERNALAGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))';

describe('isNetworkFailure', () => {
  test.each(['Failed to fetch', 'Failed to fetch (salishsea.io)', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
    'is the TypeError fetch throws when no response came: %s', message => {
      expect(isNetworkFailure(new TypeError(message))).toBe(true);
    });

  test('is not an HTTP error, another TypeError, or the same words on another kind of error', () => {
    expect(isNetworkFailure(new Error('https://salishsea.io/days/2024-07-16.json: HTTP 503'))).toBe(false);
    expect(isNetworkFailure(new TypeError("Cannot read properties of null (reading 'map')"))).toBe(false);
    expect(isNetworkFailure(new Error('Failed to fetch'))).toBe(false);
    expect(isNetworkFailure('Failed to fetch')).toBe(false);
  });
});

describe('groupNetworkFailures', () => {
  // The frames of SALISHSEA-IO-4N and -47, which one page load sent 2 ms apart:
  // different requests, so Sentry's own grouping split one dropped connection.
  const animalNames: NoiseCandidate = { exception: { values: [{ stacktrace: { frames: [{ function: 'readJson' }, { function: 'fetchAnimalNames' }] } }] } };
  const me: NoiseCandidate = { exception: { values: [{ stacktrace: { frames: [{ function: 'call' }, { function: 'fetchMe' }] } }] } };

  test.each(['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
    'files every request that got no response under one fingerprint: %s', message => {
      const err = new TypeError(message);
      expect(groupNetworkFailures(animalNames, err).fingerprint).toEqual(NETWORK_FAILURE_FINGERPRINT);
      expect(groupNetworkFailures(me, err).fingerprint).toEqual(NETWORK_FAILURE_FINGERPRINT);
    });

  test('finds a network failure wrapped in another error', () => {
    const wrapped = new Error("Couldn't load the index", { cause: new TypeError('Load failed') });
    expect(groupNetworkFailures(me, wrapped).fingerprint).toEqual(NETWORK_FAILURE_FINGERPRINT);
  });

  test('leaves any other error to Sentry\'s own grouping, unchanged', () => {
    const httpError = new Error('/read-path/animal-names.json: HTTP 503');
    expect(groupNetworkFailures(animalNames, httpError)).toBe(animalNames);
    expect(groupNetworkFailures(animalNames, undefined)).toBe(animalNames);
  });

  test('keeps a fingerprint the caller chose', () => {
    const chosen = { ...me, fingerprint: ['maplibre-no-webgl2'] };
    expect(groupNetworkFailures(chosen, new TypeError('Load failed'))).toBe(chosen);
  });

  test('stops on a cycle of causes', () => {
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    Object.defineProperty(a, 'cause', { value: b });
    expect(groupNetworkFailures(me, a)).toBe(me);
  });
});

describe('beforeSend', () => {
  test('drops third-party noise before grouping anything', () => {
    const injected = { exception: { values: [{ stacktrace: { frames: [{ filename: 'iabjs://navigation_performance_logger_android' }] } }] } };
    expect(beforeSend(injected, { originalException: new TypeError('Load failed') })).toBeNull();
  });

  test('sends a network failure of ours, grouped', () => {
    const ours: NoiseCandidate = { exception: { values: [{ stacktrace: { frames: [{ filename: 'https://salishsea.io/assets/index.js', function: 'readJson' }] } }] } };
    expect(beforeSend(ours, { originalException: new TypeError('Load failed') })?.fingerprint).toEqual(NETWORK_FAILURE_FINGERPRINT);
  });
});

describe('isCrawler', () => {
  test('SALISHSEA-IO-4B: Meta\'s crawler, which runs our scripts without WebGL2', () => {
    expect(isCrawler(fromBrowser(META_EXTERNALAGENT))).toBe(true);
    expect(dropThirdPartyNoise(fromBrowser(META_EXTERNALAGENT))).toBeNull();
  });

  test('a visitor\'s browser, on the same Chrome, still reports', () => {
    // The same browser string with the crawler's suffix removed: what a person on
    // Windows sends. Only the suffix names a crawler.
    const visitor = fromBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36');
    expect(isCrawler(visitor)).toBe(false);
    expect(dropThirdPartyNoise(visitor)).toBe(visitor);
    // Facebook's in-app browser is a person reading a shared link.
    expect(isCrawler(fromBrowser('Mozilla/5.0 (Linux; Android 15; SM-S901U1) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/520.0.0.0;]'))).toBe(false);
  });

  test('an event with no request or no user agent is not a crawler', () => {
    expect(isCrawler({})).toBe(false);
    expect(isCrawler({ request: {} })).toBe(false);
    expect(isCrawler({ request: { headers: {} } })).toBe(false);
  });

  test('each pattern names one crawler, not a word a browser might contain', () => {
    for (const re of CRAWLER_USER_AGENTS) {
      expect(re.test('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Safari/605.1.15'), String(re)).toBe(false);
    }
  });
});

describe('the filter lists match what they claim', () => {
  test('no filtered function name appears anywhere in our own source', () => {
    // The whole basis for filtering by frame name is that these functions are
    // not ours. If one ever became ours, this filter would hide a real defect,
    // so the claim is asserted rather than trusted.
    const sources = readdirSync(path.resolve(__dirname))
      .filter((f) => f.endsWith('.ts') && !f.startsWith('sentry-noise'))
      .map((f) => readFileSync(path.resolve(__dirname, f), 'utf8'))
      .join('\n');
    for (const fn of THIRD_PARTY_FRAME_FUNCTIONS) {
      expect(sources, fn).not.toContain(fn);
    }
  });

  test('ignoreErrors does not match a network failure against our own host', () => {
    // The one rule this file must never break, asserted against the literal
    // messages Sentry recorded.
    for (const message of [
      'TypeError: Failed to fetch',
      'TypeError: Load failed',
      'PostgrestError: canceling statement due to statement timeout',
    ]) {
      for (const pattern of IGNORE_ERRORS) {
        const matched = typeof pattern === 'string'
          ? message.includes(pattern)
          : pattern.test(message);
        expect(matched, `${String(pattern)} matched ${message}`).toBe(false);
      }
    }
  });

  test('ignoreErrors matches the messages it was written for', () => {
    const noisy = [
      'Error invoking postMessage: Java object is gone',
      "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
      'Invalid call to runtime.sendMessage(). Tab not found.',
      'Script error.',
    ];
    for (const message of noisy) {
      const matched = IGNORE_ERRORS.some((p) =>
        typeof p === 'string' ? message.includes(p) : p.test(message));
      expect(matched, message).toBe(true);
    }
  });

  test('denyUrls matches a scheme, not a substring of our own URLs', () => {
    for (const re of DENY_URLS) {
      expect(re.test('https://salishsea.io/assets/main-abc.js'), String(re)).toBe(false);
    }
    expect(DENY_URLS.some((re) => re.test('iabjs://bridge'))).toBe(true);
  });
});

describe('isDayReadBreadcrumb (decision 158)', () => {
  const fetched = (method: string, url: string) => ({category: 'fetch', data: {method, url, status_code: 200}});

  test("only the map page's read of a day is left out", () => {
    expect(isDayReadBreadcrumb(fetched('GET', '/api/sightings?day=2026-10-05'))).toBe(true);
    expect(isDayReadBreadcrumb(fetched('GET', 'https://salishsea.io/api/sightings?day=2026-10-05'))).toBe(true);
    expect(isDayReadBreadcrumb(fetched('PUT', '/api/sightings/abc'))).toBe(false);
    expect(isDayReadBreadcrumb(fetched('GET', '/api/sightings/abc'))).toBe(false);
    expect(isDayReadBreadcrumb(fetched('GET', '/api/sightings?since=a&until=b'))).toBe(false);
    expect(isDayReadBreadcrumb({category: 'navigation', data: {to: '/api/sightings?day=2026-10-05'}})).toBe(false);
  });
});
