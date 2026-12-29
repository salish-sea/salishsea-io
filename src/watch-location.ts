/**
 * Watch the device's position, and decide when to stop waiting for it.
 *
 * In the Geolocation API an error delivered to a watch does not end the watch:
 * only a refused permission does. WebKit on iOS reports "no fix yet" as
 * POSITION_UNAVAILABLE and keeps CoreLocation running, so a position can follow
 * the error a few seconds later. The map's locate button used to stop at the
 * first error and show it as a failure (SALISHSEA-IO-52, bd salish-6qwt).
 *
 * The rule, which this module is the one implementation of:
 *
 * - A refused permission (code 1) ends the watch at once.
 * - Any other error before the first position starts a clock. If no position
 *   has arrived when it runs out, the watch ends and the caller is told. The
 *   clock starts at the first error rather than at the tap, because the time
 *   someone spends reading the browser's permission prompt is not time spent
 *   waiting for a fix, and an error can only arrive after they have answered.
 * - The watch asks the browser for a TIMEOUT error after {@link ACQUIRE_TIMEOUT_MS}
 *   without a position, so a browser that never answers at all still starts
 *   the clock. The browser doesn't count time spent on the permission prompt.
 * - The clock stops while the page is hidden and starts again, in full, when it
 *   is shown: a phone in a pocket is not a device failing to find itself.
 * - An error after a position has arrived (the fix was lost, or the page came
 *   back from the background) is ignored. The watch goes on, and the last
 *   position stays where it is.
 *
 * Nothing here touches the page beyond listening for its visibility, so the
 * rule can be tested with a fake `geolocation` and fake timers.
 */

export interface GiveUpDetails {
  /** Milliseconds from the start of the watch to giving up. */
  waitedMs: number;
}

/** The parts of `Geolocation` this uses. */
export type Geo = Pick<Geolocation, 'watchPosition' | 'clearWatch'>;

/** The parts of `Document` this uses: whether it is hidden, and when that changes. */
export type Visibility = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

export interface WatchOptions {
  onPosition: (coords: GeolocationCoordinates) => void;
  /** Called once, after the watch has been stopped. */
  onGiveUp: (error: GeolocationPositionError, details: GiveUpDetails) => void;
  /** How long after the first error to give up if no position has arrived. */
  giveUpAfterMs?: number;
  geolocation?: Geo;
  visibility?: Visibility;
  now?: () => number;
}

export const GIVE_UP_AFTER_MS = 20_000;
/** The timeout the watch passes to the browser for each attempt at a position. */
export const ACQUIRE_TIMEOUT_MS = 10_000;

/** Start watching. Returns a function that stops the watch; calling it twice is harmless. */
export function watchLocation({
  onPosition,
  onGiveUp,
  giveUpAfterMs = GIVE_UP_AFTER_MS,
  geolocation = navigator.geolocation,
  visibility = document,
  now = Date.now,
}: WatchOptions): () => void {
  const startedAt = now();
  let stopped = false;
  let hadPosition = false;
  let lastError: GeolocationPositionError | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const startTimer = () => {
    clearTimer();
    if (visibility.hidden) return;
    timer = setTimeout(() => giveUp(lastError!), giveUpAfterMs);
  };
  const onVisibilityChange = () => {
    if (stopped || hadPosition || lastError === undefined) return;
    if (visibility.hidden) clearTimer();
    else startTimer();
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    geolocation.clearWatch(watchID);
    visibility.removeEventListener('visibilitychange', onVisibilityChange);
  };
  // Stop first, so that a position arriving while the caller reports can't
  // move the map after it has been told the search failed.
  const giveUp = (error: GeolocationPositionError) => {
    stop();
    onGiveUp(error, {waitedMs: now() - startedAt});
  };

  const watchID = geolocation.watchPosition(({coords}) => {
    if (stopped) return;
    hadPosition = true;
    lastError = undefined;
    clearTimer();
    onPosition(coords);
  }, (error) => {
    if (stopped) return;
    if (error.code === 1) { // PERMISSION_DENIED; the constant isn't there under test
      giveUp(error);
      return;
    }
    if (hadPosition) return;
    const first = lastError === undefined;
    lastError = error;
    if (first) startTimer();
  }, {timeout: ACQUIRE_TIMEOUT_MS});
  visibility.addEventListener('visibilitychange', onVisibilityChange);

  return stop;
}
