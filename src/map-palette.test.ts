import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapIcons } from './map-icons.ts';
import { LIGHT } from './map-palette.ts';
import { KIND_COLOR } from './profile-map.ts';
import { animalColour, GROUPS, type GroupKey } from './symbology.ts';

const siteCss = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');
const animals = Object.keys(GROUPS) as GroupKey[];

describe('the map palette (decision 155)', () => {
  it.each(animals)("%s has the same colour on the map as in the page's style", animal => {
    const role = animalColour(animal).slice(4, -1);
    expect(siteCss.match(new RegExp(`${role}: ([^;]+);`))?.[1]).toBe(LIGHT.marks[animal]);
  });

  it('gives every mark as #RRGGBB, which the layers make translucent', () => {
    for (const [mark, colour] of Object.entries({...LIGHT.marks, track: LIGHT.track.line, haulout: LIGHT.haulout.edge}))
      expect(colour, mark).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('draws an unconfirmed dot the same inside on the map as in a list', () => {
    expect(siteCss).toContain(`--mark-inside: ${LIGHT.inside};`);
  });

  it("draws a matriline's reports in the colours of its page's map", () => {
    expect(LIGHT.marks).toMatchObject(KIND_COLOR);
  });
});

describe('the map icons', () => {
  const drawn = (address: string) => decodeURIComponent(address.slice('data:image/svg+xml,'.length));

  it('are drawn in the palette they are given', () => {
    const palette = {...LIGHT, icons: {plate: '#010203', opens: '#040506', viewpoint: '#070809'}};
    expect(drawn(mapIcons(palette).hydrophone)).toContain('<svg style="--plate: #010203; --ink: #040506" ');
    expect(drawn(mapIcons(palette).viewpoint)).toContain('--ink: #070809');
  });

  it('name no colour but as the fallback of one the palette sets', () => {
    for (const [name, address] of Object.entries(mapIcons(LIGHT))) {
      const rest = drawn(address).replace(/<!--[\s\S]*?-->/g, '').replace(/var\(--(?:plate|ink), #\w+\)/g, '').replace(/<svg style="[^"]*"/, '');
      expect(rest.match(/#[0-9a-fA-F]{3,6}\b/g), name).toBeNull();
    }
  });
});
