/**
 * The memory one group's forecast takes, measured in a process of its own: given a case and the
 * settings as JSON on standard input, it loads the mask, makes the forecast and
 * prints the process's peak size before and after, in MB. run.ts runs it.
 */
import { readFileSync } from 'node:fs';

import { forecastsFileText, makeForecast } from '../../src/forecast-model.ts';
import { wholeWaterGrid } from './fetch.ts';

const {c, settings} = JSON.parse(readFileSync(0, 'utf8'));
const grid = await wholeWaterGrid();
const peakMb = () => Math.round(process.resourceUsage().maxRSS / 1024);
const loadedMb = peakMb();
forecastsFileText(grid, [makeForecast(grid, c, settings)]);
console.log(JSON.stringify({loadedMb, peakMb: peakMb()}));
