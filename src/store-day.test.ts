import { afterEach, describe, expect, test, vi } from 'vitest';
import { StoreDay } from './store-day.ts';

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

  test('a failure keeps the last answer and says nothing', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer('a'));
    const store = new StoreDay();
    await store.ask('2026-10-05');
    fetchSpy.mockImplementation(async () => new Response('', {status: 502}));
    expect(await store.ask('2026-10-05')).toBe(false);
    fetchSpy.mockImplementation(async () => { throw new TypeError('network'); });
    expect(await store.ask('2026-10-05')).toBe(false);
    expect(store.on('2026-10-05')).toEqual([{id: 'a'}]);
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
