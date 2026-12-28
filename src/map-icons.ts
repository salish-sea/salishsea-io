/**
 * The map's SVG icons in a palette's colours, for the map and for the layer menu, which is its
 * legend. Each file in src/assets draws its plate in `var(--plate)` and its lines in `var(--ink)`.
 */
import travelArrow from './assets/travel-arrow.svg?raw';
import hydrophone from './assets/hydrophone-default.svg?raw';
import hydrophoneSelected from './assets/hydrophone-selected.svg?raw';
import salmonCountingSite from './assets/salmon-counting-site.svg?raw';
import viewingLocation from './assets/viewing-location.svg?raw';
import type { MapPalette } from './map-palette.ts';

/** An icon as an image's address, its colours set on its root element. */
function icon(svg: string, plate: string, ink: string): string {
  if (!svg.includes('<svg ')) throw new Error('an icon with no <svg> tag to colour');
  const coloured = svg.replace('<svg ', `<svg style="--plate: ${plate}; --ink: ${ink}" `);
  return `data:image/svg+xml,${encodeURIComponent(coloured)}`;
}

/** Each icon's address, by the name the map's layers know it by. */
export const mapIcons = ({icons, inside, track}: MapPalette) => ({
  'travel-arrow': icon(travelArrow, inside, track.line),
  hydrophone: icon(hydrophone, icons.plate, icons.opens),
  'hydrophone-selected': icon(hydrophoneSelected, icons.plate, icons.opens),
  salmon: icon(salmonCountingSite, icons.plate, icons.opens),
  viewpoint: icon(viewingLocation, icons.plate, icons.viewpoint),
});
