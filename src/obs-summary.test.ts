// @vitest-environment jsdom
import { describe, it, test, expect, beforeEach, afterEach, vi } from 'vitest';

const deleteResult = vi.hoisted(() => ({error: null as unknown}));
vi.mock('@sentry/browser', () => ({captureException: () => {}}));
// The write API's DELETE (decision 065): it throws on a failed delete.
vi.mock('./write-api.ts', () => ({
  deleteSighting: async () => { if (deleteResult.error) throw deleteResult.error; },
}));
// obs-summary's connectedCallback warms the catalog-code lookup; an empty result
// leaves designations as plain text, which these tests don't assert on.
vi.mock('./individual-links.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./individual-links.ts')>()),
  loadCatalogCodes: async () => new Map(),
}));

import { buildShareUrl, confirmationNote, entryHeading, identifiedLine, stripResolvedProvenance, ObsSummary } from './obs-summary.ts';
import type { Occurrence } from './types.ts';

describe('buildShareUrl', () => {
  beforeEach(() => {
    // jsdom provides window.location but we need to stub it for tests
    Object.defineProperty(window, 'location', {
      value: {
        origin: 'https://example.com',
        pathname: '/app',
        search: '',
        href: 'https://example.com/app',
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    // Reset to defaults
    Object.defineProperty(window, 'location', {
      value: {
        origin: 'http://localhost:3000',
        pathname: '/',
        search: '',
        href: 'http://localhost:3000/',
      },
      writable: true,
      configurable: true,
    });
  });

  it('Test 1: builds a URL from origin + map root + ?o=id, whatever page hosts the summary', () => {
    const result = buildShareUrl('abc123');
    expect(result).toBe('https://example.com/?o=abc123');
  });

  it('Test 2: never includes other query params regardless of window.location.search', () => {
    // Set search to simulate existing query params
    Object.defineProperty(window, 'location', {
      value: {
        origin: 'https://example.com',
        pathname: '/app',
        search: '?d=2024-01-01&x=48.5&y=-123.2&z=10',
        href: 'https://example.com/app?d=2024-01-01&x=48.5&y=-123.2&z=10',
      },
      writable: true,
      configurable: true,
    });
    const result = buildShareUrl('xyz');
    expect(result).not.toContain('?d=');
    expect(result).not.toContain('?x=');
    expect(result).not.toContain('?y=');
    expect(result).not.toContain('?z=');
    expect(result).toBe('https://example.com/?o=xyz');
  });

  it('Test 3: UUID-style id round-trips cleanly', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    const result = buildShareUrl(uuid);
    expect(result).toBe(`https://example.com/?o=${uuid}`);
    // Verify no double-encoding occurs for standard UUID characters
    expect(result).toContain(uuid);
  });
});

describe('stripResolvedProvenance', () => {
  // Patterns mirror real maplify.sightings.comments resolved by
  // maplify.resolve_collection (leading bracket tag + trailing attribution).

  it('drops a row whose body is only the trailing attribution line', () => {
    const body = '\n\nSubmitted by a Whale Alert Alaska Trusted Observer Via Webmap';
    expect(stripResolvedProvenance(body, 'maplify')).toBe('');
  });

  it('strips the leading bracket tag but keeps the real sighting content', () => {
    const body = '[Orca Network] Biggs T65As northbound (Charvet Drucker)\n\nSubmitted by a Cascadia Trusted Observer Via Webmap';
    expect(stripResolvedProvenance(body, 'maplify')).toBe('Biggs T65As northbound (Charvet Drucker)');
  });

  it('handles "an" and other org names in the trailing line', () => {
    const body = 'Two orcas\n\nSubmitted by an MMC Trusted Observer Via App';
    expect(stripResolvedProvenance(body, 'maplify')).toBe('Two orcas');
  });

  it('is a no-op for non-Maplify sources (preserves HappyWhale markdown links)', () => {
    const body = '[CRC-1234](https://happywhale.com/individual/1234)\n\n📍 Salish Sea';
    expect(stripResolvedProvenance(body, 'happywhale')).toBe(body);
  });

  it('leaves Maplify content without resolver artifacts untouched', () => {
    const body = 'Gray whale southbound near Alki';
    expect(stripResolvedProvenance(body, 'maplify')).toBe(body);
  });
});

describe('deleting a sighting', () => {
  // The element is driven directly rather than rendered: the point under test is
  // what onDelete does with the result, and a full render would need a whole
  // Occurrence fixture to say nothing extra.
  const summaryFor = (id: string) => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {id};
    return el;
  };
  const clickDelete = (el: ObsSummary) =>
    (el as unknown as {onDelete(e: Event): Promise<void>}).onDelete(new Event('click'));

  beforeEach(() => { deleteResult.error = null; });

  it('announces the deletion so the list can drop the row without waiting for the next build', async () => {
    const el = summaryFor('abc-123');
    const deleted: string[] = [];
    el.addEventListener('sighting-deleted', e => deleted.push((e as CustomEvent<string>).detail));

    await clickDelete(el);

    expect(deleted).toEqual(['abc-123']);
  });

  it('reports a failed delete and does not announce a deletion that did not happen', async () => {
    deleteResult.error = {message: 'permission denied for table observations'};
    const el = summaryFor('abc-123');
    const deleted: string[] = [];
    const reported: string[] = [];
    el.addEventListener('sighting-deleted', e => deleted.push((e as CustomEvent<string>).detail));
    el.addEventListener('report-error', e => reported.push((e as CustomEvent<{message: string}>).detail.message));

    await clickDelete(el);

    expect(reported).toEqual(["Couldn't delete that sighting. Please try again."]);
    // Announcing here would remove the row for a sighting that is still there.
    expect(deleted).toEqual([]);
  });
});

describe('an unconfirmed sighting', () => {
  const rendered = async (confirmation: Occurrence['confirmation'], disagreements: number | null = null,
                          vitality: Occurrence['vitality'] = null) => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'inaturalist:1', body: null, confirmation, disagreements, vitality, count: null, observed_at: '2026-09-15T18:00:00+00:00',
      photos: [], provider_slug: 'inaturalist', provider: 'iNaturalist', collection: 'iNaturalist',
      observer: 'someone', source_url: null, organization_url: null, url: null, attribution: null,
      taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41566, entity_id: null},
    };
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    el.remove();
    // what the dot is filled with, not only its class: an inline fill once overrode the class's
    const dot = root.querySelector<HTMLElement>('.focus-occurrence')!;
    return {word: [...root.querySelectorAll('.confirmation')].map(e => e.textContent).join(' · ') || null,
            outlined: dot.classList.contains('unconfirmed') && dot.style.backgroundColor === 'rgb(255, 255, 255)'};
  };

  it('says so beside its name, and its dot is outlined as on the map (decision 080)', async () => {
    expect(await rendered('unconfirmed')).toEqual({word: 'Unconfirmed', outlined: true});
    expect(await rendered('disputed')).toEqual({word: 'Disputed', outlined: true});
    expect(await rendered('confirmed')).toEqual({word: null, outlined: false});
  });

  it('a confirmed sighting someone was outvoted on says so quietly, with a solid dot', async () => {
    expect(await rendered('confirmed', 1)).toEqual({word: '1 identifier disagrees', outlined: false});
    expect(await rendered('confirmed', 2)).toEqual({word: '2 identifiers disagree', outlined: false});
    expect(await rendered('confirmed', 0)).toEqual({word: null, outlined: false});
  });

  it('a dead animal says so (salish-1y8); alive and undetermined say nothing', async () => {
    expect(await rendered('confirmed', null, 'dead')).toEqual({word: 'Dead', outlined: false});
    expect(await rendered('unconfirmed', null, 'dead')).toEqual({word: 'Unconfirmed · Dead', outlined: true});
    expect(await rendered('confirmed', null, 'alive')).toEqual({word: null, outlined: false});
    expect(await rendered('confirmed', null, 'undetermined')).toEqual({word: null, outlined: false});
  });
});

