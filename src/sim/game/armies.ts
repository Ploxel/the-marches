// Map armies (Phase 1.2, D-22..D-27). Raised from population at a
// settlement, they march along A* land paths, occupy hostile land around
// them, fight battles when they meet, and besiege settlements, which act as
// provinces: taking one takes every tile that settlement is nearest to.
import { Terrain, isLand } from "../map/generateMap";
import { eliminate, setOwner, defenderDensity } from "./conquest";
import { MinHeap } from "./heap";
import { treasuryCombatFactor } from "./economy";
import type { Army, GameState, Realm } from "./types";

const MOVE_COST: Record<number, number> = {
  [Terrain.Sand]: 1,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.6,
  [Terrain.Hills]: 2.2,
  [Terrain.Mountains]: 3.6,
};
const RIVER_MOVE_COST = 0.7;
const BASE_SPEED = 0.24; // tiles per tick on flat ground
const DEFENCE_BONUS: Record<number, number> = {
  [Terrain.Forest]: 1.25,
  [Terrain.Hills]: 1.4,
  [Terrain.Mountains]: 1.7,
};
export const OCCUPY_RADIUS = 2;
const CASUALTY_RATE = 0.014;
const ROUT_MORALE = 0.25;
const MIN_ARMY = 12;
const SIEGE_BASE_TICKS = 40;
const SIEGE_MAX_TICKS = 240;

export function maxArmies(realm: Realm): number {
  return 1 + realm.settlements.length;
}

function stepCost(state: GameState, tile: number): number {
  return (MOVE_COST[state.map.terrain[tile]!] ?? 1) + (state.map.river[tile] ? RIVER_MOVE_COST : 0);
}

/** A* over land, 8-way, no diagonal corner-cutting across water. */
export function findPath(state: GameState, from: number, to: number): number[] | null {
  const { width: w, height: h, terrain } = state.map;
  if (!isLand(terrain[to]!) || from === to) return from === to ? [] : null;
  const tx = to % w;
  const ty = (to / w) | 0;
  const g = new Float32Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const open = new MinHeap();
  g[from] = 0;
  open.push(0, from);
  const closed = new Uint8Array(w * h);
  while (open.size) {
    const cur = open.pop()!;
    if (cur === to) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const nb = y * w + x;
        if (!isLand(terrain[nb]!)) continue;
        if (dx && dy && (!isLand(terrain[cy * w + x]!) || !isLand(terrain[y * w + cx]!))) continue;
        const cost = g[cur]! + stepCost(state, nb) * (dx && dy ? 1.414 : 1);
        if (cost < g[nb]!) {
          g[nb] = cost;
          came[nb] = cur;
          const hx = Math.abs(x - tx);
          const hy = Math.abs(y - ty);
          open.push(cost + Math.max(hx, hy) + 0.414 * Math.min(hx, hy), nb);
        }
      }
    }
  }
  if (came[to] === -1) return null;
  const path: number[] = [];
  for (let t = to; t !== from; t = came[t]!) path.push(t);
  return path.reverse();
}

export function armiesOf(state: GameState, realmId: number): Army[] {
  return state.armies.filter((a) => a.owner === realmId);
}

/** D-23: raise `men` at one of the realm's settlements. */
export function raiseArmy(state: GameState, realmId: number, tile: number, men: number, emergency = false): Army | null {
  const realm = state.realms[realmId]!;
  if (!realm.alive || !realm.settlements.includes(tile)) return null;
  if (armiesOf(state, realmId).length >= maxArmies(realm) + (emergency ? 1 : 0)) return null;
  men = Math.floor(Math.min(men, realm.troops));
  if (men < MIN_ARMY * 2) return null;
  realm.troops -= men;
  const army: Army = {
    id: state.nextArmyId++,
    owner: realmId,
    tile,
    progress: 0,
    path: [],
    size: men,
    morale: 1,
    state: "idle",
    siege: 0,
    foe: 0,
  };
  state.armies.push(army);
  return army;
}

export function orderMove(state: GameState, army: Army, tile: number): boolean {
  if (army.state === "routed") return false;
  const path = findPath(state, army.tile, tile);
  if (!path) return false;
  army.path = path;
  army.progress = 0;
  army.siege = 0;
  if (army.state !== "battle") army.state = path.length ? "moving" : "idle";
  return true;
}

export function disbandArmy(state: GameState, army: Army): boolean {
  if (state.owner[army.tile] !== army.owner || army.state === "battle") return false;
  state.realms[army.owner]!.troops += army.size;
  state.armies = state.armies.filter((a) => a !== army);
  return true;
}

