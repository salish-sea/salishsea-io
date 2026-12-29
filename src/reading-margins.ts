/**
 * How far a reading of a named place reaches, which the build's areas
 * (scripts/read-path/reading-area.ts) and the review page (src/review-day.ts) share.
 */

/**
 * The margin round a place's shape, in km, by its kind: the distance within which nine in ten of
 * Orca Network's staff placed the reports that name a place of that kind as where the animals were,
 * measured to an island's outline or a water's region and otherwise to the place's point. Measured
 * on 2026-12-02 over the staff-points set (scripts/read-path/fixtures/staff-points/), leaving out
 * readings more than 20 km off, which are the finder's mistakes rather than the staff's offsets: a
 * curator corrects those, and a margin wide enough to hold them would claim far too much for every
 * other reading. A town's margin is the widest because its point is the town's middle, inland,
 * while reports of it are on the water off its shore (salish-i1a.3.18.2).
 */
export const MARGIN_KM: Readonly<Record<string, number>> = {
    water: 2.5, island: 2.8, point: 3.7, community: 3.6, park: 4.1, nature_reserve: 4.1, ferry_terminal: 4.2,
    town: 6.1, village: 6.1, hamlet: 6.1, city: 6.1,
    // Andrews Bay and the other bays from GNIS (decision 119): a water with only a point
    bay: 2.5,
    // A town measured from its waterfront, not its point (decision 131). Chosen by Peter on 2026-12-02
    // from maps of nine towns' areas at 1 to 3.5 km, as the margin of "between" was: 2 km holds 37 of
    // the staff's 57 points for those towns (3.5 km, nine in ten, holds 49 but reaches across
    // Possession Sound from Mukilteo to Clinton). Many of the points outside name a ferry crossing,
    // not the town ("in the Mukilteo/Clinton ferry lanes"), which is a reading of its own.
    waterfront: 2,
};

/**
 * How far a ferry crossing's area reaches from the line between its terminals (salish-i1a.3.18.4):
 * a report "in the Mukilteo/Clinton ferry lanes" places the animals somewhere along the crossing.
 */
export const ROUTE_MARGIN_KM = 1;

/**
 * For a Maplify point that the reporting organization's staff placed at the animals
 * (Orca Network's, Cascadia Research Collective's and the small groups'), wherever it is:
 * 1,500 m. This is Peter's judgement (2026-11-30) that Orca Network's staff place points
 * with good judgement and context. It is not a measurement. The 5,000 m it replaces came
 * from how far their points sit from a place the report's text names, which is not
 * their error, and in central Puget Sound a 5 km circle reached both shores.
 * A point a curator puts by hand on the review page claims the same.
 */
export const STAFF_PLACED_M = 1500;