describe('confirmationNote', () => {
  it("explains each source's own rule, not person-to-person agreement where that isn't the rule (decision 080)", () => {
    expect(confirmationNote({confirmation: 'unconfirmed', provider_slug: 'inaturalist'})).toMatch(/observer/);
    expect(confirmationNote({confirmation: 'disputed', provider_slug: 'inaturalist'})).toMatch(/disagree/);
    expect(confirmationNote({confirmation: 'unconfirmed', provider_slug: 'maplify'})).toMatch(/marked this report trusted/);
    expect(confirmationNote({confirmation: 'unconfirmed', provider_slug: 'orcasound'})).toMatch(/possibly heard/);
  });
});

describe("a card's actions menu", () => {
  const mounted = async () => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'inaturalist:1', body: null, confirmation: 'confirmed', disagreements: null, vitality: null, count: null,
      observed_at: '2026-09-15T18:00:00+00:00', photos: [], provider_slug: 'inaturalist', provider: 'iNaturalist',
      collection: 'iNaturalist', observer: 'someone', source_url: null, organization_url: null, url: null, attribution: null,
      identifiers: null,
      taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41566, entity_id: null},
    };
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    const button = root.querySelector<HTMLButtonElement>('button.more')!;
    const items = () => [...root.querySelectorAll<HTMLButtonElement>('.menu [role="menuitem"]')];
    const settle = async () => { await el.updateComplete; await el.updateComplete; };
    return {el, root, button, items, settle};
  };
  afterEach(() => { document.body.replaceChildren(); });

  it('is closed until its button is pressed, and then offers what anyone may do', async () => {
    const {button, items, settle} = await mounted();
    expect(items()).toEqual([]);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await settle();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    // Signed out, and not one's own sighting: only the link to it.
    expect(items().map(i => i.textContent)).toEqual(['Copy link']);
    // Out of the Tab order, as a menu's items are: the arrows move between them, and
    // Tab leaves the menu rather than landing on an item about to be removed.
    expect(items().map(i => i.tabIndex)).toEqual([-1]);
  });

  it('closes on Escape and gives focus back to its button', async () => {
    const {root, button, items, settle} = await mounted();
    button.click();
    await settle();
    expect(root.activeElement).toBe(items()[0]);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    await settle();
    expect(items()).toEqual([]);
    expect(root.activeElement).toBe(button);
  });

  it('closes on a click elsewhere on the page, but not on a click inside it', async () => {
    const {root, button, items, settle} = await mounted();
    button.click();
    await settle();
    root.querySelector<HTMLElement>('.menu')!.click();
    await settle();
    expect(items().length).toBe(1);
    document.body.click();
    await settle();
    expect(items()).toEqual([]);
  });

  it("closes when another card's menu opens", async () => {
    const first = await mounted();
    const second = await mounted();
    first.button.click();
    await first.settle();
    second.button.click();
    await first.settle();
    await second.settle();
    expect(first.items()).toEqual([]);
    expect(second.items().length).toBe(1);
  });

  it('closes once focus has moved out of it, as Tab moves it, and leaves focus where it went', async () => {
    const {el, root, button, items, settle} = await mounted();
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    button.click();
    await settle();
    // Tab is not handled: the menu's items are out of the Tab order, so the browser
    // takes focus past the menu, and only then does the menu close.
    root.querySelector('.menu')!.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', bubbles: true, composed: true}));
    await settle();
    expect(items().length).toBe(1);
    elsewhere.focus();
    items()[0]!.dispatchEvent(new FocusEvent('focusout', {relatedTarget: elsewhere, bubbles: true, composed: true}));
    await settle();
    expect(items()).toEqual([]);
    expect(document.activeElement).toBe(elsewhere);
    // A focusout with nowhere to go is left to the page's click listener.
    button.click();
    await settle();
    items()[0]!.dispatchEvent(new FocusEvent('focusout', {relatedTarget: null, bubbles: true, composed: true}));
    await settle();
    expect(items().length).toBe(1);
    el.remove();
  });

  it('gives focus back to its button when Copy link closes it, rather than to the page', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {value: {writeText}, configurable: true});
    try {
      const {root, button, items, settle} = await mounted();
      button.click();
      await settle();
      items()[0]!.focus();
      items()[0]!.click();
      await settle();
      expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\?o=inaturalist:1$/));
      expect(items()[0]!.textContent).toBe('Copied!');
      await vi.advanceTimersByTimeAsync(1200);
      await settle();
      expect(items()).toEqual([]);
      expect(root.activeElement).toBe(button);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes on a click elsewhere on its own card', async () => {
    const {root, button, items, settle} = await mounted();
    button.click();
    await settle();
    root.querySelector<HTMLElement>('header b')!.click();
    await settle();
    expect(items()).toEqual([]);
  });

  it('closes, and stays closed, when its button is pressed while an item has focus', async () => {
    const {button, items, settle} = await mounted();
    button.click();
    await settle();
    items()[0]!.focus();
    // A press moves focus from the item to the button before the click arrives.
    button.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, composed: true}));
    button.focus();
    items()[0]!.dispatchEvent(new FocusEvent('focusout', {relatedTarget: button, bubbles: true, composed: true}));
    await settle();
    button.click();
    await settle();
    expect(items()).toEqual([]);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when Shift+Tab takes focus from an item back to its button', async () => {
    const {button, items, settle} = await mounted();
    button.click();
    await settle();
    items()[0]!.focus();
    button.focus();
    items()[0]!.dispatchEvent(new FocusEvent('focusout', {relatedTarget: button, bubbles: true, composed: true}));
    await settle();
    expect(items()).toEqual([]);
  });

  it('stops listening to the page once closed', async () => {
    const {button, settle} = await mounted();
    const removed = vi.spyOn(document, 'removeEventListener');
    button.click();
    await settle();
    button.click();
    await settle();
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['click', 'keydown']);
    removed.mockRestore();
  });
});

