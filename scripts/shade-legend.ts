/**
 * Draws docs/images/148-shade-legend.png: the shade over the basemap's deep and shallow water at a
 * few chances per km² (decision 148). The greatest opacity and the curve come from
 * src/shade.ts, the colour from src/map-palette.ts, the water's colours from the basemap's style and full strength from the forecast
 * model, so run it again when any of them changes: `node scripts/shade-legend.ts`. The notes beside
 * the values are the medians in docs/research/forecast-scores.md, "The densest water of a
 * forecast", and are written out here.
 */
import { chromium } from '@playwright/test';
import basemap from '../src/basemap-style.json' with { type: 'json' };
import { FULL_STRENGTH_PER_KM2 } from '../src/forecast-model.ts';
import { LIGHT } from '../src/map-palette.ts';
import { SHADE_OPACITY, strengthOf } from '../src/shade.ts';

const bands = (basemap.layers.find(l => l.id === 'depth_bands')!.paint as {'fill-color': unknown[]})['fill-color'];
/** The colour of the band that starts at `depth` metres in the style's `step` expression. */
const bandFrom = (depth: number) => String(depth === 0 ? bands[2] : bands[bands.indexOf(depth) + 1]);
const waters = [['deep water (200 m)', bandFrom(200)], ['shallow water (under 5 m)', bandFrom(0)]] as const;

const values: [number, string][] = [
  [0.005, 'a third of what an hour-old report reaches'],
  [0.01, 'under two thirds of what an hour-old report reaches'],
  [0.02, 'a little more than an hour-old report reaches (0.016)'],
  [0.05, 'between what a report half an hour old (0.031) and a new one (0.099) reach'],
  [FULL_STRENGTH_PER_KM2, 'full strength, more than a new report reaches (0.099)'],
];

const rows = values.map(([value, note]) => {
  const opacity = SHADE_OPACITY * strengthOf(value / FULL_STRENGTH_PER_KM2);
  const swatches = waters.map(([, water]) =>
    `<td style="background:${water}"><div style="background:rgb(${LIGHT.shade.join(' ')} / ${opacity})"></div></td>`);
  return `<tr><th>${value}${value === FULL_STRENGTH_PER_KM2 ? ' and above' : ''}</th>${swatches.join('')}<td>${note}</td></tr>`;
});

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 900, height: 100}});
await page.setContent(`<style>
  body { margin: 0; padding: 16px; font: 14px/1.4 system-ui, sans-serif; color: #222; background: #fff }
  table { border-collapse: collapse } th, td { padding: 4px 10px; text-align: left; font-weight: normal }
  td div { width: 130px; height: 34px; margin: -4px -10px; padding: 0 }
  h1 { font-size: 15px; margin: 0 0 8px }
</style>
<h1>The shade on the water, by the chance of a group being in a square kilometre of water</h1>
<p style="margin:0 0 8px">Each note compares with the densest water of a group reported once, in the median case.</p>
<table><tr><th>chance per km²</th>${waters.map(([name]) => `<th>${name}</th>`).join('')}<th></th></tr>${rows.join('')}</table>`);
await page.screenshot({path: new URL('../docs/images/148-shade-legend.png', import.meta.url).pathname, fullPage: true});
await browser.close();
