/** The moments at which scripts/forecast/replay.ts replays a date: the ticks of a Pacific day's clock. */
import { inObservationZone } from '../../src/constants.ts';

export const STEP_MIN = 5;

/** Every step from the date's Pacific midnight to the next, the next left out, in milliseconds. */
export function stepsOfDay(date: string): number[] {
    // 20:00 UTC is within the date on the Pacific clock, summer and winter.
    const start = inObservationZone(`${date}T20:00:00Z`).startOfDay();
    const end = start.add({days: 1}).epochMilliseconds;
    const steps: number[] = [];
    for (let at = start.epochMilliseconds; at < end; at += STEP_MIN * 60_000) steps.push(at);
    return steps;
}