describe("a card's links to animals (salish-7ds1.1)", () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('open the animal in the sidebar on a plain click, and its page with a modifier key', async () => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'maplify:1', body: null, confirmation: 'confirmed', disagreements: null, vitality: null, count: null,
      observed_at: '2026-10-24T17:20:00+00:00', photos: [], provider_slug: 'maplify', provider: 'Maplify',
      collection: 'Orca Network', observer: null, source_url: null, organization_url: null, url: null, attribution: null,
      identifiers: null,
      taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null},
    };
    document.body.append(el);
    await el.updateComplete;
    // A link as a chip or the text would hold it.
    const a = document.createElement('a');
    a.href = '/individuals/0010082/T037';
    el.shadowRoot!.append(a);
    const opened: unknown[] = [];
    document.body.addEventListener('open-subject', e => opened.push((e as CustomEvent).detail));

    const plain = new MouseEvent('click', {bubbles: true, composed: true, cancelable: true});
    a.dispatchEvent(plain);
    expect(opened).toEqual([{kind: 'individuals', id: '0010082'}]);
    expect(plain.defaultPrevented).toBe(true);

    const withMeta = new MouseEvent('click', {bubbles: true, composed: true, cancelable: true, metaKey: true});
    a.dispatchEvent(withMeta);
    expect(opened.length).toBe(1);
    expect(withMeta.defaultPrevented).toBe(false);
  });
});

