import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapIcons } from './map-icons.ts';
import { LIGHT } from './map-palette.ts';
import { animalColour, GROUPS, type GroupKey } from './symbology.ts';

const siteCss = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');
/** A role's colour on the light page. */
const light = (role: string) => siteCss.match(new RegExp(`${role}: light-dark\\(([^,]+), `))?.[1];
const animals = Object.keys(GROUPS) as GroupKey[];

describe('the map palette (decision 155)', () => {
  it.each(animals)("%s has the same colour on the map as in the page's style", animal => {
    const role = animalColour(animal).slice(4, -1);
    expect(light(role)).toBe(LIGHT.marks[animal]);
  });

  it('gives every mark as #RRGGBB, which the layers make translucent', () => {
    for (const [mark, colour] of Object.entries({...LIGHT.marks, track: LIGHT.track.line, haulout: LIGHT.haulout.edge}))
      expect(colour, mark).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('draws an unconfirmed dot the same inside on the map as in a list', () => {
    expect(light('--mark-inside')).toBe(LIGHT.inside);
  });

  it.each(['own', 'sub_lineage', 'members'] as const)("draws a matriline's %s reports as its page's map and legend do", kind => {
    expect(siteCss).toContain(`--report-${kind.replace('_', '-')}: ${LIGHT.marks[kind]};`);
  });

  it("draws a hydrophone's hearing range in the grey of a travel line", () => {
    expect(LIGHT.marks.heard).toBe(LIGHT.track.line);
  });
});

describe('the map icons', () => {
  const drawn = (address: string) => decodeURIComponent(address.slice('data:image/svg+xml,'.length));

  it('are drawn in the palette they are given', () => {
    const palette = {...LIGHT, inside: '#0a0b0c', track: {...LIGHT.track, line: '#0d0e0f'},
      icons: {plate: '#010203', opens: '#040506', viewpoint: '#070809'}};
    const expected = {
      hydrophone: ['#010203', '#040506'], 'hydrophone-selected': ['#010203', '#040506'], salmon: ['#010203', '#040506'],
      viewpoint: ['#010203', '#070809'], 'travel-arrow': ['#0a0b0c', '#0d0e0f'],
    };
    const icons = mapIcons(palette);
    expect(Object.keys(icons).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, [plate, ink]] of Object.entries(expected)) {
      const svg = drawn(icons[name as keyof typeof icons]);
      expect(svg, name).toContain(`<svg style="--plate: ${plate}; --ink: ${ink}" `);
      expect(svg, name).toMatch(/var\(--plate,/);
      expect(svg, name).toMatch(/var\(--ink,/);
    }
  });

  it('name no colour but as the fallback of one the palette sets', () => {
    for (const [name, address] of Object.entries(mapIcons(LIGHT))) {
      const rest = drawn(address).replace(/<!--[\s\S]*?-->/g, '').replace(/var\(--(?:plate|ink), #\w+\)/g, '').replace(/<svg style="[^"]*"/, '');
      expect(rest.match(/#[0-9a-fA-F]{3,6}\b/g), name).toBeNull();
    }
  });
});
