/**
 * The shade on the water (decision 148) lands where the forecasts file says, in a real browser
 * and a real MapLibre: a file with one cell, a fixed clock, and the screen's pixels round that
 * cell. It serves every file the page reads itself, and takes only the basemap from the network.
 *
 *     pnpm exec playwright test e2e/shade.spec.ts
 */
import { test, expect, type Page } from '@playwright/test';
import { DARK, LIGHT } from '../src/map-palette.ts';

// The post-deploy smoke run sets BASE_URL and has no dev server: these files are not production's.
test.skip(!!process.env['BASE_URL'], 'runs against the local dev server only');

const NOW = new Date('2026-12-22T15:30:00-08:00');
const AT = NOW.getTime() / 1000 - 180;

// A quarter of `full`, which is drawn at half strength.
const VALUE = 250;
const OPACITY = 0.55 * 0.5;

// Open water in the Strait of Juan de Fuca. The one cell is the north-west corner of a window of
// five by five, so that a picture flipped either way, or shifted, puts it somewhere else.
const GRID = {bbox: [-124, 47, -122, 49], cell: [0.006, 0.004], cols: 333, rows: 500};
const COL = 75, ROW = 187;
const CELL_LON = GRID.bbox[0]! + (COL + 0.5) * GRID.cell[0]!;
const CELL_LAT = GRID.bbox[3]! - (ROW + 0.5) * GRID.cell[1]!;

/** Web Mercator metres, which the address carries. */
const METRES_PER_RADIAN = 6378137;
const x = (lon: number) => lon * Math.PI / 180 * METRES_PER_RADIAN;
const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * METRES_PER_RADIAN;
/** The address's zoom, one above MapLibre's (src/map-view.ts). A cell is about 50 pixels. */
const ZOOM = 13.5;
/** Screen pixels to a metre of Web Mercator: MapLibre's world is 512 pixels wide at zoom 0. */
const PIXELS_PER_METRE = 512 * 2 ** (ZOOM - 1) / (2 * Math.PI * METRES_PER_RADIAN);

const report = {
  id: 'maplify:1', segment: 'maplify:1', observed_at: new Date(AT * 1000).toISOString(), observed_until: null,
  // Reported 15 km east of the cell, out of view, so no mark or ring lies over the pixels read.
  location: {lon: -123.35, lat: 48.25}, place: 'Strait of Juan de Fuca', landmark: null,
  taxon: {entity_id: null, species_id: 41521, scientific_name: 'Orcinus orca', vernacular_name: 'Killer whale'},
  identifiers: [], photos: [], behaviour: [], activity: [], absent: [], identified_as: [], accuracy: null, body: null, count: null,
  attribution: 'Test', provider: 'Maplify', provider_slug: 'maplify', collection: null, organization: null, organization_url: null,
  observer: null, observed_from: null, contributor_id: null, source_url: null, url: null, vitality: null, certainty: null,
  direction: null, group_part: null, confirmation: 'confirmed', disagreements: 0,
};

const forecasts = {
  version: 1, model: 'one cell', grid: GRID, unit: 0.0001, full: 0.1, holds: 0.95, horizons: [0, 90],
  forecasts: [{key: `report:${report.id}`, segment: report.segment, at: AT,
    moments: [0, 90].map(() => ({window: [COL, ROW, 5, 5], cells: [VALUE, ...Array<number>(24).fill(0)]}))}],
};

/** The red, green and blue of the screen at a distance east and south of the middle of the map. */
async function colours(page: Page, decoder: Page, offsets: [number, number][]) {
  const box = (await page.locator('obs-map #map').boundingBox())!;
  const shot = (await page.screenshot()).toString('base64');
  return decoder.evaluate(async ({shot, points}) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), c => c.charCodeAt(0))], {type: 'image/png'}));
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return points.map(([px, py]) => [...context.getImageData(px!, py!, 1, 1).data.slice(0, 3)]);
  }, {shot, points: offsets.map(([east, south]) => [Math.round(box.x + box.width / 2 + east), Math.round(box.y + box.height / 2 + south)])});
}

/** Water is bluer than it is red; the shade takes it the other way, or near it. */
const isReddened = ([r, , b]: number[]) => r! > b! - 30;

for (const [scheme, {shade: RED}] of [['light', LIGHT], ['dark', DARK]] as const) test(`one cell of forecast is shaded where it is, and nowhere two cells off, on the ${scheme} map`, async ({page, context}) => {
  await page.addInitScript(scheme => { localStorage.setItem('theme', scheme); }, scheme);
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));

  await page.clock.setFixedTime(NOW);
  await page.route('**/api/**', route => route.fulfill({json: null}));
  const files: Record<string, unknown> = {
    'manifest.json': {version: 1, snapshot_taken_at: NOW.toISOString(), covered_through: '2026-12-22'},
    'days/2026-12-22.json': [report],
    'stretches/2026-12-22.json': {hydrophones: [], stretches: [], species: {}},
    'brief/2026-12.json': {things: {}, days: {}},
    'animal-names.json': [],
    'forecasts.json': forecasts,
  };
  await page.route('**/read-path/**', route => {
    const file = new URL(route.request().url()).pathname.replace('/read-path/', '');
    // Another day, or another month's counts: nothing in it.
    return route.fulfill({json: files[file] ?? (file.startsWith('calendar/') ? {} : [])});
  });

  await page.goto(`/?d=2026-12-22&x=${x(CELL_LON)}&y=${y(CELL_LAT)}&z=${ZOOM}`);

  const decoder = await context.newPage();
  const atMiddle = async () => isReddened((await colours(page, decoder, [[0, 0]]))[0]!);
  await expect.poll(atMiddle, {timeout: 30_000, message: 'the cell is reddened'}).toBe(true);

  const cellEast = (x(CELL_LON + GRID.cell[0]!) - x(CELL_LON)) * PIXELS_PER_METRE;
  const cellNorth = (y(CELL_LAT + GRID.cell[1]!) - y(CELL_LAT)) * PIXELS_PER_METRE;
  const [middle, ...around] = await colours(page, decoder,
    [[0, 0], [0, -2 * cellNorth], [0, 2 * cellNorth], [2 * cellEast, 0], [-2 * cellEast, 0]]);
  expect(around.map(isReddened), `north, south, east and west: ${JSON.stringify(around)}`).toEqual([false, false, false, false]);

  // The middle is the water with red over it at the cell's opacity, neither darker, as it would be
  // with its pixels premultiplied twice, nor paler.
  const water = around[0]!;
  const expected = water.map((channel, i) => (1 - OPACITY) * channel + OPACITY * RED[i]!);
  middle!.forEach((channel, i) => expect(Math.abs(channel - expected[i]!), `${middle} is near ${expected}`).toBeLessThan(10));
  // Half a cell east, where the map smooths to the clear cell, is between the two, with no pale fringe.
  const [edge] = await colours(page, decoder, [[cellEast / 2, 0]]);
  edge!.forEach((channel, i) => {
    expect(channel).toBeGreaterThanOrEqual(Math.min(middle![i]!, water[i]!) - 3);
    expect(channel).toBeLessThanOrEqual(Math.max(middle![i]!, water[i]!) + 3);
  });

  await page.screenshot({path: `e2e/screenshots/shade-one-cell-${scheme}.png`});
  expect(errors, 'console errors').toEqual([]);
});
