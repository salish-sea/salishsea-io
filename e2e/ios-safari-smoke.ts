/**
 * Smoke test in Mobile Safari, in Apple's iOS Simulator (.github/workflows/ios-safari-smoke.yml).
 * Chromium accepted what Safari on iOS 27 refused: the legacy zone name PST8PDT threw
 * while the app's first script read its URL, and the page stayed white on iPhones for
 * eleven days (SALISHSEA-IO-44) while the Chromium smoke test passed.
 *
 *   SIMULATOR_UDID=… node e2e/ios-safari-smoke.ts [https://salishsea.io]
 *
 * Each page is opened in the booted simulator's Safari and screenshotted, and passes when
 * the screenshot shows the site's own teal. A page that is merely not blank isn't enough:
 * Safari's start page isn't either, and passed as the map on 2026-12-28 (salish-p5c9).
 * Before each page Safari is shown a plain magenta one, served from here, so that neither
 * the start page nor the page before can be taken for the page being checked.
 *
 * No WebDriver: Apple's safaridriver couldn't attach to iOS 27's simulated Safari on
 * GitHub's runner (2026-10-22), and a screenshot needs only the simulator.
 * iOS 26.5's simulator accepted PST8PDT, so the iOS version matters; the workflow boots
 * the newest one the runner has. macOS-only: it reads the screenshot through sips.
 * The simulator has to be in light mode, as a new one is: in dark mode the site's teal is lighter.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const base = (process.argv[2] ?? 'https://salishsea.io').replace(/\/$/, '');
const udid = process.env['SIMULATOR_UDID'];
const shots = path.join(import.meta.dirname, 'screenshots');

type Rgb = readonly [red: number, green: number, blue: number];

/** The site's --color-primary in light mode, on links and buttons; a unit test holds the two together. */
export const SITE_TEAL: Rgb = [0x1f, 0x78, 0x93];
/** The page shown between checks. Nothing on the site or in Safari is this colour. */
export const BETWEEN: Rgb = [0xff, 0x00, 0xff];

/**
 * At least this share of teal pixels makes the page ours. In 162 screenshots from this
 * test's daily runs, the profile page had the least, 0.0034, and the map pages at least
 * 0.0088. Safari's start page and its error page have none.
 */
const TEAL_AT_LEAST = 0.001;
/** Below this share of non-white pixels the page is blank. The page that went white had exactly 0. */
const BLANK_BELOW = 0.01;

/**
 * In seconds: how long Safari gets to show a page, how often to look, and how long the page
 * then has to finish drawing. A page usually shows within ten, but GitHub's image of
 * 2026-12-16 can leave the simulator so busy that the first one takes nearly three minutes
 * (actions/runner-images#15609).
 */
const SHOWN_WITHIN = 180;
const LOOK_EVERY = 2;
const SETTLE = 10;

const CHECKS = [
    // Today, with no date in the URL: the page that went white.
    {name: 'map-today', path: '/'},
    // A busy day, so the sightings themselves load and render.
    {name: 'map-sightings', path: '/?d=2026-09-29'},
    // A prerendered profile page.
    {name: 'profile', path: '/individuals/0010193/T065A'},
];

/** What a screenshot shows: the page between checks, a blank page, one of the site's, or something else. */
export type Shown = 'between' | 'blank' | 'site' | 'other';

/**
 * Tells the pages apart by the colours of the page area, from a 24- or 32-bit BMP (what
 * sips writes): the band between the status bar and Safari's address bar, every fourth pixel.
 */
export function whatIsShown(bmp: Buffer): Shown {
    const offset = bmp.readUInt32LE(10);
    const width = bmp.readInt32LE(18);
    const height = Math.abs(bmp.readInt32LE(22));
    const bytes = bmp.readUInt16LE(28) / 8;
    const stride = Math.ceil(width * bytes / 4) * 4;
    // BGR(A), and each channel may be a little off after the simulator's colour conversion
    const is = (i: number, [red, green, blue]: Rgb) =>
        Math.abs(bmp[i]! - blue) <= 12 && Math.abs(bmp[i + 1]! - green) <= 12 && Math.abs(bmp[i + 2]! - red) <= 12;
    let ink = 0, teal = 0, between = 0, seen = 0;
    for (let y = Math.floor(height * 0.08); y < height * 0.85; y += 4)
        for (let x = 0; x < width; x += 4) {
            // the band is near enough symmetric top to bottom that the row order doesn't matter
            const i = offset + y * stride + x * bytes;
            if (Math.min(bmp[i]!, bmp[i + 1]!, bmp[i + 2]!) < 235) ink++;
            if (is(i, SITE_TEAL)) teal++;
            if (is(i, BETWEEN)) between++;
            seen++;
        }
    if (between > seen / 2) return 'between';
    if (teal >= seen * TEAL_AT_LEAST) return 'site';
    return ink < seen * BLANK_BELOW ? 'blank' : 'other';
}