describe('what people said on iNaturalist (decision 107)', () => {
  test('the identifications, grouped by taxon', () => {
    expect(identifiedLine([{taxon: 'Orca', people: 13}])).toBe('Identified as Orca by 13 people on iNaturalist');
    expect(identifiedLine([{taxon: 'Orca', people: 1}])).toBe('Identified as Orca by 1 person on iNaturalist');
    expect(identifiedLine([{taxon: 'Orca', people: 12}, {taxon: "Bigg's killer whale", people: 1}]))
      .toBe("Identified on iNaturalist as Orca by 12 people and Bigg's killer whale by 1 person");
    expect(identifiedLine([{taxon: 'Orca', people: 3}, {taxon: 'Humpback whale', people: 2}, {taxon: 'Baleen Whales', people: 1}]))
      .toBe('Identified on iNaturalist as Orca by 3 people, Humpback whale by 2 people and Baleen Whales by 1 person');
  });

  test('whose each entry is, and its Pacific day', () => {
    const base = {id: 1, by_observer: false, body: 'x'};
    expect(entryHeading({...base, kind: 'identification', at: '2022-05-09T16:05:15+00:00', author: 'marsidae', taxon: 'Orca'}))
      .toBe('marsidae · identified it as Orca · May 9, 2022');
    // 05:00 UTC is the evening before in Seattle
    expect(entryHeading({...base, kind: 'comment', at: '2022-05-10T05:00:00+00:00', author: 'sjmurray55', taxon: null, by_observer: true}))
      .toBe('sjmurray55, the observer · May 9, 2022');
  });
});

