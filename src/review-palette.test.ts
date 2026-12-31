import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { GROUP_COLOURS, OTHER_COLOUR, SPEED_STEPS } from './review-day.ts';
import { REVIEW_COLOURS, reviewColour } from './review-palette.ts';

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
});
