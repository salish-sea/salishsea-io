import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BETWEEN, SITE_TEAL, whatIsShown } from '../e2e/ios-safari-smoke.ts';

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const START_PAGE_GRAY: Rgb = [242, 242, 247];
const TEXT: Rgb = [0, 0, 0];

/** A 32-bit BMP, 400 by 800, of one colour, with bands of others: [colour, first row, rows]. */
function bmp(background: Rgb, ...bands: [Rgb, number, number][]): Buffer {
    const [width, height, header] = [400, 800, 54];
    const image = Buffer.alloc(header + width * height * 4);
    image.writeUInt32LE(header, 10);
    image.writeInt32LE(width, 18);
    image.writeInt32LE(height, 22);
    image.writeUInt16LE(32, 28);
    for (let y = 0; y < height; y++) {
        const [red, green, blue] = bands.find(([, first, rows]) => y >= first && y < first + rows)?.[0] ?? background;
        for (let x = 0; x < width; x++)
            image.set([blue, green, red, 255], header + (y * width + x) * 4);
    }
    return image;
}

describe('whatIsShown', () => {
    test('a page with the site\'s teal on it is the site\'s', () => {
        expect(whatIsShown(bmp(WHITE, [TEXT, 200, 40], [SITE_TEAL, 400, 8]))).toBe('site');
    });
    test('the page that went white on iPhones is blank', () => {
        expect(whatIsShown(bmp(WHITE))).toBe('blank');
    });
    test('Safari\'s start page, which isn\'t blank, is not the site\'s', () => {
        expect(whatIsShown(bmp(START_PAGE_GRAY, [TEXT, 200, 40], [[0, 136, 255], 300, 20]))).toBe('other');
    });
    test('the page shown between checks is told from the site\'s', () => {
        expect(whatIsShown(bmp(BETWEEN))).toBe('between');
    });
    test('colours in the status bar and in Safari\'s address bar don\'t count', () => {
        expect(whatIsShown(bmp(WHITE, [SITE_TEAL, 0, 60], [SITE_TEAL, 690, 110]))).toBe('blank');
    });
});

test('the teal it looks for is the site\'s primary colour in light mode', () => {
    const css = readFileSync(new URL('../src/site.css', import.meta.url), 'utf8');
    const hex = /--color-primary:\s*light-dark\((#[0-9a-f]{6}),/i.exec(css)?.[1];
    expect(hex).toBe(`#${SITE_TEAL.map(channel => channel.toString(16).padStart(2, '0')).join('')}`);
});
