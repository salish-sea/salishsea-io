import { afterEach, describe, expect, test, vi } from 'vitest';
import { MAX_AGE_MS, StoreDay } from './store-day.ts';

afterEach(() => vi.restoreAllMocks());

const answer = (...ids: string[]) => new Response(JSON.stringify({sightings: ids.map(id => ({id}))}));

describe("the store's answer for the day shown (decision 158)", () => {
  test('a new answer is said to differ, the same one again is not, and each is held for its own day only', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('a'));
    const store = new StoreDay();
    expect(store.on('2026-10-05')).toBeNull();
    expect(await store.ask('2026-10-05')).toBe(true);
    expect(await store.ask('2026-10-05')).toBe(false);
    expect(store.on('2026-10-05')).toEqual([{id: 'a'}]);
    expect(store.on('2026-10-06')).toBeNull();
    expect(await store.ask('2026-10-06')).toBe(true);
    expect(store.on('2026-10-05')).toBeNull();
  });

  test('a failure says nothing, and the last answer is given out for a while and then no longer', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('a'));
    let now = 0;
    const store = new StoreDay(() => now);
    await store.ask('2026-10-05');
    fetchSpy.mockImplementation(async () => new Response('', {status: 502}));
    expect(await store.ask('2026-10-05')).toBe(false);
    fetchSpy.mockImplementation(async () => { throw new TypeError('network'); });
    now = MAX_AGE_MS;
    expect(await store.ask('2026-10-05')).toBe(false);
    expect(store.on('2026-10-05')).toEqual([{id: 'a'}]);
    now = MAX_AGE_MS + 1;
    expect(store.on('2026-10-05')).toBeNull();
  });

  test('each answer starts the time again, and the same one after it has expired is said to differ', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('a'));
    let now = 0;
    const store = new StoreDay(() => now);
    await store.ask('2026-10-05');
    now = MAX_AGE_MS;
    expect(await store.ask('2026-10-05')).toBe(false);
    now = 2 * MAX_AGE_MS;
    expect(store.on('2026-10-05')).toEqual([{id: 'a'}]);
    now = 4 * MAX_AGE_MS;
    expect(store.on('2026-10-05')).toBeNull();
    expect(await store.ask('2026-10-05')).toBe(true);
  });

  test('a late answer for a day the visitor has left does not replace the answer for the day shown', async () => {
    let late!: (r: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('b'));
    const store = new StoreDay();
    await store.ask('2026-10-06');
    fetchSpy.mockImplementationOnce(() => new Promise<Response>(resolve => { late = resolve; }));
    const left = store.ask('2026-10-05');
    fetchSpy.mockImplementationOnce(async () => new Response('', {status: 502}));
    await store.ask('2026-10-06');
    late(answer('a'));
    expect(await left).toBe(false);
    expect(store.on('2026-10-06')).toEqual([{id: 'b'}]);
  });

  test('an answer that arrives after a later request has answered is dropped', async () => {
    let late!: (r: Response) => void;
    vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise<Response>(resolve => { late = resolve; }))
      .mockImplementation(async () => answer('new'));
    const store = new StoreDay();
    const first = store.ask('2026-10-05');
    await store.ask('2026-10-05');
    late(answer('old'));
    expect(await first).toBe(false);
    expect(store.on('2026-10-05')).toEqual([{id: 'new'}]);
  });

  test("after the visitor's own delete, the sighting leaves the answer held, and a request made before it changes nothing", async () => {
    let late!: (r: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('a', 'b'));
    const store = new StoreDay();
    await store.ask('2026-10-05');
    fetchSpy.mockImplementationOnce(() => new Promise<Response>(resolve => { late = resolve; }));
    const before = store.ask('2026-10-05');
    store.overtake('a');
    late(answer('a', 'b'));
    expect(await before).toBe(false);
    expect(store.on('2026-10-05')).toEqual([{id: 'b'}]);
  });
});