describe('the animals a sighting names', () => {
  it('shows one the report says was absent struck through after the others, and says so to a screen reader (decision 109)', async () => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'maplify:1', body: 'Biggs T46s (-D) and possibly T65A northbound', confirmation: 'confirmed', disagreements: null, vitality: null,
      count: null, observed_at: '2026-01-26T00:12:00+00:00', photos: [], provider_slug: 'maplify', provider: 'Maplify',
      collection: 'Orca Network', observer: null, source_url: null, organization_url: null, url: null, attribution: null,
      identifiers: ['T46s', 'T65A?'], absent: ['T46D', 'T46s'],
      taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null},
    };
    document.body.append(el);
    await el.updateComplete;
    const chips = [...el.shadowRoot!.querySelectorAll('ul.animals li')].map(li => [li.className, li.textContent!.trim()]);
    el.remove();
    // a code also named as present is shown once, as present
    expect(chips).toEqual([['', 'T46s'], ['possibly', 'T65A (possibly)'], ['absent', 'T46D (not with them)']]);
  });
});

describe('the part of a spread group', () => {
  const placeText = async (place: string | null, group_part: Occurrence['group_part']) => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'maplify:whale_alert:263203', body: 'J and K pod leaders here, NB', confirmation: 'confirmed', count: null,
      observed_at: '2026-11-09T23:55:00+00:00', photos: [], provider_slug: 'maplify', provider: 'Maplify', collection: 'Orca Network',
      observer: null, source_url: null, organization_url: null, url: null, attribution: null, place, landmark: null, group_part,
      taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null},
    } as Partial<Occurrence>;
    document.body.append(el);
    await el.updateComplete;
    const text = el.shadowRoot!.querySelector('p.place')?.textContent ?? null;
    el.remove();
    return text;
  };

  it("says whose position the point is, after the place, when the report says (decision 116)", async () => {
    expect(await placeText('Possession Sound', 'leaders')).toBe('Possession Sound · the leaders');
    expect(await placeText(null, 'trailers')).toBe('The trailers');
    expect(await placeText('Possession Sound', null)).toBe('Possession Sound');
    expect(await placeText(null, null)).toBeNull();
  });
});

describe('the pods a report names (salish-qr32)', () => {
  it('are chips after its codes, as a bout\'s pod tags are', async () => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'maplify:whale_alert:263203', body: 'J and K pod leaders here, J27 with them', confirmation: 'confirmed', count: null,
      observed_at: '2026-11-09T23:55:00+00:00', photos: [], provider_slug: 'maplify', provider: 'Maplify', collection: 'Orca Network',
      observer: null, source_url: null, organization_url: null, url: null, attribution: null,
      identifiers: ['J27', 'J pod', 'K pod'],
      taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null},
    } as Partial<Occurrence>;
    document.body.append(el);
    await el.updateComplete;
    const chips = [...el.shadowRoot!.querySelectorAll('ul.animals li')].map(li => li.textContent!.trim());
    el.remove();
    expect(chips).toEqual(['J27', 'J pod', 'K pod']);
  });
});

