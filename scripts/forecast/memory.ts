/**
 * The memory one group's forecast takes, measured in a process of its own: given a case, the
 * settings and the horizons as JSON on standard input, it loads the mask, makes the forecast and
 * prints the process's peak size before and after, in MB. run.ts runs it.
 */
import { readFileSync } from 'node:fs';

import { wholeWaterGrid } from './fetch.ts';
import { makeForecast } from './fixed.ts';

const {c, settings, horizons} = JSON.parse(readFileSync(0, 'utf8'));
const grid = await wholeWaterGrid();
const peakMb = () => Math.round(process.resourceUsage().maxRSS / 1024);
const loadedMb = peakMb();
makeForecast(grid, c, settings, horizons);
console.log(JSON.stringify({loadedMb, peakMb: peakMb()}));
