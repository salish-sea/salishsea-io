import { expect, test, vi } from 'vitest';

import { look, waitForBuild, type Clock } from './wait-for-build.ts';

const URL = 'https://example.invalid/status/last-full-build.json';
const built = (release: string) => Response.json({release, finished_at: '2026-12-29T12:00:00.000Z', exit_status: 0});

/** Answers each request with the next of these, and the last one from then on. */
function answering(...answers: (() => Response)[]) {
    let asked = 0;
    return vi.fn<typeof fetch>(async () => answers[Math.min(asked++, answers.length - 1)]!());
}

function fakeClock(): Clock {
    let now = 0;
    return {now: () => now, sleep: async ms => { now += ms; }};
}

const wait = (get: typeof fetch) =>
    waitForBuild({url: URL, commit: 'new', limitSeconds: 60, intervalSeconds: 10}, get, fakeClock());

test('waits through errors and the last build until the file names the commit', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const get = answering(
        () => { throw new TypeError('fetch failed'); },
        () => new Response('', {status: 404}),
        () => new Response('', {status: 502}),
        () => new Response('<!doctype html>'),
        () => built('old'),
        () => built('new'),
    );

    await expect(wait(get)).resolves.toMatchObject({done: {release: 'new'}});
    expect(get).toHaveBeenCalledTimes(6);
    vi.restoreAllMocks();
});

test('a failed build of the commit has finished all the same', async () => {
    const get = answering(() => Response.json({release: 'new', exit_status: 1}));
    await expect(wait(get)).resolves.toMatchObject({done: {exit_status: 1}});
});

test('gives up at the limit and says what it last saw', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const get = answering(() => built('newer'));

    await expect(wait(get)).resolves.toEqual({notYet: 'it names "newer"'});
    expect(get).toHaveBeenCalledTimes(7); // at once, then every 10 s through the 60th
    vi.restoreAllMocks();
});

test('what the server sends cannot start a line of the log', async () => {
    const seen = await look(URL, 'new', answering(() => built('x\n::error::y')));
    expect(seen).toEqual({notYet: 'it names "x\\n::error::y"'});
});
