// @vitest-environment jsdom
/**
 * The report form's "My location" button waits for a position the way the
 * map's locate button does, rather than giving up after one 5 s request
 * (SALISHSEA-IO-53, bd salish-7tgi).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@sentry/browser', () => ({captureException: () => {}}));
vi.mock('./read-path.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./read-path.ts')>()),
  fetchAnimalNames: async () => new Map(),
}));
await import('./sighting-form.ts');

type Form = HTMLElement & {isNew: boolean, sightingId: string, updateComplete: Promise<boolean>};

function stubGeolocation() {
  const watches: {success: PositionCallback; failure: PositionErrorCallback}[] = [];
  const cleared: number[] = [];
  Object.defineProperty(navigator, 'geolocation', {configurable: true, value: {
    watchPosition(success: PositionCallback, failure: PositionErrorCallback) { watches.push({success, failure}); return watches.length; },
    clearWatch(id: number) { cleared.push(id); },
  }});
  return {watches, cleared};
}

async function mount() {
  const geo = stubGeolocation();
  const form = document.createElement('sighting-form') as Form;
  form.sightingId = '01977c2a-b313-77a9-8433-ffccbd56bf57';
  form.isNew = true;
  document.body.append(form);
  await form.updateComplete;
  const button = form.shadowRoot!.querySelector<HTMLButtonElement>('button[title="My location"]')!;
  const reports: string[] = [];
  form.addEventListener('report-error', e => reports.push((e as CustomEvent).detail.message));
  const tap = async () => { button.click(); await form.updateComplete; };
  return {geo, form, button, reports, tap};
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe('"My location" in the report form', () => {
  test('keeps looking past a timeout, and stops at the first position', async () => {
    const {geo, form, button, reports, tap} = await mount();
    await tap();
    expect(button.getAttribute('aria-busy')).toBe('true');
    geo.watches[0]!.failure({code: 3, message: 'Timeout expired'} as GeolocationPositionError);
    vi.advanceTimersByTime(10_000);
    geo.watches[0]!.success({coords: {longitude: -122.5, latitude: 47.6}} as GeolocationPosition);
    await form.updateComplete;
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(geo.cleared).toEqual([1]);
    expect(reports).toEqual([]);
  });

  test('says it took too long only once the wait has run out', async () => {
    const {geo, form, button, reports, tap} = await mount();
    await tap();
    geo.watches[0]!.failure({code: 3, message: 'Timeout expired'} as GeolocationPositionError);
    vi.advanceTimersByTime(20_000);
    await form.updateComplete;
    expect(reports).toEqual(["Couldn't place your marker — finding you took too long. Please try again."]);
    expect(button.getAttribute('aria-busy')).toBe('false');
  });

  test('a tap while looking stops looking', async () => {
    const {geo, button, tap} = await mount();
    await tap();
    await tap();
    expect(geo.cleared).toEqual([1]);
    expect(button.getAttribute('aria-busy')).toBe('false');
  });

  test('closing the form stops looking', async () => {
    const {geo, form, tap} = await mount();
    await tap();
    form.remove();
    expect(geo.cleared).toEqual([1]);
  });
});
