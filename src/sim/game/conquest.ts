// Wave attacks (D-18). An attack targets an owner (or open land), not a
// tile: it advances along the whole shared front, a few tiles per tick,
// popping the most "natural" next tile from a heap (surrounded + flat first,
// seeded jitter, optional pull toward a focus tile). Each tile costs troops;
// the wave stops when it can't pay for the next one. This file is the only
// writer of state.owner (D-14).
import { Terrain, isLand } from "../map/generateMap";
import { MinHeap } from "./heap";
import type { Attack, GameState, Realm } from "./types";

const TERRAIN_COST: Record<number, number> = {
  [Terrain.Sand]: 9,
  [Terrain.Plains]: 10,
  [Terrain.Grassland]: 10,
  [Terrain.Forest]: 15,
  [Terrain.Hills]: 21,
  [Terrain.Mountains]: 36,
};
const RIVER_EXTRA_COST = 6;
const ABSORB_BELOW_TILES = 6;
const MIN_TILES_PER_TICK = 3;
const MAX_TILES_PER_TICK = 90;
const WAVE_SPEED = 2.6;

const heaps = new WeakMap<GameState, Map<number, MinHeap>>();
function heapsOf(state: GameState): Map<number, MinHeap> {
  let m = heaps.get(state);
  if (!m) {
    m = new Map();
    heaps.set(state, m);
  }
  return m;
}

export function neighbors4(state: GameState, i: number): number[] {
  const w = state.map.width;
  const h = state.map.height;
  const x = i % w;
  const y = (i / w) | 0;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < w - 1) out.push(i + 1);
  if (y > 0) out.push(i - w);
  if (y < h - 1) out.push(i + w);
  return out;
}

export function setOwner(state: GameState, tile: number, owner: number): void {
  const prev = state.owner[tile]!;
  if (prev === owner) return;
  const f = state.map.fertility[tile]!;
  if (prev) {
    const r = state.realms[prev]!;
    r.tiles--;
    r.fertility -= f;
  }
  if (owner) {
    const r = state.realms[owner]!;
    r.tiles++;
    r.fertility += f;
  }
  state.owner[tile] = owner;
  state.changed.push(tile);
}

export function defenderDensity(realm: Realm): number {
  return realm.troops / Math.max(realm.tiles, 1);
}

export function tileCost(state: GameState, tile: number, target: number): number {
  const base = (TERRAIN_COST[state.map.terrain[tile]!] ?? 12) + (state.map.river[tile] ? RIVER_EXTRA_COST : 0);
  if (target === 0) return base;
  const defender = state.realms[target]!;
  // Settled tiles are fortified.
  const fort = defender.settlements.includes(tile) ? 2.5 : 1;
  return base * (0.6 + defenderDensity(defender) / 12) * fort;
}

/** Owners (0 = open land) bordering `realmId`, with shared-edge counts. */
export function borderingOwners(state: GameState, realmId: number): Map<number, number> {
  const out = new Map<number, number>();
  const { owner } = state;
  const terrain = state.map.terrain;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== realmId) continue;
    for (const j of neighbors4(state, i)) {
      const o = owner[j]!;
      if (o !== realmId && isLand(terrain[j]!)) out.set(o, (out.get(o) ?? 0) + 1);
    }
  }
  return out;
}

/** True if `attacker` owns land touching land owned by `target`. */
export function sharesBorder(state: GameState, attacker: number, target: number): boolean {
  const { owner } = state;
  const terrain = state.map.terrain;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== attacker) continue;
    for (const j of neighbors4(state, i)) {
      if (owner[j] === target && isLand(terrain[j]!)) return true;
    }
  }
  return false;
}

function priority(state: GameState, attack: Attack, tile: number): number {
  let ownNeighbors = 0;
  for (const j of neighbors4(state, tile)) if (state.owner[j] === attack.attacker) ownNeighbors++;
  let p = state.rng() * 2.2 - ownNeighbors * 1.0 + tileCost(state, tile, 0) / 18;
  if (attack.focus >= 0) {
    const w = state.map.width;
    const dx = (tile % w) - (attack.focus % w);
    const dy = ((tile / w) | 0) - ((attack.focus / w) | 0);
    p += Math.sqrt(dx * dx + dy * dy) * 0.35;
  }
  return p;
}

function seedFront(state: GameState, attack: Attack, heap: MinHeap): void {
  const { owner } = state;
  const terrain = state.map.terrain;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== attack.target || !isLand(terrain[i]!)) continue;
    for (const j of neighbors4(state, i)) {
      if (owner[j] === attack.attacker) {
        heap.push(priority(state, attack, i), i);
        break;
      }
    }
  }
}

/**
 * Launch (or reinforce) an attack. Troops are taken from the attacker now.
 * Returns false if there is no shared front.
 */
