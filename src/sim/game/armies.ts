// Map armies (Phase 1.2–1.3, D-22..D-27, D-42..D-46). Raised from county
// levies plus men-at-arms regiments under a commander at a rally settlement,
// they gather for a few days, march along A* land paths, occupy hostile land
// around them, fight typed battles when they meet, and besiege settlements,
// which are counties: taking one takes the land that county governs.
import { Terrain, isLand } from "../map/generateMap";
import { eliminate, setOwner, defenderDensity } from "./conquest";
import { MinHeap } from "./heap";
import { treasuryCombatFactor } from "./economy";
import { countiesOf, onCountyCaptured } from "./counties";
import { characterById, commanderFate } from "./characters";
import { applyGroupLoss, applyLosses, groupsOf, recountArmy, regimentsOf, type Group } from "./armyUnits";
import { HOLDINGS } from "./units";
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
const BASE_SPEED = 0.24; // tiles per day on flat ground
/** Advantage for the army standing on this terrain (D-45). */
const TERRAIN_ADVANTAGE: Record<number, number> = {
  [Terrain.Forest]: 3,
  [Terrain.Hills]: 5,
  [Terrain.Mountains]: 8,
};
const ADVANTAGE_STEP = 0.03;
export const OCCUPY_RADIUS = 2;
const CASUALTY_K = 0.014;
const ROUT_MORALE = 0.25;
const MIN_ARMY = 12;
const SIEGE_BASE_TICKS = 40;
const SIEGE_MAX_TICKS = 320;

export function maxArmies(realm: Realm): number {
  return 2 + realm.settlements.length;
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

function chebyshev(state: GameState, a: number, b: number): number {
  const w = state.map.width;
  return Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));
}

export function availableLevies(state: GameState, realmId: number): number {
  let n = 0;
  for (const c of countiesOf(state, realmId)) n += c.levies;
  return n;
}

export interface RaiseOptions {
  /** Share 0..1 of every county's available levies. */
  levyShare: number;
  regiments: number[];
  commander: number;
  emergency?: boolean;
}

/** D-42, D-46: gather levies from every county and chosen regiments at a rally settlement. */
export function raiseArmy(state: GameState, realmId: number, rally: number, opts: RaiseOptions): Army | null {
  const realm = state.realms[realmId]!;
  if (!realm.alive || !realm.settlements.includes(rally)) return null;
  if (armiesOf(state, realmId).length >= maxArmies(realm) + (opts.emergency ? 1 : 0)) return null;
  const share = Math.min(1, Math.max(0, opts.levyShare));
  const regs = state.regiments.filter((r) => r.owner === realmId && !r.army && r.size >= 1 && opts.regiments.includes(r.id));
  let levies = 0;
  const levyFrom: Record<number, number> = {};
  let farthest = 0;
  for (const c of countiesOf(state, realmId)) {
    const n = Math.floor(c.levies * share);
    if (n <= 0) continue;
    levyFrom[c.tile] = n;
    levies += n;
    farthest = Math.max(farthest, chebyshev(state, c.tile, rally));
  }
  const men = levies + regs.reduce((s, r) => s + r.size, 0);
  if (men < MIN_ARMY * 2) return null;
  for (const [tile, n] of Object.entries(levyFrom)) state.counties[+tile]!.levies -= n;
  const commander = characterById(state, opts.commander);
  const army: Army = {
    id: state.nextArmyId++,
    owner: realmId,
    tile: rally,
    progress: 0,
    path: [],
    size: men,
    levies,
    levyFrom,
    regiments: regs.map((r) => r.id),
    commander: commander && commander.alive && commander.realm === realmId && !commander.army ? commander.id : 0,
    morale: 1,
    state: "gathering",
    readyTick: state.tick + Math.min(15, 3 + Math.ceil(farthest / 4)),
    siege: 0,
    foe: 0,
  };
  for (const r of regs) r.army = army.id;
  if (army.commander) characterById(state, army.commander)!.army = army.id;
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
  if (army.state !== "battle" && army.state !== "gathering") army.state = path.length ? "moving" : "idle";
  return true;
}

function releaseArmy(state: GameState, army: Army): void {
  for (const r of regimentsOf(state, army)) r.army = 0;
  const c = characterById(state, army.commander);
  if (c && c.army === army.id) c.army = 0;
}

/** Disband on own land: survivors go home to their counties. */
export function disbandArmy(state: GameState, army: Army): boolean {
  if (state.owner[army.tile] !== army.owner || army.state === "battle") return false;
  for (const [tile, n] of Object.entries(army.levyFrom)) {
    const county = state.counties[+tile];
    if (county && state.owner[+tile] === army.owner) county.levies += n;
  }
  releaseArmy(state, army);
  state.armies = state.armies.filter((a) => a !== army);
  return true;
}

