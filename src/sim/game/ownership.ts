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

export const ownershipVersion = (state: GameState) => version.get(state.countyOwner) ?? 0;

const reachCache = new WeakMap<Uint16Array, { ver: number; by: Map<string, Map<number, number>> }>();
/**
 * v0.5 AI ambition: cells of other realms within `reach` steps of the `bloc`'s land, crossing only
 * unclaimed land (1 = bordering), with their depth. Realms across a strip of wild land can fight.
 */
export function foreignInReach(state: GameState, bloc: readonly number[], reach: number): Map<number, number> {
  const o = state.countyOwner;
  const ver = version.get(o) ?? 0;
  let hit = reachCache.get(o);
  if (!hit || hit.ver !== ver) reachCache.set(o, (hit = { ver, by: new Map() }));
  const key = `${reach}:${bloc.join(",")}`;
  const done = hit.by.get(key);
  if (done) return done;
  const mine = new Set(bloc);
  const out = new Map<number, number>();
  const seen = new Set<number>();
  let frontier: number[] = [];
  for (const r of bloc) for (const c of casillasOf(state, r)) {
    seen.add(c);
    frontier.push(c);
  }
  for (let d = 1; d <= reach && frontier.length; d++) {
    const next: number[] = [];
    for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      const w = o[nb]!;
      if (!w) next.push(nb); // wild land: keep walking
      else if (!mine.has(w)) out.set(nb, d);
    }
    frontier = next;
  }
  hit.by.set(key, out);
  return out;
}