export function launchAttack(
  state: GameState,
  attackerId: number,
  target: number,
  troops: number,
  focus = -1,
): boolean {
  const attacker = state.realms[attackerId]!;
  // D-28: waves only colonise open land; realms are taken with armies.
  if (target !== 0 || troops < 1 || troops > attacker.troops) return false;
  if (target !== 0 && !state.realms[target]?.alive) return false;
  if (!sharesBorder(state, attackerId, target)) return false;
  attacker.troops -= troops;

  // An incoming attack from the target cancels against this one first.
  const opposing = state.attacks.find((a) => a.attacker === target && a.target === attackerId);
  if (opposing) {
    const clash = Math.min(opposing.troops, troops);
    opposing.troops -= clash;
    troops -= clash;
    if (opposing.troops < 1) endAttack(state, opposing, false);
    if (troops < 1) return true;
  }

  const existing = state.attacks.find((a) => a.attacker === attackerId && a.target === target);
  if (existing) {
    existing.troops += troops;
    existing.focus = focus;
    const heap = new MinHeap();
    heapsOf(state).set(existing.id, heap);
    seedFront(state, existing, heap);
    return true;
  }

  const attack: Attack = { id: state.nextAttackId++, attacker: attackerId, target, troops, focus };
  const heap = new MinHeap();
  heapsOf(state).set(attack.id, heap);
  seedFront(state, attack, heap);
  state.attacks.push(attack);
  if (target !== 0) {
    const defender = state.realms[target]!;
    if (defender.kind !== "minor" && defender.attitude !== undefined && attackerId === state.playerId) {
      defender.attitude = Math.max(-100, defender.attitude - 40);
    }
    if (target === state.playerId) {
      state.events.push({ tick: state.tick, kind: "attacked", text: `${attacker.name} is attacking you!`, realm: attackerId });
    }
  }
  return true;
}

function endAttack(state: GameState, attack: Attack, refund: boolean): void {
  if (refund && attack.troops > 0) state.realms[attack.attacker]!.troops += attack.troops;
  attack.troops = 0;
  heapsOf(state).delete(attack.id);
  state.attacks = state.attacks.filter((a) => a !== attack);
}

export function eliminate(state: GameState, realm: Realm, by: number): void {
  realm.alive = false;
  realm.troops = 0;
  realm.settlements = [];
  for (const a of [...state.attacks]) {
    if (a.attacker === realm.id || a.target === realm.id) endAttack(state, a, a.target === realm.id);
  }
  const conqueror = by ? state.realms[by] : undefined;
  state.events.push({
    tick: state.tick,
    kind: "eliminated",
    text: conqueror ? `${realm.name} has fallen to ${conqueror.name}.` : `${realm.name} has fallen.`,
    realm: realm.id,
  });
}

function absorbRemnant(state: GameState, defender: Realm, attackerId: number): void {
  for (let i = 0; i < state.owner.length; i++) {
    if (state.owner[i] === defender.id) setOwner(state, i, attackerId);
  }
  state.realms[attackerId]!.troops += defender.troops;
  defender.troops = 0;
}

export function conquestTick(state: GameState): void {
  for (const attack of [...state.attacks]) {
    if (!state.attacks.includes(attack)) continue;
    const heap = heapsOf(state).get(attack.id);
    if (!heap) {
      endAttack(state, attack, true);
      continue;
    }
    const attacker = state.realms[attack.attacker]!;
    const defender = attack.target ? state.realms[attack.target]! : null;
    const budget = Math.max(
      MIN_TILES_PER_TICK,
      Math.min(MAX_TILES_PER_TICK, Math.round(Math.sqrt(heap.size) * WAVE_SPEED)),
    );
    let taken = 0;
    let stalled = false;
    while (taken < budget) {
      const tile = heap.pop();
      if (tile === undefined) break;
      if (state.owner[tile] !== attack.target) continue;
      if (!neighbors4(state, tile).some((j) => state.owner[j] === attack.attacker)) continue;
      const cost = tileCost(state, tile, attack.target);
      if (attack.troops < cost) {
        heap.push(-Infinity, tile);
        stalled = true;
        break;
      }
      attack.troops -= cost;
      if (defender) {
        const loss = Math.min(defender.troops, defenderDensity(defender) * 0.5);
        defender.troops -= loss;
        defender.grudges[attacker.id] = (defender.grudges[attacker.id] ?? 0) + cost;
      }
      setOwner(state, tile, attack.attacker);
      taken++;
      for (const j of neighbors4(state, tile)) {
        if (state.owner[j] === attack.target && isLand(state.map.terrain[j]!)) {
          heap.push(priority(state, attack, j), j);
        }
      }
    }

    if (defender && defender.alive) {
      if (defender.tiles <= ABSORB_BELOW_TILES && defender.tiles > 0) absorbRemnant(state, defender, attacker.id);
      if (defender.tiles === 0) {
        eliminate(state, defender, attacker.id);
        continue;
      }
    }
    if (stalled || heap.size === 0 || attack.troops < 1) endAttack(state, attack, true);
  }
}

/** Direct placement used only at spawn: claim a disc of open land. */
export function claimDisc(state: GameState, realmId: number, centre: number, radius: number): void {
  const w = state.map.width;
  const h = state.map.height;
  const cx = centre % w;
  const cy = (centre / w) | 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius + 1) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      if (state.owner[i] === 0 && isLand(state.map.terrain[i]!)) setOwner(state, i, realmId);
    }
  }
}

/** Spawn-only: grow a minor polity blob by randomised flood fill. */
export function claimBlob(state: GameState, realmId: number, start: number, size: number): void {
  const frontier: number[] = [start];
  let claimed = 0;
  while (frontier.length && claimed < size) {
    const k = Math.floor(state.rng() * frontier.length);
    const i = frontier[k]!;
    frontier[k] = frontier[frontier.length - 1]!;
    frontier.pop();
    if (state.owner[i] !== 0 || !isLand(state.map.terrain[i]!)) continue;
    setOwner(state, i, realmId);
    claimed++;
    for (const j of neighbors4(state, i)) if (state.owner[j] === 0) frontier.push(j);
  }
}