export function assignCommander(state: GameState, army: Army, characterId: number): boolean {
  const c = characterById(state, characterId);
  if (!c || !c.alive || c.realm !== army.owner) return false;
  if (c.army && c.army !== army.id) {
    const other = state.armies.find((a) => a.id === c.army);
    if (other) other.commander = 0;
  }
  const prev = characterById(state, army.commander);
  if (prev) prev.army = 0;
  army.commander = c.id;
  c.army = army.id;
  return true;
}

function hostile(a: Army, b: Army): boolean {
  return a.owner !== b.owner;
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
  if (!army.path.length) applyLosses(state, army, army.size); // nowhere to run
}

/** D-45: advantage points of `a` over terrain, commander and traits. */
export function advantage(state: GameState, a: Army): number {
  const t = state.map.terrain[a.tile]!;
  let adv = TERRAIN_ADVANTAGE[t] ?? 0;
  const c = characterById(state, a.commander);
  if (c?.alive) {
    adv += c.martial;
    if (c.trait === "Hill Fighter" && (t === Terrain.Hills || t === Terrain.Mountains)) adv += 6;
    if (c.trait === "Forest Fighter" && t === Terrain.Forest) adv += 6;
  }
  return adv;
}

function traitOf(state: GameState, a: Army): string | undefined {
  const c = characterById(state, a.commander);
  return c?.alive ? c.trait : undefined;
}

/** Counter modifier for one of our groups facing the enemy's groups. */
function counterMod(group: Group, enemy: Group[]): number {
  let countering = 0;
  for (const g of enemy) if (g.stats.counters.includes(group.type as never)) countering += g.men;
  if (!countering) return 1;
  return 1 - 0.5 * Math.min(1, countering / Math.max(group.men, 1));
}

function damageOf(state: GameState, a: Army, groups: Group[], enemy: Group[], advDiff: number): number {
  let dmg = 0;
  for (const g of groups) dmg += g.men * g.stats.damage * counterMod(g, enemy);
  const trait = traitOf(state, a);
  const traitMul = trait === "Aggressive" ? 1.15 : trait === "Cautious" ? 0.9 : 1;
  return dmg * (1 + ADVANTAGE_STEP * Math.max(0, advDiff)) * traitMul * treasuryCombatFactor(state.realms[a.owner]!) *
    (0.5 + a.morale * 0.5) * (0.85 + state.rng() * 0.3);
}

function absorb(state: GameState, target: Army, groups: Group[], damage: number): number {
  const total = groups.reduce((s, g) => s + g.men, 0);
  if (!total) return 0;
  const trait = traitOf(state, target);
  const lossMul = trait === "Aggressive" ? 1.15 : trait === "Cautious" ? 0.8 : 1;
  let lost = 0;
  for (const g of groups) {
    const men = Math.min(g.men, ((damage * (g.men / total) * CASUALTY_K) / g.stats.toughness) * lossMul);
    applyGroupLoss(state, target, g, men);
    lost += men;
  }
  recountArmy(state, target);
  return lost;
}

function pursuitLosses(state: GameState, winner: Army, loser: Army): void {
  let pursuit = 0;
  for (const g of groupsOf(state, winner)) pursuit += g.men * g.stats.pursuit;
  applyLosses(state, loser, Math.min(loser.size * 0.4, loser.size * 0.08 + pursuit * 0.01));
}

