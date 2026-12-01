/**
 * The uncertainty, in metres, that SalishSea.io states where the source states none or
 * states the observer's own (decision 124, salish-quqf.2, salish-quqf.10). Two uses.
 *
 * For an iNaturalist observation of a cetacean, the least it is. iNaturalist's own accuracy says
 * how well the observer's phone knew where the observer was. Most of these points are
 * the observer's, with the animals some distance off, so the occurrence's `accuracy` is
 * the larger of this floor and what iNaturalist states. It is our estimate and is not
 * drawn as a ring (decision 077); the Darwin Core archive leaves iNaturalist out.
 *
 *
 * For a Maplify occurrence, the value itself, by who placed the point (the collection's
 * `maplify_placement` in data/reference/collections.tsv) and, for a point from the public's
 * phones, where it is: maplifyUncertainty below.
 *
 * An observation is of a cetacean when its taxon is Cetacea or has Cetacea above it in
 * iNaturalist's own taxonomy (derive/inaturalist-scope.ts, writeCetaceanTaxa), so a taxon
 * the register has no entity for, such as a family, counts.
 */
import type { LonLat, WaterGrid } from '../../src/sea-distance.ts';
import { onLandOrWithin } from '../../src/sea-distance.ts';
import { seawardOf } from './seaward.ts';

/**
 * For a point on land, or in water within NEAR_LAND_M of land, that we cannot place the
 * animals from: the point is most likely the observer's, on shore. Nine in ten of our own
 * sightings that record both positions have the animals within 6.3 km of the observer
 * (measured on 2026-11-30: 126 of 717 saved sightings). Rounded to 6 km, at the point.
 * The point is outside the water mask, or on land with no water within 1,100 m, or there is
 * no mask; or the animal is not a cetacean, or an iNaturalist point states over 3,000 m.
 */
export const NEAR_SHORE_FLOOR_M = 6000;

/**
 * For such a point that we can place the animals from (seaward.ts): the radius round the
 * place they are put, about 900 m seaward of the point. Measured against the same track's
 * sightings within ten minutes (183 pairs; research note "Joining and drawing tracks when
 * reports are areas", "Reports differ in kind"): the animals were a median 1.34 km from the
 * point and nine in ten within 3.0 km. Peter's decision of 2026-11-30. The pairs are mostly
 * where people watch, so it is our estimate.
 */
export const NEAR_SHORE_PLACED_M = 3000;

/**
 * An iNaturalist point whose stated accuracy is over this is not moved: iNaturalist gives a large
 * accuracy for a position its observer obscured or only knew coarsely, which is not an observer's
 * fix on a shore. Peter's decision, 2026-11-30 (`salish-quqf.12`). The same number as the radius
 * round a placed position, so a stated value at or under it is one the placement would not exceed.
 */
export const PLACED_MAX_STATED_M = NEAR_SHORE_PLACED_M;

/**
 * For a point in water farther than NEAR_LAND_M from land: a boat near the animals, or a
 * point placed on the map at them. About the distance a boat keeps from whales. A
 * judgement of Peter's and Claude's, not a measurement: our sample cannot separate it.
 * Peter set it at 1,500 m on 2026-11-30, from 1,000 m, so that one number serves an
 * iNaturalist cetacean and a Maplify point from the public's phone alike.
 */
export const OPEN_WATER_FLOOR_M = 1500;

/**
 * For a Maplify point that the reporting organization's staff placed at the animals
 * (Orca Network's, Cascadia Research Collective's and the small groups'), wherever it is:
 * 1,500 m. This is Peter's judgement (2026-11-30) that Orca Network's staff place points
 * with good judgement and context. It is not a measurement. The 5,000 m it replaces came
 * from how far their points sit from a place the report's text names, which is not
 * their error, and in central Puget Sound a 5 km circle reached both shores.
 */
export const STAFF_PLACED_M = 1500;

/**
 * How near land makes a point likely the observer's. The mask counts ground that dries at
 * low tide as water and its cells are about 90 m, so a beach reads as water; 500 m is
 * a few cells past that blur. Peter chose it (2026-11-30) after the research note's
 * counts by distance from land ("What our own data shows").
 */
export const NEAR_LAND_M = 500;

/**
 * Whether the animals may be placed at a position: it lies in one of the basemap's named water
 * regions (water-regions.ts), which the build loads to name each occurrence's place. The mask
 * counts some rivers as sea (the Columbia; the lower Snohomish and Stillaguamish, which an
 * observer's point may stand beside), and a region test leaves out the water that has no name on
 * the map. A caller passes null for an animal that is not placed (not a cetacean, or an iNaturalist
 * point stating over PLACED_MAX_STATED_M) and for a build with no region list: it cannot tell
 * salt water from fresh, so it does not place, as a build with no mask does not.
 */
export type Placeable = (at: LonLat) => boolean;

