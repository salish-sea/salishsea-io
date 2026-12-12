import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchLocation, type Geo, type Visibility } from './watch-location.ts';

/** A geolocation whose one watch the test drives by hand. */
function fakeGeo() {
  let success: PositionCallback | undefined;
  let failure: PositionErrorCallback | undefined;
  const cleared: number[] = [];
  let options: PositionOptions | undefined;
  const geo: Geo = {
    watchPosition(s, f, o) { success = s; failure = f ?? undefined; options = o; return 7; },
    clearWatch(id) { cleared.push(id); },
  };
  return {
    geo,
    cleared,
    options: () => options,
    position(longitude = -122.5, latitude = 47.6) {
      success!({coords: {longitude, latitude}} as GeolocationPosition);
    },
    error(code: 1 | 2 | 3) {
      failure!({code, message: `kCLErrorDomain error ${code}`} as GeolocationPositionError);
    },
  };
}

function fakeVisibility() {
  const listeners = new Set<() => void>();
  const visibility = {
    hidden: false,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  return {
    visibility: visibility as unknown as Visibility,
    listeners,
    set(hidden: boolean) {
      visibility.hidden = hidden;
      for (const l of [...listeners]) l();
    },
  };
}

describe('watchLocation', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function start(giveUpAfterMs = 20_000) {
    const g = fakeGeo();
    const v = fakeVisibility();
    const onPosition = vi.fn();
    const onGiveUp = vi.fn();
    const stop = watchLocation({onPosition, onGiveUp, giveUpAfterMs, geolocation: g.geo, visibility: v.visibility, now: Date.now});
    return {g, v, onPosition, onGiveUp, stop};
  }

  it('keeps watching after "position unavailable", so a fix that comes later is shown', () => {
    const {g, onPosition, onGiveUp} = start();
    g.error(2);
    vi.advanceTimersByTime(5_000);
    g.position();
    vi.advanceTimersByTime(60_000);
    expect(onPosition).toHaveBeenCalledOnce();
    expect(onGiveUp).not.toHaveBeenCalled();
    expect(g.cleared).toEqual([]);
  });

  it('gives up once, with the last error, when no fix comes within the time after the first error', () => {
    const {g, onGiveUp} = start();
    vi.advanceTimersByTime(3_000);
    g.error(2);
    vi.advanceTimersByTime(10_000);
    g.error(3);
    vi.advanceTimersByTime(9_999);
    expect(onGiveUp).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onGiveUp).toHaveBeenCalledOnce();
    expect(onGiveUp.mock.calls[0]![0].code).toBe(3);
    expect(onGiveUp.mock.calls[0]![1]).toEqual({waitedMs: 23_000});
    expect(g.cleared).toEqual([7]);
  });

  it('ends at once on a refused permission', () => {
    const {g, onGiveUp} = start();
    g.error(1);
    expect(onGiveUp).toHaveBeenCalledOnce();
    expect(onGiveUp.mock.calls[0]![0].code).toBe(1);
    expect(g.cleared).toEqual([7]);
  });

  it('does not count the time before the first error, which includes the permission prompt', () => {
    const {onGiveUp} = start();
    vi.advanceTimersByTime(10 * 60_000);
    expect(onGiveUp).not.toHaveBeenCalled();
  });

  it('asks the browser for a finite timeout, so a browser that never answers still starts the clock', () => {
    const {g} = start();
    expect(g.options()?.timeout).toBe(10_000);
  });

  it('stops the clock while the page is hidden and starts it again in full when shown', () => {
    const {g, v, onGiveUp} = start();
    g.error(2);
    vi.advanceTimersByTime(15_000);
    v.set(true);
    vi.advanceTimersByTime(10 * 60_000);
    expect(onGiveUp).not.toHaveBeenCalled();
    v.set(false);
    vi.advanceTimersByTime(19_999);
    expect(onGiveUp).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onGiveUp).toHaveBeenCalledOnce();
  });

  it('ignores an error after a position, as when the page comes back from the background', () => {
    const {g, onPosition, onGiveUp} = start();
    g.position();
    g.error(2);
    vi.advanceTimersByTime(10 * 60_000);
    expect(onGiveUp).not.toHaveBeenCalled();
    expect(g.cleared).toEqual([]);
    g.position(-122.4, 47.7);
    expect(onPosition).toHaveBeenCalledTimes(2);
  });

  it('still ends on a refused permission after a position', () => {
    const {g, onGiveUp} = start();
    g.position();
    g.error(1);
    expect(onGiveUp).toHaveBeenCalledOnce();
  });

  it('stops cleanly: no timer fires, no position is passed on, and its listener is removed', () => {
    const {g, v, onPosition, onGiveUp, stop} = start();
    g.error(2);
    stop();
    stop();
    vi.advanceTimersByTime(60_000);
    g.position();
    expect(onGiveUp).not.toHaveBeenCalled();
    expect(onPosition).not.toHaveBeenCalled();
    expect(g.cleared).toEqual([7]);
    expect(v.listeners.size).toBe(0);
  });
});
