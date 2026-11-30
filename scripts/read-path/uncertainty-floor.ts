/**
 * The least uncertainty, in metres, that SalishSea.io states for an iNaturalist
 * observation of a cetacean (decision 124, salish-quqf.2). iNaturalist's own accuracy says
 * how well the observer's phone knew where the observer was. Most of these points are
 * the observer's, with the animals some distance off, so the occurrence's `accuracy` is
 * the larger of this floor and what iNaturalist states. It is our estimate and is not
 * drawn as a ring (decision 077); the Darwin Core archive leaves iNaturalist out.
 *
 * An observation is of a cetacean when its taxon is Cetacea or has Cetacea above it in
 * iNaturalist's own taxonomy (derive/inaturalist-scope.ts, writeCetaceanTaxa), so a taxon
 * the register has no entity for, such as a family, counts.
 */
import type { WaterGrid } from '../../src/sea-distance.ts';
import { onLandOrWithin } from '../../src/sea-distance.ts';

/**
 * For a point on land, or in water within NEAR_LAND_M of land: the point is most likely
 * the observer's, on shore. Nine in ten of our own sightings that record both positions
 * have the animals within 6.3 km of the observer (measured on 2026-11-30: 126 of 717
 * saved sightings). Rounded to 6 km.
 */
export const NEAR_SHORE_FLOOR_M = 6000;

/**
 * For a point in water farther than NEAR_LAND_M from land: a boat near the animals, or a
 * point placed on the map at them. About the distance a boat keeps from whales. A
 * judgement of Peter's and Claude's, not a measurement: our sample cannot separate it.
 */
export const OPEN_WATER_FLOOR_M = 1000;

/**
 * How near land makes a point likely the observer's. The mask counts ground that dries at
 * low tide as water and its cells are about 90 m, so a beach reads as water; 500 m is
 * a few cells past that blur. Peter chose it (2026-11-30) after the research note's
 * counts by distance from land ("What our own data shows").
 */
export const NEAR_LAND_M = 500;

/** The floor for a point, or null for one outside the mask's range, which has none. */
export function inaturalistCetaceanFloorM(grid: WaterGrid, lon: number, lat: number): number | null {
    const nearLand = onLandOrWithin(grid, lon, lat, NEAR_LAND_M);
    if (nearLand === null) return null;
    return nearLand ? NEAR_SHORE_FLOOR_M : OPEN_WATER_FLOOR_M;
}