describe('a short sighting card (decision 139)', () => {
  const mounted = async (short: boolean) => {
    const el = document.createElement('obs-summary') as ObsSummary;
    (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
      id: 'maplify:1', body: 'K pod southbound past Kingston\n\nSpread out, many breaches', confirmation: 'confirmed', disagreements: null,
      vitality: null, count: 15, observed_at: '2026-11-19T18:00:00+00:00', photos: [], provider_slug: 'maplify', provider: 'Maplify',
      collection: 'Orca Network', observer: null, source_url: null, organization_url: 'https://www.orcanetwork.org/', url: null,
      attribution: null, identifiers: null, place: 'Possession Sound',
      taxon: {scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale', species_id: 41521, entity_id: null},
    };
    el.short = short;
    document.body.append(el);
    await el.updateComplete;
    const opened: unknown[] = [];
    el.addEventListener('focus-occurrence', e => opened.push((e as CustomEvent).detail));
    return {el, root: el.shadowRoot!, opened};
  };
  const press = (target: Element) => target.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true, cancelable: true}));
  afterEach(() => { document.body.innerHTML = ''; });

  it('keeps its text in a box of its own, the first line first, so the card can show only that', async () => {
    const {root} = await mounted(true);
    expect([...root.querySelectorAll('.body > p')].map(p => p.textContent)).toEqual(['K pod southbound past Kingston', 'Spread out, many breaches']);
  });

  it('opens on the map when pressed anywhere but a link or a button', async () => {
    const {root, opened} = await mounted(true);
    press(root.querySelector('p.place')!);
    expect(opened).toHaveLength(1);
    press(root.querySelector('cite a')!);
    press(root.querySelector('button.more')!);
    expect(opened).toHaveLength(1);
  });

  it('does nothing when pressed while whole', async () => {
    const {root, opened} = await mounted(false);
    press(root.querySelector('p.place')!);
    expect(opened).toHaveLength(0);
  });

  it('opens when pressed while whole if it may be pressed, as a report in a track\'s list, unless it is the selected one (salish-9hjz.15)', async () => {
    const {el, root, opened} = await mounted(false);
    el.pressable = true;
    press(root.querySelector('p.place')!);
    expect(opened).toHaveLength(1);
    press(root.querySelector('cite a')!);
    expect(opened).toHaveLength(1);
    (el as unknown as {focused: boolean}).focused = true;
    await el.updateComplete;
    press(root.querySelector('p.place')!);
    expect(opened).toHaveLength(1);
  });

  describe('with photos (salish-9hjz.12)', () => {
    // An IntersectionObserver that records what it watches and never reports a card near, so only a
    // press can ask for the photos. One class for every test here, because the helper keeps the
    // observer it first made.
    const watched = new Set<Element>();
    class NeverNear { observe(el: Element) { watched.add(el); } unobserve(el: Element) { watched.delete(el); } }
    const farAway = () => { watched.clear(); vi.stubGlobal('IntersectionObserver', NeverNear); };
    const withPhotos = async () => {
      const el = document.createElement('obs-summary') as ObsSummary;
      (el as unknown as {sighting: Partial<Occurrence>}).sighting = {
        id: 'inaturalist:1', body: null, confirmation: 'confirmed', disagreements: null, vitality: null, count: null,
        observed_at: '2026-11-19T23:30:00+00:00', photos: [{src: 'https://example.com/1.jpg', thumb: 'https://example.com/1-small.jpg', attribution: null, mimetype: null, license: null}],
        provider_slug: 'inaturalist', provider: 'iNaturalist', collection: 'iNaturalist', observer: null, source_url: null,
        organization_url: null, url: null, attribution: null, identifiers: null, place: 'Mouat Channel',
        taxon: {scientific_name: 'Megaptera novaeangliae', vernacular_name: 'Humpback whale', species_id: 41482, entity_id: null},
      };
      el.short = true;
      document.body.append(el);
      await el.updateComplete;
      return el;
    };
    const loading = (el: ObsSummary) => el.shadowRoot!.querySelector('ul.photos img')!.getAttribute('loading');
    afterEach(() => { vi.unstubAllGlobals(); });

    it('waits to load them until a press on the card begins', async () => {
      farAway();
      const el = await withPhotos();
      expect(loading(el)).toBe('lazy');
      el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
      await el.updateComplete;
      expect(loading(el)).toBe('eager');
    });

    it('stops watching a card that leaves the page, even if it is drawn again after', async () => {
      farAway();
      const el = await withPhotos();
      expect(watched.has(el)).toBe(true);
      el.remove();
      expect(watched.has(el)).toBe(false);
      el.requestUpdate();
      await el.updateComplete;
      expect(watched.has(el)).toBe(false);
    });

    it('loads them at once where the browser cannot tell how near the card is', async () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      const el = await withPhotos();
      await el.updateComplete;
      expect(loading(el)).toBe('eager');
    });
  });
});
