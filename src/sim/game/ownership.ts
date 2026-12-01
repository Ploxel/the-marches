// v0.5: per-realm casilla lists, cached until ownership changes. With 33k casillas,
// scanning the whole owner array per realm per day was most of the simulation's time.
import type { GameState } from "./types";

const version = new WeakMap<Uint16Array, number>();
const cache = new WeakMap<Uint16Array, { ver: number; lists: Map<number, number[]> }>();

/** Call whenever state.countyOwner changes (territory.ts does). */
export function bumpOwnership(state: GameState): void {
  version.set(state.countyOwner, (version.get(state.countyOwner) ?? 0) + 1);
}

/** The casillas a realm owns, ascending (shared array — don't mutate). */
export function casillasOf(state: GameState, realmId: number): readonly number[] {
  const o = state.countyOwner;
  const ver = version.get(o) ?? 0;
  let hit = cache.get(o);
  if (!hit || hit.ver !== ver) {
    const lists = new Map<number, number[]>();
    for (let i = 0; i < o.length; i++) {
      const r = o[i]!;
      if (!r) continue;
      let l = lists.get(r);
      if (!l) lists.set(r, (l = []));
      l.push(i);
    }
    hit = { ver, lists };
    cache.set(o, hit);
  }
  return hit.lists.get(realmId) ?? EMPTY;
}
const EMPTY: readonly number[] = [];
