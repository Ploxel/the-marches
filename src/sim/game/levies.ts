// Levies away from home (v0.4, after EU5). Raising levies takes the men out of
// their counties' population; disbanding brings the survivors back. While a
// county's men are in the field its fields are worked by fewer hands.
import type { GameState } from "./types";

const cache = new WeakMap<GameState, { tick: number; armies: number; away: Map<number, number> }>();

/** Men of each county currently serving as levies in an army. */
export function leviesAway(state: GameState): Map<number, number> {
  const c = cache.get(state);
  if (c && c.tick === state.tick && c.armies === state.armies.length) return c.away;
  const away = new Map<number, number>();
  for (const a of state.armies) for (const [k, n] of Object.entries(a.levyFrom)) away.set(+k, (away.get(+k) ?? 0) + n);
  cache.set(state, { tick: state.tick, armies: state.armies.length, away });
  return away;
}

/** Harvest factor of a county whose men are at war: −20 % (EU5 "Raised levies"). */
export const RAISED_LEVY_YIELD = 0.8;
export function levyYield(state: GameState, county: number): number {
  return (leviesAway(state).get(county) ?? 0) >= 1 ? RAISED_LEVY_YIELD : 1;
}
