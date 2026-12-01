// v0.5 castles (user, 2026-12-01): a castle is a cost, not a town. It can stand
// anywhere you hold (not next to another castle), costs a fixed price and monthly
// upkeep, holds few people and doesn't count toward the domain limit. While it
// stands, enemies can't occupy or besiege your casillas within two steps of it:
// they must take the castle first.
import { MinHeap } from "./heap";
import { blocOf } from "./territory";
import { casillasOf } from "./ownership";
import type { County, GameState, Holding } from "./types";

export const CASTLE_COST = 150;
export const CASTLE_UPKEEP = 1.5; // gold/month per castle, ×(1 + 0.5 per level above the first)
export const CASTLE_RANGE = 2; // casilla steps by land

export const isTownHolding = (h: Holding) => h.kind !== "castle";
export const standingCastle = (c: County) => c.holdings.find((h) => h.kind === "castle" && h.daysLeft <= 0);

/** Castles of a realm (standing or building). */
export function castlesOf(state: GameState, realm: number): Holding[] {
  const out: Holding[] = [];
  for (const c of casillasOf(state, realm)) for (const h of state.counties[c]!.holdings) if (h.kind === "castle") out.push(h);
  return out;
}

export function castleUpkeep(state: GameState, realm: number): number {
  return castlesOf(state, realm).reduce((s, h) => s + CASTLE_UPKEEP * (1 + 0.5 * ((h.level ?? 1) - 1)), 0);
}

/**
 * The casilla of a castle that shields `casilla` for its owner: a standing castle of the owner's bloc,
 * not occupied, within CASTLE_RANGE steps by land (the castle's own casilla is besieged normally).
 */
export function castleCover(state: GameState, casilla: number): number {
  const owner = state.countyOwner[casilla]!;
  if (!owner) return -1;
  const bloc = new Set(blocOf(state, owner));
  const dist = new Map<number, number>([[casilla, 0]]);
  const heap = new MinHeap();
  heap.push(0, casilla);
  while (heap.size) {
    const c = heap.pop()!;
    const d = dist.get(c)!;
    if (c !== casilla && bloc.has(state.countyOwner[c]!) && !state.counties[c]!.occupier && standingCastle(state.counties[c]!)) return c;
    if (d >= CASTLE_RANGE) continue;
    for (const l of state.links[c]!) {
      if (l.sea || dist.has(l.to)) continue;
      dist.set(l.to, d + 1);
      heap.push(d + 1, l.to);
    }
  }
  return -1;
}

const shieldCache = new WeakMap<GameState, { tick: number; set: Set<number> }>();

/** Every casilla shielded by a castle right now (cached per day; for the AI's target search). */
export function shieldedCasillas(state: GameState): Set<number> {
  const hit = shieldCache.get(state);
  if (hit && hit.tick === state.tick) return hit.set;
  const set = new Set<number>();
  for (let c = 0; c < state.counties.length; c++) {
    const owner = state.countyOwner[c]!;
    if (!owner || state.counties[c]!.occupier || !standingCastle(state.counties[c]!)) continue;
    const bloc = new Set(blocOf(state, owner));
    let frontier = [c];
    const seen = new Set(frontier);
    for (let d = 0; d < CASTLE_RANGE; d++) {
      const next: number[] = [];
      for (const x of frontier) for (const l of state.links[x]!) {
        if (l.sea || seen.has(l.to)) continue;
        seen.add(l.to);
        next.push(l.to);
        if (bloc.has(state.countyOwner[l.to]!)) set.add(l.to);
      }
      frontier = next;
    }
  }
  shieldCache.set(state, { tick: state.tick, set });
  return set;
}
