/** The hand-labelled days (scripts/read-path/fixtures/tracks/), scored: a party's reports by label. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { WaterGrid } from '../../src/sea-distance.ts';
import { noneDropped, partyCases, type Dropped } from './cases.ts';
import type { DistanceTable } from './measured.ts';
import { scoreCase, type Scored } from './score.ts';

const DIR = path.join(import.meta.dirname, '../read-path/fixtures/tracks');

export function scoreLabelledDays(grid: WaterGrid, table: DistanceTable): {days: number, dates: string[], scored: Scored[], dropped: Dropped} {
    const days = readdirSync(DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    const dropped = noneDropped();
    const scored = days.flatMap(file =>
        partyCases(grid, file.slice(0, -5), JSON.parse(readFileSync(path.join(DIR, file), 'utf8')), dropped)
            .map(c => scoreCase(grid, table, c)));
    return {days: days.length, dates: days.map(f => f.slice(0, -5)), scored, dropped};
}
