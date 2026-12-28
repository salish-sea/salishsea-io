/**
 * The picture the map shades the water with (decision 148), worked out from the forecasts file
 * (decision 149) for the groups the "Now" list names. It has no map and no page in it: it gives
 * the corners and each pixel's opacity, and obs-map.ts colours them from the map's palette and
 * hands them to MapLibre.
 */
import { forecastAt, forecastsFor, valueAt, type ForecastFile, type Shade } from './forecast.ts';
import type { NowLine } from './now-list.ts';

// The greatest opacity, the curve and the fade are first values, awaiting Peter's view
// of pictures of real days.

/** The opacity of the strongest shade. A first value. */
export const SHADE_OPACITY = 0.55;
/**
 * How strong the shade is, from 0 to 1, for a cell's chance per km² as a share of the file's
 * `full`. The square root, so that a group reported some time ago can still be seen. A first
 * value.
 */
export const strengthOf = (share: number): number => Math.sqrt(Math.min(1, Math.max(0, share)));
/** A line's shade weakens to nothing over this long before the line leaves the list. A first value. */
export const FADE_MINUTES = 10;

export type ShadePicture = {
  /** The corners' longitude and latitude: top left, top right, bottom right, bottom left. */
  coordinates: [[number, number], [number, number], [number, number], [number, number]],
  width: number,
  height: number,
  /** Each pixel's opacity, 0 to 255, rows north to south. The map gives it the colour ({@link shadePixels}). */
  opacity: Uint8ClampedArray<ArrayBuffer>,
};

/** The picture's pixels in one colour: red, green, blue and alpha, not premultiplied, as `ImageData` holds them. */
export function shadePixels({opacity}: ShadePicture, colour: readonly [number, number, number]): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(opacity.length * 4);
  opacity.forEach((alpha, i) => { if (alpha) pixels.set([...colour, alpha], i * 4); });
  return pixels;
}

/** A latitude's height on the map (Web Mercator), in radians of the equator, and back. */
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const latitudeAt = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;

/** The shades to draw at `nowMs`, each with how far its line has faded, from 0 (gone) to 1. */
function shadesFor(file: ForecastFile, lines: readonly NowLine[], nowMs: number): {shade: Shade, fade: number}[] {
  return lines.flatMap(line => {
    const fade = Math.min(1, (line.goneAtMs - nowMs) / (FADE_MINUTES * 60_000));
    if (fade <= 0) return [];
    const forecasts = forecastsFor(file, line.segmentOrKey);
    // The page has a report the file was made without, so an old forecast would be drawn away
    // from the new dot: none of the segment's is drawn until the file catches up.
    if (line.reportedToMs !== undefined && line.reportedToMs > Math.max(...forecasts.map(f => Math.round(f.at * 1000))))
      return [];
    return forecasts.flatMap(forecast => {
      // Before its `at`, as on a device whose clock runs slow, this is the first moment.
      const shade = forecastAt(file, forecast, nowMs);
      return shade?.perKm2.some(v => v > 0) ? [{shade, fade}] : [];
    });
  });
}

/**
 * The picture of every line's shade at `nowMs`, the stronger where two overlap, or null where
 * there is nothing to shade. `linked` says the page's clock is a moment its address asks for,
 * which has no shade: the file says where groups may be now (decisions 148 and 149).
 *
 * A pixel is a cell of the file's grid across. Down, the rows are evenly spaced on the map, which
 * stretches a picture evenly between its corners, and each reads the grid row its latitude falls
 * in. A clear cell runs round the edge, because the map repeats a picture's edge pixel outwards
 * when it smooths.
 */
export function shadePicture(file: ForecastFile | null, lines: readonly NowLine[], nowMs: number, linked: boolean): ShadePicture | null {
  if (!file || linked || file.full <= 0) return null;
  const shades = shadesFor(file, lines, nowMs);
  if (!shades.length) return null;

  const windows = shades.map(({shade}) => shade.window);
  const west = Math.min(...windows.map(([col]) => col)) - 1;
  const north = Math.min(...windows.map(([, row]) => row)) - 1;
  const east = Math.max(...windows.map(([col, , cols]) => col + cols)) + 1;
  const south = Math.max(...windows.map(([, row, , rows]) => row + rows)) + 1;

  const [gridWest, , , gridNorth] = file.grid.bbox;
  const [cellWidth, cellHeight] = file.grid.cell;
  const westLon = gridWest + west * cellWidth, eastLon = gridWest + east * cellWidth;
  const northLat = gridNorth - north * cellHeight, southLat = gridNorth - south * cellHeight;
  const top = mercatorY(northLat), bottom = mercatorY(southLat);

  const width = east - west;
  // Enough rows that the southernmost cells, the shortest on the map, still get one each. The
  // hundredth keeps a small window, whose cells are all about one height, at a row a cell.
  const height = Math.ceil((top - bottom) / (mercatorY(southLat + cellHeight) - bottom) - 0.01);
  const alphas = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const lat = latitudeAt(top - (y + 0.5) * (top - bottom) / height);
    const row = Math.floor((gridNorth - lat) / cellHeight);
    for (let x = 0; x < width; x++) {
      let opacity = 0;
      for (const {shade, fade} of shades)
        opacity = Math.max(opacity, SHADE_OPACITY * strengthOf(valueAt(shade, west + x, row) / file.full) * fade);
      if (opacity > 0)
        alphas[y * width + x] = Math.round(opacity * 255);
    }
  }
  return {
    coordinates: [[westLon, northLat], [eastLon, northLat], [eastLon, southLat], [westLon, southLat]],
    width, height, opacity: alphas,
  };
}
