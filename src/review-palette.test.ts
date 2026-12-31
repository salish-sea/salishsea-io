import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { GROUP_COLOURS, OTHER_COLOUR, SPEED_STEPS } from './review-day.ts';
import { REVIEW_COLOURS, reviewColour } from './review-palette.ts';
import darkBasemap from './basemap-style-dark.json' with { type: 'json' };

const css = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');

describe('the review’s colours', () => {
  test.each(Object.entries(REVIEW_COLOURS))('%s is the same on the map as in the page’s style', (role, {light, dark}) => {
    expect(css).toContain(`${role}: light-dark(${light}, ${dark});`);
  });

  test.each(['light', 'dark'] as const)('in the %s, the four speeds differ from each other and from every group', scheme => {
    const colours = [...SPEED_STEPS.map(s => s.colour), ...GROUP_COLOURS, OTHER_COLOUR].map(c => reviewColour(c, scheme));
    expect(new Set(colours).size).toBe(colours.length);
  });

  test('every speed has a dark value of its own', () => {
    for (const {colour} of SPEED_STEPS) expect(reviewColour(colour, 'dark')).not.toBe(reviewColour(colour, 'light'));
  });

  // The basemap's sea and lakes, in the style the dark review map is drawn on (review-map.ts takes it
  // from map-palette.ts, which names this file).
  const water = [...new Set(darkBasemap.layers.filter(l => ['background', 'depth_bands', 'water'].includes(l.id))
    .flatMap(l => JSON.stringify(l.paint).match(/#[0-9a-f]{6}/g) ?? []))];
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
    return (high + 0.05) / (low + 0.05);
  };

  test.each([...SPEED_STEPS.map(s => s.colour), ...GROUP_COLOURS, OTHER_COLOUR])('%s stands at 3:1 or more on every dark water colour', role => {
    expect(water.length).toBeGreaterThan(10);
    const low = water.filter(w => contrast(reviewColour(role, 'dark'), w) < 3);
    expect(low).toEqual([]);
  });
});