function hostile(a: Army, b: Army): boolean {
  return a.owner !== b.owner;
}

function chebyshev(state: GameState, a: number, b: number): number {
  const w = state.map.width;
  return Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));
}

function nearestOwnSettlement(state: GameState, army: Army): number {
  const realm = state.realms[army.owner]!;
  let best = -1;
  let bestD = Infinity;
  for (const s of realm.settlements) {
    const d = chebyshev(state, s, army.tile);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

function rout(state: GameState, army: Army): void {
  army.state = "routed";
  army.foe = 0;
  army.siege = 0;
  const home = nearestOwnSettlement(state, army);
  army.path = home >= 0 ? findPath(state, army.tile, home) ?? [] : [];
  army.progress = 0;
  if (!army.path.length) army.size = 0; // nowhere to run: the army dissolves
}

function fightBattles(state: GameState): void {
  const fighters = state.armies.filter((a) => a.state !== "routed" && a.size > 0);
  // Engage: any two hostile armies within one tile lock in battle.
  for (const a of fighters) {
    if (a.state === "battle") continue;
    for (const b of fighters) {
      if (a === b || !hostile(a, b) || chebyshev(state, a.tile, b.tile) > 1) continue;
      a.state = "battle";
      a.foe = b.id;
      if (b.state !== "battle") {
        b.state = "battle";
        b.foe = a.id;
      }
      break;
    }
  }
  const done = new Set<number>();
  for (const a of fighters) {
    if (a.state !== "battle" || done.has(a.id)) continue;
    const b = state.armies.find((x) => x.id === a.foe);
    if (!b || b.size <= 0 || b.state === "routed") {
      a.state = a.path.length ? "moving" : "idle";
      a.foe = 0;
      continue;
    }
    done.add(a.id);
    done.add(b.id);
    const defA = DEFENCE_BONUS[state.map.terrain[a.tile]!] ?? 1;
    const defB = DEFENCE_BONUS[state.map.terrain[b.tile]!] ?? 1;
    const goldA = treasuryCombatFactor(state.realms[a.owner]!);
    const goldB = treasuryCombatFactor(state.realms[b.owner]!);
    const lossA = (b.size * CASUALTY_RATE * goldB * (0.75 + state.rng() * 0.5) * (0.5 + b.morale * 0.5)) / defA;
    const lossB = (a.size * CASUALTY_RATE * goldA * (0.75 + state.rng() * 0.5) * (0.5 + a.morale * 0.5)) / defB;
    const sizeA = a.size;
    const sizeB = b.size;
    a.size = Math.max(0, a.size - lossA);
    b.size = Math.max(0, b.size - lossB);
    a.morale = Math.max(0, a.morale - (lossA / Math.max(sizeA, 1)) * 2.2);
    b.morale = Math.max(0, b.morale - (lossB / Math.max(sizeB, 1)) * 2.2);
    for (const [loser, winner] of [[a, b], [b, a]] as const) {
      if (loser.size < MIN_ARMY || loser.morale < ROUT_MORALE) {
        const destroyed = loser.size < MIN_ARMY;
        if (destroyed) loser.size = 0;
        else rout(state, loser);
        winner.state = winner.path.length ? "moving" : "idle";
        winner.foe = 0;
        if (loser.owner === state.playerId || winner.owner === state.playerId) {
          const won = winner.owner === state.playerId;
          const other = state.realms[won ? loser.owner : winner.owner]!;
          state.events.push({
            tick: state.tick,
            kind: won ? "conquest" : "attacked",
            text: won
              ? `Victory! ${other.name}'s army ${destroyed ? "is destroyed" : "flees"}.`
              : `Defeat — our army ${destroyed ? "is destroyed" : "flees"} before ${other.name}.`,
            realm: other.id,
          });
        }
        break;
      }
    }
  }
}

function isSettlementOf(state: GameState, tile: number): number {
  const o = state.owner[tile]!;
  return o && state.realms[o]!.settlements.includes(tile) ? o : 0;
}

/** D-25: flip hostile and open land around the army. */
function occupy(state: GameState, army: Army): void {
  const w = state.map.width;
  const h = state.map.height;
  const cx = army.tile % w;
  const cy = (army.tile / w) | 0;
  const r = OCCUPY_RADIUS;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 1) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      const o = state.owner[i]!;
      if (o === army.owner || !isLand(state.map.terrain[i]!) || isSettlementOf(state, i)) continue;
      // Enemy armies hold the ground they stand on.
      if (state.armies.some((e) => e.tile === i && e.owner !== army.owner && e.size > 0)) continue;
      const victim = o ? state.realms[o]! : null;
      army.size -= victim ? 0.4 + defenderDensity(victim) * 0.03 : 0.15;
      if (victim && army.owner === state.playerId && victim.kind === "kingdom") {
        victim.attitude = Math.max(-100, victim.attitude - 0.5);
      }
      if (victim) victim.grudges[army.owner] = (victim.grudges[army.owner] ?? 0) + 2;
      setOwner(state, i, army.owner);
    }
  }
}