function fightBattles(state: GameState): void {
  const fighters = state.armies.filter((a) => a.state !== "routed" && a.size > 0);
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
    const ga = groupsOf(state, a);
    const gb = groupsOf(state, b);
    const diff = advantage(state, a) - advantage(state, b);
    const dmgA = damageOf(state, a, ga, gb, diff);
    const dmgB = damageOf(state, b, gb, ga, -diff);
    const sizeA = a.size;
    const sizeB = b.size;
    const lostA = absorb(state, a, ga, dmgB);
    const lostB = absorb(state, b, gb, dmgA);
    a.morale = Math.max(0, a.morale - (lostA / Math.max(sizeA, 1)) * 2.2);
    b.morale = Math.max(0, b.morale - (lostB / Math.max(sizeB, 1)) * 2.2);
    for (const [loser, winner] of [[a, b], [b, a]] as const) {
      if (loser.size < MIN_ARMY || loser.morale < ROUT_MORALE) {
        pursuitLosses(state, winner, loser);
        const destroyed = loser.size < MIN_ARMY;
        const fate = commanderFate(state, loser.commander, destroyed);
        if (fate) loser.commander = 0;
        if (destroyed) applyLosses(state, loser, loser.size);
        else rout(state, loser);
        winner.state = winner.path.length ? "moving" : "idle";
        winner.foe = 0;
        if (loser.owner === state.playerId || winner.owner === state.playerId) {
          const won = winner.owner === state.playerId;
          const other = state.realms[won ? loser.owner : winner.owner]!;
          state.events.push({
            tick: state.tick,
            kind: won ? "conquest" : "attacked",
            text: (won
              ? `Victory! ${other.name}'s army ${destroyed ? "is destroyed" : "flees"}.`
              : `Defeat — our army ${destroyed ? "is destroyed" : "flees"} before ${other.name}.`) + (fate ? ` ${fate}` : ""),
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
  let attrition = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 1) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      const o = state.owner[i]!;
      if (o === army.owner || !isLand(state.map.terrain[i]!) || isSettlementOf(state, i)) continue;
      if (state.armies.some((e) => e.tile === i && e.owner !== army.owner && e.size > 0)) continue;
      const victim = o ? state.realms[o]! : null;
      attrition += victim ? 0.4 + defenderDensity(victim) * 0.03 : 0.15;
      if (victim && army.owner === state.playerId && victim.kind === "kingdom") {
        victim.attitude = Math.max(-100, victim.attitude - 0.5);
      }
      if (victim) victim.grudges[army.owner] = (victim.grudges[army.owner] ?? 0) + 2;
      setOwner(state, i, army.owner);
    }
  }
  if (attrition) applyLosses(state, army, attrition);
}

/** D-27, D-40: taking a settlement takes its county. */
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
  const county = state.counties[tile];
  if (county) onCountyCaptured(county);
  defender.troops *= others.length ? 0.85 : 0;
  state.events.push({
    tick: state.tick,
    kind: army.owner === state.playerId ? "conquest" : defenderId === state.playerId ? "attacked" : "info",
    text: `${attacker.name} captures ${county?.name ?? "a settlement"} from ${defender.name}.`,
    realm: army.owner,
  });
  if (defender.tiles === 0 && defender.alive) eliminate(state, defender, army.owner);
}

function siegeTicksNeeded(state: GameState, tile: number): number {
  const defender = state.realms[state.owner[tile]!]!;
  const county = state.counties[tile];
  const capital = defender.settlements[0] === tile ? 1.5 : 1;
  const holding = county ? HOLDINGS[county.kind].defence : 1;
  const walls = county?.buildings.includes("walls") ? 1.6 : 1;
  return Math.min(SIEGE_MAX_TICKS, (SIEGE_BASE_TICKS + defenderDensity(defender) * 3) * capital * holding * walls);
}

export function siegeProgress(state: GameState, army: Army): number {
  if (army.state !== "siege" || !isSettlementOf(state, army.tile)) return 0;
  return army.siege / siegeTicksNeeded(state, army.tile);
}

function speedOf(state: GameState, army: Army): number {
  return BASE_SPEED * (traitOf(state, army) === "Organizer" ? 1.25 : 1);
}

export function armiesTick(state: GameState): void {
  fightBattles(state);

  for (const army of state.armies) {
    if (army.size <= 0 || army.state === "battle") continue;

    if (army.state === "gathering") {
      if (state.tick < army.readyTick) continue;
      army.state = army.path.length ? "moving" : "idle";
    }

    // Movement (also for routed armies running home).
    if (army.path.length) {
      const next = army.path[0]!;
      const w = state.map.width;
      const diag = army.tile % w !== next % w && ((army.tile / w) | 0) !== ((next / w) | 0);
      army.progress += speedOf(state, army) / (stepCost(state, next) * (diag ? 1.414 : 1));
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

    if (army.state === "idle" && state.owner[army.tile] === army.owner) army.morale = Math.min(1, army.morale + 0.01);

    occupy(state, army);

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

  const gone = state.armies.filter((a) => a.size < 1 || !state.realms[a.owner]!.alive);
  for (const a of gone) releaseArmy(state, a);
  if (gone.length) state.armies = state.armies.filter((a) => !gone.includes(a));
  // Shattered regiments and those of fallen realms disappear.
  state.regiments = state.regiments.filter((r) => r.size >= 5 && state.realms[r.owner]!.alive);

  for (const realm of state.realms) {
    if (realm?.alive && realm.id !== 0 && realm.tiles === 0) eliminate(state, realm, 0);
  }
}