/**
 * The rule by position, which an iNaturalist cetacean and a Maplify point from the public's
 * phones share. On land or within NEAR_LAND_M of it the point is most likely the observer's:
 * the animals are placed about 900 m seaward of it (`placedAt`, seaward.ts) with
 * NEAR_SHORE_PLACED_M; where they cannot be, 6,000 m at the point. Farther out, 1,500 m at the
 * point. Null outside the mask's range, where we cannot tell. `placeableAt` is null where the
 * animals are not placed: for an animal on shore legitimately (a seal, a sea lion), whose point is
 * where the report says, and in a build with no water regions.
 */
export function uncertaintyByPosition(grid: WaterGrid, lon: number, lat: number, placeableAt: Placeable | null):
    {metres: number, basis: 'near-shore-seaward', placedAt: LonLat} | {metres: number, basis: 'near-shore' | 'open-water', placedAt?: undefined} | null {
    const nearLand = onLandOrWithin(grid, lon, lat, NEAR_LAND_M);
    if (nearLand === null) return null;
    if (!nearLand) return {metres: OPEN_WATER_FLOOR_M, basis: 'open-water'};
    const seaward = placeableAt ? seawardOf(grid, lon, lat) : null;
    return seaward && placeableAt!(seaward.at) ? {metres: NEAR_SHORE_PLACED_M, basis: 'near-shore-seaward', placedAt: seaward.at}
                   : {metres: NEAR_SHORE_FLOOR_M, basis: 'near-shore'};
}

/**
 * The floor for an iNaturalist cetacean's point, and where the animals are placed when the
 * rule moves them; null for one outside the mask's range, which has none.
 */
export function inaturalistCetaceanFloor(grid: WaterGrid, lon: number, lat: number, statedM: number | null, placeableAt: Placeable | null): {metres: number, placedAt?: LonLat} | null {
    // A stated accuracy over PLACED_MAX_STATED_M says the position is obscured or coarse, not an
    // observer's fix: it stays where it is, and the floor is today's.
    const found = uncertaintyByPosition(grid, lon, lat, statedM === null || statedM <= PLACED_MAX_STATED_M ? placeableAt : null);
    return found && (found.placedAt ? {metres: found.metres, placedAt: found.placedAt} : {metres: found.metres});
}

/** Who placed a Maplify point, as `maplify_placement` in collections.tsv says. */
export type Placement = 'staff' | 'public';

/**
 * Why a Maplify point has the uncertainty it has, one value for each case of the rule.
 * Kept beside the value (build.occurrences.accuracy_basis) so the archive can say which
 * case applied without applying the rule a second time.
 *
 * - `staff`: placed by the reporting organization's staff.
 * - `near-shore-seaward`: from the public's phones, on land or in water within NEAR_LAND_M of
 *   land, and the animals are placed about 900 m seaward of the point (seaward.ts), which
 *   becomes the observer's.
 * - `near-shore`: the same, where they cannot be placed: the point is outside the mask, or on
 *   land with no water within 1,100 m, or the animal is not a cetacean, or an iNaturalist point states
 *   over 3,000 m, or the build has no water regions, or the seaward position is not in a named water
 *   region, or is too near the point or too near land (seaward.ts). The build without a mask is
 *   `position-unknown`, below.
 * - `open-water`: from the public's phones, in water farther out.
 * - `no-collection`: a report filed under no collection, whose point we read by position as for
 *   the public's phones, since we don't know who placed it. Recorded whatever the position.
 * - `no-collection-seaward`: the same, where the point is near shore and the animals are placed
 *   seaward of it, as for `near-shore-seaward`.
 * - `position-unknown`: from the public's phones, where we cannot tell how far from land
 *   the point is: outside the water mask's range, or the build has no water mask.
 */
export type AccuracyBasis = 'staff' | 'near-shore-seaward' | 'near-shore' | 'open-water' | 'position-unknown' | 'no-collection' | 'no-collection-seaward';

/**
 * The uncertainty of a Maplify point and why, for a report filed under no collection too: we
 * don't know who placed its point, so it is read as a public's phone's is. When the animals are
 * placed seaward of the point, where. Only a cetacean is placed (the caller passes `placeableAt` as null
 * for another animal, by the test the iNaturalist arm uses): it keeps the shore value at its point.
 */
export function maplifyUncertainty(placement: Placement | null, grid: WaterGrid | null,
    lon: number, lat: number, placeableAt: Placeable | null): {metres: number, basis: AccuracyBasis, placedAt?: LonLat} {
    if (placement === 'staff') return {metres: STAFF_PLACED_M, basis: 'staff'};
    // The public's phones. Where we cannot tell the point's distance from land, the wide value:
    // the point is most likely the observer's, and claiming less would be unearned.
    const byPosition = grid === null ? null : uncertaintyByPosition(grid, lon, lat, placeableAt);
    const found: {metres: number, basis: AccuracyBasis, placedAt?: LonLat} = byPosition ?? {metres: NEAR_SHORE_FLOOR_M, basis: 'position-unknown'};
    // We don't know who placed a point filed under no collection (about a third are on land, and
    // the archive already labels them Whale Alert (Global)), so the cautious rule applies.
    if (placement !== null) return found;
    const basis = found.placedAt ? 'no-collection-seaward' : 'no-collection';
    return found.placedAt ? {metres: found.metres, basis, placedAt: found.placedAt} : {metres: found.metres, basis};
}