/** D-27: taking a settlement takes its province. */
function captureSettlement(state: GameState, army: Army, tile: number): void {
  const defenderId = state.owner[tile]!;
  const defender = state.realms[defenderId]!;
  const attacker = state.realms[army.owner]!;
  const w = state.map.width;
  const others = defender.settlements.filter((s) => s !== tile);
  const tx = tile % w;
  const ty = (tile / w) | 0;
  for (let i = 0; i < state.owner.length; i++) {
    if (state.owner[i] !== defenderId) continue;
    const x = i % w;
    const y = (i / w) | 0;
    const d = (x - tx) ** 2 + (y - ty) ** 2;
    const closer = others.some((s) => ((s % w) - x) ** 2 + (((s / w) | 0) - y) ** 2 < d);
    if (!closer || others.length === 0) setOwner(state, i, army.owner);
  }
  defender.settlements = others;
  attacker.settlements.push(tile);
  // A lost capital costs the defender a share of its population.
  defender.troops *= others.length ? 0.8 : 0;
  state.events.push({
    tick: state.tick,
    kind: army.owner === state.playerId ? "conquest" : defenderId === state.playerId ? "attacked" : "info",
    text: `${attacker.name} captures a settlement of ${defender.name}.`,
    realm: army.owner,
  });
  if (defender.tiles === 0 && defender.alive) eliminate(state, defender, army.owner);
}

function siegeTicksNeeded(state: GameState, tile: number): number {
  const defender = state.realms[state.owner[tile]!]!;
  const capital = defender.settlements[0] === tile ? 1.5 : 1;
  return Math.min(SIEGE_MAX_TICKS, (SIEGE_BASE_TICKS + defenderDensity(defender) * 4) * capital);
}

export function siegeProgress(state: GameState, army: Army): number {
  if (army.state !== "siege" || !isSettlementOf(state, army.tile)) return 0;
  return army.siege / siegeTicksNeeded(state, army.tile);
}

export function armiesTick(state: GameState): void {
  fightBattles(state);

  for (const army of state.armies) {
    if (army.size <= 0 || army.state === "battle") continue;

    // Movement (also for routed armies running home).
    if (army.path.length) {
      const next = army.path[0]!;
      const diag = chebyshev(state, army.tile, next) === 1 && (army.tile % state.map.width !== next % state.map.width) && (((army.tile / state.map.width) | 0) !== ((next / state.map.width) | 0));
      army.progress += BASE_SPEED / (stepCost(state, next) * (diag ? 1.414 : 1));
      if (army.progress >= 1) {
        army.progress = 0;
        army.tile = next;
        army.path.shift();
      }
      if (!army.path.length) {
        if (army.state === "routed") army.morale = Math.max(army.morale, 0.3);
        army.state = "idle";
      }
    }

    if (army.state === "routed") continue;

    // Morale recovers at rest on own land.
    if (army.state === "idle" && state.owner[army.tile] === army.owner) army.morale = Math.min(1, army.morale + 0.01);

    occupy(state, army);

    // Siege an enemy settlement we stand on.
    const target = isSettlementOf(state, army.tile);
    if (target && target !== army.owner && !army.path.length) {
      army.state = "siege";
      army.siege++;
      if (army.siege >= siegeTicksNeeded(state, army.tile)) {
        captureSettlement(state, army, army.tile);
        army.siege = 0;
        army.state = "idle";
      }
    } else if (army.state === "siege") {
      army.state = "idle";
      army.siege = 0;
    }
  }

  state.armies = state.armies.filter((a) => a.size >= 1 && state.realms[a.owner]!.alive);

  // Realms occupied down to nothing collapse.
  for (const realm of state.realms) {
    if (realm?.alive && realm.id !== 0 && realm.tiles === 0) eliminate(state, realm, 0);
  }
}
