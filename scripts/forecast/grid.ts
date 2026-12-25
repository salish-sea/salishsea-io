/**
 * The 500 m cells a forecast puts its chance on: a square of samples centred on the last
 * report, each read from the 90 m cell of the water mask it falls in, as the reach grid of
 * draft PR 858 samples them.
 */
import { waterDistanceField, type LonLat, type WaterGrid } from '../../src/sea-distance.ts';

export const CELL_M = 500;
export const CELL_KM2 = (CELL_M / 1000) ** 2;

export const METRES_PER_DEGREE_LAT = 110_574;
export const METRES_PER_DEGREE_LON_AT_EQUATOR = 111_320;

export type Cells = {
    centre: LonLat,
    /** Samples from the centre to each edge; the square is `2 * half + 1` on a side. */
    half: number,
    size: number,
    /** A sample's longitude and latitude steps. */
    step: [number, number],
    /** 1 where the sample's 90 m cell is water. */
    water: Uint8Array,
};

export function cellsAround(grid: WaterGrid, centre: LonLat, radiusM: number): Cells {
    const half = Math.ceil(radiusM / CELL_M), size = 2 * half + 1;
    const step: [number, number] = [
        CELL_M / (METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(centre[1] * Math.PI / 180)),
        CELL_M / METRES_PER_DEGREE_LAT,
    ];
    const cells: Cells = {centre, half, size, step, water: new Uint8Array(size * size)};
    for (let k = 0; k < size * size; k++) {
        const [lon, lat] = pointOf(cells, k);
        cells.water[k] = grid.isWater(lon, lat) ? 1 : 0;
    }
    return cells;
}

export function pointOf({centre, half, size, step}: Cells, k: number): LonLat {
    return [centre[0] + (k % size - half) * step[0], centre[1] + (Math.floor(k / size) - half) * step[1]];
}

/** The sample holding the point, or -1 outside the square. */
export function cellAt({centre, half, size, step}: Cells, point: LonLat): number {
    const i = Math.round((point[0] - centre[0]) / step[0]) + half, j = Math.round((point[1] - centre[1]) / step[1]) + half;
    return i < 0 || j < 0 || i >= size || j >= size ? -1 : j * size + i;
}

/** Metres in a straight line from a point to every sample. */
export function lineDistances(cells: Cells, from: LonLat): Float64Array {
    const kx = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos(from[1] * Math.PI / 180);
    return Float64Array.from({length: cells.size * cells.size}, (_, k) => {
        const [lon, lat] = pointOf(cells, k);
        return Math.hypot((lon - from[0]) * kx, (lat - from[1]) * METRES_PER_DEGREE_LAT);
    });
}

/** Metres by water from a point, out to `radiusM`: at any point, and at every sample. Infinity where not reached. */
export type WaterDistances = {at: (point: LonLat) => number, cells: (cells: Cells) => Float64Array};

export function waterDistances(grid: WaterGrid, from: LonLat, radiusM: number): WaterDistances {
    const field = waterDistanceField(grid, from, radiusM);
    const at = (point: LonLat) => {
        if (!field) return Infinity;
        const col = Math.floor(grid.colAt(point[0])) - field.c0, row = Math.floor(grid.rowAt(point[1])) - field.r0;
        return col < 0 || row < 0 || col >= field.w || row >= field.h ? Infinity : field.metres[row * field.w + col]!;
    };
    return {at, cells: cells => Float64Array.from({length: cells.size * cells.size}, (_, k) => at(pointOf(cells, k)))};
}
