// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UserLocationControl from './user-location-control.ts';

/** Stands in for `navigator.geolocation`, which jsdom doesn't have. */
function stubGeolocation() {
  const watches: {success: PositionCallback; failure: PositionErrorCallback}[] = [];
  const cleared: number[] = [];
  Object.defineProperty(navigator, 'geolocation', {configurable: true, value: {
    watchPosition(success: PositionCallback, failure: PositionErrorCallback) { watches.push({success, failure}); return watches.length; },
    clearWatch(id: number) { cleared.push(id); },
  }});
  return {watches, cleared};
}

describe('UserLocationControl', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

  function mount() {
    const geo = stubGeolocation();
    const calls = {updated: 0, inactive: 0, errors: [] as number[]};
    const control = new UserLocationControl({
      onLocationUpdated: () => { calls.updated++; },
      onLocationInactive: () => { calls.inactive++; },
      onLocationError: (error) => { calls.errors.push(error.code); },
    });
    const container = control.onAdd();
    document.body.append(container);
    const element = container.querySelector('user-location-control')!;
    return {geo, calls, control, element, tap: () => element.click()};
  }

  it('shows it is searching, and becomes active on a fix after an error', () => {
    const {geo, calls, element, tap} = mount();
    tap();
    expect(element.className).toBe('searching');
    geo.watches[0]!.failure({code: 2, message: ''} as GeolocationPositionError);
    expect(element.className).toBe('searching');
    geo.watches[0]!.success({coords: {longitude: -122.5, latitude: 47.6}} as GeolocationPosition);
    expect(element.className).toBe('active');
    expect(calls).toEqual({updated: 1, inactive: 0, errors: []});
  });

  it('starts the search again on a second tap rather than stopping, so a prompt closed unanswered can be asked again', () => {
    const {geo, calls, element, tap} = mount();
    tap();
    tap();
    expect(geo.cleared).toEqual([1]);
    expect(geo.watches).toHaveLength(2);
    expect(element.className).toBe('searching');
    geo.watches[1]!.success({coords: {longitude: -122.5, latitude: 47.6}} as GeolocationPosition);
    expect(element.className).toBe('active');
    expect(calls).toEqual({updated: 1, inactive: 0, errors: []});
  });

  it('gives up with one error after the wait, and a tap then starts again', () => {
    const {geo, calls, element, tap} = mount();
    tap();
    geo.watches[0]!.failure({code: 2, message: ''} as GeolocationPositionError);
    vi.advanceTimersByTime(20_000);
    expect(element.className).toBe('error');
    expect(calls.errors).toEqual([2]);
    expect(geo.cleared).toEqual([1]);
    tap();
    expect(geo.watches).toHaveLength(2);
    expect(element.className).toBe('searching');
  });

  it('stops watching when it is taken off the map while searching', () => {
    const {geo, control, tap} = mount();
    tap();
    control.onRemove();
    expect(geo.cleared).toEqual([1]);
  });
});
