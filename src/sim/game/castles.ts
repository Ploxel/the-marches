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
export const CASTLE_RANGE = 2; // casilla steps by land; a castle of level 3+ reaches one further
export const castleRange = (h: Holding) => ((h.level ?? 1) >= 3 ? CASTLE_RANGE + 1 : CASTLE_RANGE);
/** v0.5: a town's own fields (its neighbours) fall with it. */
export const TOWN_ZONE = 1;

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
    const k = c !== casilla && bloc.has(state.countyOwner[c]!) && !state.counties[c]!.occupier ? standingCastle(state.counties[c]!) : undefined;
    if (k && d <= castleRange(k)) return c;
    if (d >= CASTLE_RANGE + 1) continue;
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
    const castle = owner && !state.counties[c]!.occupier ? standingCastle(state.counties[c]!) : undefined;
    if (!castle) continue;
    const bloc = new Set(blocOf(state, owner));
    let frontier = [c];
    const seen = new Set(frontier);
    for (let d = 0; d < castleRange(castle); d++) {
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

/** Casillas within `range` land steps of `from` (excluding it). */
export function withinSteps(state: GameState, from: number, range: number): number[] {
  const out: number[] = [];
  let frontier = [from];
  const seen = new Set(frontier);
  for (let d = 0; d < range; d++) {
    const next: number[] = [];
    for (const x of frontier) for (const l of state.links[x]!) {
      if (l.sea || seen.has(l.to)) continue;
      seen.add(l.to);
      next.push(l.to);
      out.push(l.to);
    }
    frontier = next;
  }
  return out;
}

/**
 * v0.5 (user): taking a holding takes the land it holds — a town its fields, a castle the casillas it shields.
 * Returns the casillas of the zone that should change hands with it (same owner, no settlement of their own,
 * not still shielded by another standing castle).
 */
export function holdingZone(state: GameState, casilla: number): number[] {
  const data = state.counties[casilla]!;
  const h = data.holdings.find((x) => x.daysLeft <= 0);
  if (!h) return [];
  const owner = state.countyOwner[casilla]!;
  const range = h.kind === "castle" ? castleRange(h) : TOWN_ZONE;
  return withinSteps(state, casilla, range).filter((c) => state.countyOwner[c] === owner && !state.counties[c]!.holdings.some((x) => x.daysLeft <= 0));
}