const FAILURES: Record<Exclude<Shown, 'site'>, string> = {
    blank: "BLANK, or Safari's own error page",
    between: 'NOT LOADED, Safari never left the page before it',
    other: "NOT OURS, the screen has none of the site's teal",
};

const wait = (seconds: number) => new Promise(resolve => setTimeout(resolve, seconds * 1000));
const simctl = (...args: string[]) => execFileSync('xcrun', ['simctl', ...args], {stdio: ['ignore', 'ignore', 'inherit']});

async function main(): Promise<void> {
    if (!udid) throw new Error('SIMULATOR_UDID names no simulator');
    mkdirSync(shots, {recursive: true});
    const scratch = mkdtempSync(path.join(tmpdir(), 'ios-smoke-'));
    // The simulator shares the Mac's localhost.
    const server = createServer((_request, response) => {
        response.writeHead(200, {'Content-Type': 'text/html', 'Cache-Control': 'no-store'});
        response.end(`<!doctype html><title>Between checks</title><body style="background: rgb(${BETWEEN.join(' ')})">`);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const between = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    const look = (png: string): Shown => {
        simctl('io', udid, 'screenshot', png);
        const bmp = path.join(scratch, 'look.bmp');
        execFileSync('sips', ['-s', 'format', 'bmp', png, '--out', bmp], {stdio: 'ignore'});
        return whatIsShown(readFileSync(bmp));
    };
    /** The screenshot that is kept, tried again if the simulator can't take one. */
    const keep = async (name: string): Promise<Shown> => {
        for (let tries = 3; ; tries--) {
            try {
                return look(path.join(shots, `ios-${name}.png`));
            } catch (error) {
                if (tries === 1) throw error;
                await wait(SETTLE);
            }
        }
    };
    /** Opens the address and waits until the screen shows what it should, or time runs out. */
    const open = async (url: string, wanted: Shown): Promise<boolean> => {
        const deadline = Date.now() + SHOWN_WITHIN * 1000;
        let asked = false;
        while (Date.now() < deadline) {
            try {
                if (!asked) simctl('openurl', udid, url);
                asked = true;
                await wait(LOOK_EVERY);
                if (look(path.join(scratch, 'look.png')) === wanted) return true;
            } catch (error) {
                // A busy simulator can time out on either; the next try may work.
                console.warn((error as Error).message.split('\n')[0]);
                await wait(LOOK_EVERY);
            }
        }
        return false;
    };

    try {
        const failures: string[] = [];
        for (const check of CHECKS) {
            // A freshly booted simulator can stay on Safari's start page, so ask twice.
            if (!await open(between, 'between') && !await open(between, 'between')) {
                await keep(check.name);
                throw new Error(`Safari didn't show the test's own page before ${check.name}, so the fault is the simulator's, not the site's`);
            }
            if (await open(`${base}${check.path}`, 'site')) await wait(SETTLE);
            // Judged on the screenshot that is kept, so a page that breaks once it has loaded fails too.
            const shown = await keep(check.name);
            const line = `${check.name} (${check.path}): ${shown === 'site' ? 'ok' : FAILURES[shown]}`;
            console.log(line);
            if (shown !== 'site') failures.push(line);
        }
        if (failures.length > 0) {
            console.error(`Mobile Safari smoke failed:\n${failures.join('\n')}`);
            process.exitCode = 1;
        }
    } finally {
        server.close();
        server.closeAllConnections();
        rmSync(scratch, {recursive: true, force: true});
    }
}

if (import.meta.main) {
    await main();
}
