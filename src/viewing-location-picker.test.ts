// @vitest-environment jsdom
/** Typing a viewing location's name in the sighting form's observer location (decision 157). */
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('@sentry/browser', () => ({captureException: () => {}}));
vi.mock('./read-path.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./read-path.ts')>()),
  fetchAnimalNames: async () => new Map(),
}));
/** While set, the names wait for it. */
const names = vi.hoisted(() => ({held: null as Promise<void> | null}));
vi.mock('./viewing-locations.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./viewing-locations.ts')>();
  return {...actual, loadViewingLocations: async () => { await names.held; return actual.loadViewingLocations(); }};
});
// jsdom lays nothing out, so it has no scrolling.
Element.prototype.scrollIntoView = () => {};
const { SightingDrafts } = await import('./sighting-drafts.ts');
await import('./sighting-form.ts');

type Form = HTMLElement & {isNew: boolean, sightingId: string, drafts: unknown, initialValues: object, updateComplete: Promise<boolean>};

const LIME_KILN = [-123.151, 48.516];
const LIME_KILN_TEXT = '48.5160, -123.1510';

/** Keep the names from arriving until the function it returns is called. */
function holdNames(): () => void {
  let arrive = () => {};
  names.held = new Promise(resolve => { arrive = resolve; });
  return arrive;
}

async function mount(initialValues: object = {}) {
  const shown: number[][] = [];
  const drafts = new SightingDrafts(lonLat => shown.push(lonLat));
  const create = vi.spyOn(drafts, 'create');
  const form = document.createElement('sighting-form') as unknown as Form;
  Object.assign(form, {sightingId: '01977c2a-b313-77a9-8433-ffccbd56bf57', isNew: true, initialValues, drafts});
  document.body.append(form);
  await form.updateComplete;
  const root = form.shadowRoot!;
  const input = root.querySelector<HTMLInputElement>('input[name=observer_location]')!;
  const options = () => [...root.querySelectorAll<HTMLElement>('[role=option]')];
  return {
    form, input, options, shown,
    draft: create.mock.results[0]!.value as ReturnType<typeof drafts.create>,
    note: () => root.querySelector('#observer-location-note')!.textContent!.replace(/\s+/g, ' ').trim(),
    type: async (text: string) => {
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await vi.waitFor(() => expect(input.getAttribute('aria-expanded')).toBe('true'));
      await form.updateComplete;
    },
    leave: async () => {
      input.dispatchEvent(new Event('change'));
      input.blur();
      await form.updateComplete;
    },
    press: async (key: string) => {
      const event = new KeyboardEvent('keydown', {key, cancelable: true});
      input.dispatchEvent(event);
      await form.updateComplete;
      return event;
    },
  };
}

afterEach(() => { document.body.innerHTML = ''; names.held = null; });

describe('a viewing location typed as the observer\'s location', () => {
  test('choosing one from the list fills in its coordinates, places the observer there and names it', async () => {
    const {input, options, type, form, draft, shown, note} = await mount();
    await type('lime kiln');
    expect(options()[0]!.textContent).toMatch(/Lime Kiln Point State Park\s+west side San Juan Island/);
    options()[0]!.click();
    await form.updateComplete;
    expect(options()).toEqual([]);
    expect(input.value).toBe(LIME_KILN_TEXT);
    expect(draft.observer).toEqual(LIME_KILN);
    expect(shown).toEqual([LIME_KILN]);
    expect(note()).toBe('Viewing location: Lime Kiln Point State Park (west side San Juan Island)');
  });

  test('arrows move through the list and Enter takes the one marked, without sending the form', async () => {
    const {input, options, type, press, note} = await mount();
    await type('westside preserve');
    await press('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('viewing-location-1');
    expect(options()[1]!.getAttribute('aria-selected')).toBe('true');
    expect((await press('Enter')).defaultPrevented).toBe(true);
    expect(note()).toBe('Viewing location: Westside Preserve (middle pullout)');
    // With no list open, Enter is the form's again.
    expect((await press('Enter')).defaultPrevented).toBe(false);
  });

  test('a whole name typed out counts without choosing it', async () => {
    const {type, leave, draft, options} = await mount();
    await type('lime kiln point state park');
    await leave();
    expect(options()).toEqual([]);
    expect(draft.observer).toEqual(LIME_KILN);
  });

  test('an unfinished name stays in the field with what to do about it, even when the other point moves', async () => {
    const {form, input, type, leave, draft, note} = await mount();
    await type('fort cas');
    await leave();
    draft.set('subject', [-122.7, 48.1]);
    await form.updateComplete;
    expect(input.value).toBe('fort cas');
    expect(draft.observer).toBeNull();
    expect(note()).toMatch(/Choose one as you type/);
    // A point placed on the map replaces it.
    draft.set('observer', [-122.7, 48.16]);
    await form.updateComplete;
    expect(input.value).toBe('48.1600, -122.7000');
    expect(note()).toBe('');
  });

  test('Escape closes the list and keeps the text', async () => {
    const {input, type, press, options} = await mount();
    await type('lime');
    await press('Escape');
    expect(options()).toEqual([]);
    expect(input.value).toBe('lime');
  });

  test('a whole name typed out before the names have arrived is read when they do', async () => {
    const arrive = holdNames();
    const {form, input, draft} = await mount();
    input.value = 'Lime Kiln Point State Park';
    input.dispatchEvent(new Event('change'));
    await form.updateComplete;
    expect(draft.observer).toBeNull();
    arrive();
    await vi.waitFor(() => expect(draft.observer).toEqual(LIME_KILN));
    expect(input.value).toBe(LIME_KILN_TEXT);
  });

  test('a name changed again before the names have arrived is left alone', async () => {
    const arrive = holdNames();
    const {form, input, draft, options, type} = await mount();
    input.value = 'Lime Kiln Point State Park';
    input.dispatchEvent(new Event('change'));
    await form.updateComplete;
    const typed = type('Lime Kiln Point');
    arrive();
    // The list opening shows that the names have arrived.
    await typed;
    expect(options()).toHaveLength(1);
    expect(input.value).toBe('Lime Kiln Point');
    expect(draft.observer).toBeNull();
  });

  test('a point placed without touching the field is named too', async () => {
    const {draft, note} = await mount();
    draft.set('observer', [LIME_KILN[0]!, LIME_KILN[1]!]);
    await vi.waitFor(() => expect(note()).toMatch(/^Viewing location: Lime Kiln/));
  });

  test('a saved sighting made at a viewing location names it', async () => {
    const {note} = await mount({observer_location: LIME_KILN_TEXT});
    await vi.waitFor(() => expect(note()).toMatch(/^Viewing location: Lime Kiln/));
  });
});
