import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import lightBasemap from './basemap-style.json' with { type: 'json' };
import darkBasemap from './basemap-style-dark.json' with { type: 'json' };
import { withoutColours } from '../scripts/basemap-styles.ts';
import { mapIcons } from './map-icons.ts';
import { DARK, LIGHT, PALETTES } from './map-palette.ts';
import { animalColour, GROUPS, type GroupKey } from './symbology.ts';

const siteCss = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');
/** A role's colour on the light page or the dark one, when it has one for each. */
const roleIn = (scheme: 'light' | 'dark', role: string) =>
  siteCss.match(new RegExp(`${role}: light-dark\\(([^,]+), ([^)]+)\\)`))?.[scheme === 'light' ? 1 : 2];
const schemes = ['light', 'dark'] as const;
const animals = Object.keys(GROUPS) as GroupKey[];

describe('the map palette (decision 155)', () => {
  describe.each(schemes)('in the %s', scheme => {
    const palette = PALETTES[scheme];

    it.each(animals)("%s has the same colour on the map as in the page's style", animal => {
      const role = animalColour(animal).slice(4, -1);
      expect(roleIn(scheme, role)).toBe(palette.marks[animal]);
    });

    it('gives every mark as #RRGGBB, which the layers make translucent', () => {
      for (const [mark, colour] of Object.entries({...palette.marks, track: palette.track.line, haulout: palette.haulout.edge}))
        expect(colour, mark).toMatch(/^#[0-9a-f]{6}$/i);
    });

    it('draws the icons a press opens in the colour of a link', () => {
      expect(roleIn(scheme, '--color-primary')).toBe(palette.icons.opens);
    });

    it('draws an unconfirmed dot the same inside on the map as in a list', () => {
      expect(roleIn(scheme, '--mark-inside')).toBe(palette.inside);
    });

    it("draws a hydrophone's hearing range in the grey of a travel line", () => {
      expect(palette.marks.heard).toBe(palette.track.line);
    });
  });

  it.each(['own', 'sub_lineage', 'members'] as const)("draws a matriline's %s reports as the legend beside the map does", kind => {
    const {light, dark} = {light: LIGHT.marks[kind], dark: DARK.marks[kind]};
    expect(siteCss).toContain(`--map-report-${kind.replace('_', '-')}: ${light === dark ? light : `light-dark(${light}, ${dark})`};`);
  });

  it('draws on the light and the dark style of one version of the basemap, which are the same but for colours', () => {
    expect(LIGHT.basemap).toBe(lightBasemap);
    expect(DARK.basemap).toBe(darkBasemap);
    expect(darkBasemap.metadata).toEqual(lightBasemap.metadata);
    expect(withoutColours(darkBasemap)).toEqual(withoutColours(lightBasemap));
  });

  it('would notice a dark style that draws a line wider, or hides a layer', () => {
    const style = (paint: object, layout: object) => withoutColours({sources: {}, layers: [{id: 'a', paint, layout}]});
    const light = style({'line-color': '#ffffff', 'line-width': 1}, {});
    expect(style({'line-color': '#000000', 'line-width': 1}, {'fill-sort-key': 1})).toEqual(light);
    expect(style({'line-color': '#ffffff', 'line-width': 2}, {})).not.toEqual(light);
    expect(style({'line-color': '#ffffff', 'line-width': 1}, {visibility: 'none'})).not.toEqual(light);
  });

  it.each(['own', 'sub_lineage', 'members'] as const)("draws a matriline's %s reports as its page's map and legend do", kind => {
    expect(siteCss).toContain(`--report-${kind.replace('_', '-')}: ${LIGHT.marks[kind]};`);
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
