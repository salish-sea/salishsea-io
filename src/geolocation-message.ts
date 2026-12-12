import { reportError } from "./report-error.ts";

/**
 * Whether a geolocation failure is ours to count.
 *
 * PERMISSION_DENIED is a choice the visitor is entitled to make: the browser
 * asked, they said no, and the toast tells them so. That is the feature
 * working, and a Sentry issue about it is one nobody can act on (it was
 * SALISHSEA-IO-3H, bd salish-ogb). POSITION_UNAVAILABLE and TIMEOUT are the
 * device failing — not defects either, but a device with no fix, or the 5s
 * timeout the report form chose, can point at something real, so they stay
 * counted. Decision 031 records the exception. The map's locate button reports
 * them only when it has given up waiting (`watch-location.ts`), which is also
 * when the visitor sees them.
 */
export function geolocationErrorIsReportable(error: {code: number}): boolean {
  return error.code !== 1;
}

/**
 * What to tell someone whose browser declined to say where they are.
 *
 * Two controls ask for a location — the map's `user-location-control` and the
 * report form's "My location" button — and both fail in exactly the same three
 * ways, so they say the same three things. The distinction that matters to the
 * person is whether the browser refused (they can change that), the device
 * couldn't get a fix (they can move), or it simply took too long (they can try
 * again); an undifferentiated "location failed" leaves all three looking like a
 * broken button.
 *
 * `action` completes "Couldn't …" — a verb phrase naming what the click was
 * going to do, e.g. `'show your location'`.
 */
export function geolocationMessage(error: {code: number}, action: string): string {
  // Spelled out rather than read off the `GeolocationPositionError` global:
  // jsdom doesn't implement the Geolocation API, so the global isn't there to
  // read from under test even though the type is.
  switch (error.code) {
    case 1: // PERMISSION_DENIED
      return `Couldn't ${action} — your browser is blocking location access for this site.`;
    case 2: // POSITION_UNAVAILABLE
      return `Couldn't ${action} — your device couldn't work out where you are.`;
    case 3: // TIMEOUT
      return `Couldn't ${action} — finding you took too long. Please try again.`;
    default:
      return `Couldn't ${action} — your location is unavailable.`;
  }
}

/**
 * Tell the visitor a location request failed, and tell Sentry unless they
 * refused it. The one place both controls report from, so the sentence, the
 * capture rule and what Sentry is told can't drift apart.
 *
 * Every report of one code lands in one Sentry issue, whatever the wording,
 * the stack or the release, so its volume can be read. The browser's own
 * message goes with it: on iOS it is CoreLocation's description, which names
 * the CoreLocation error (`kCLErrorDomain error 0` is "no fix yet"), and that
 * is what tells a device that never gets a fix from one that was not given
 * long enough (SALISHSEA-IO-52, bd salish-6qwt).
 */
export function reportGeolocationError(
  source: EventTarget,
  error: GeolocationPositionError,
  {action, control, waitedMs}: {
    /** Completes "Couldn't …", as in {@link geolocationMessage}. */
    action: string;
    /** Which control asked, so the two can be told apart within the one issue. */
    control: 'map' | 'report-form';
    /** How long it waited before giving up, when that is known. */
    waitedMs?: number;
  },
): string {
  const message = geolocationMessage(error, action);
  reportError(source, message, {
    cause: error,
    capture: geolocationErrorIsReportable(error),
    fingerprint: ['geolocation', String(error.code)],
    tags: {'geolocation.control': control, 'geolocation.code': String(error.code)},
    extra: {
      browserMessage: error.message,
      ...(waitedMs !== undefined && {waitedSeconds: Math.round(waitedMs / 100) / 10}),
    },
  });
  return message;
}
