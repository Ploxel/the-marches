// Roads (v0.2): built by hand between neighbouring counties, in four levels —
// track, dirt road, paved road, royal road. Every road carries its bridges:
// it lifts the ford penalty and lets armies cross a great river that is
// otherwise impassable (routes.ts). Each level speeds the march, costs a
// little upkeep and adds trade to the counties it touches. Building takes
// gold and days, more over rough ground, long distances and rivers.
import type { GameState, Realm } from "./types";
import { linkBetween, type Link } from "./routes";
import { sameRealm } from "./territory";
import { Terrain } from "../world/terrain";

export const ROAD_NAMES = ["", "Track", "Dirt road", "Paved road", "Royal road"] as const;
export const MAX_ROAD = 4;
/** March speed multiplier on a road of each level (v0.4: a royal road is a Roman road, ~30 km/day on foot). */
export const ROAD_SPEED = [1, 1.1, 1.2, 1.3, 1.4];
/** Gold per km to build each level (from the one below), and days per km. */
const GOLD_PER_KM = [0, 0.15, 0.35, 0.7, 1.2];
const DAYS_PER_KM = [0, 0.5, 0.8, 1.2, 1.6];
/** A bridge over a river of class 1..3, per road level. */
const BRIDGE_GOLD = [0, 8, 20, 45];
const BRIDGE_DAYS = [0, 5, 15, 30];
/** Upkeep in gold per month per level per 100 km. */
const UPKEEP_PER_LEVEL_100KM = 0.4;
/** Trade: +4 % county tax per road level touching it, at most +30 %. */
const TRADE_PER_LEVEL = 0.04;
const TRADE_MAX = 0.3;

const TERRAIN_BUILD: Record<number, number> = {
  [Terrain.Sand]: 1.3,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.5,
  [Terrain.Hills]: 2,
  [Terrain.Mountains]: 3.5,
};

export interface Road {
  a: number;
  b: number;
  /** Built level (0 while the first track is still being laid). */
  level: number;
  /** Work in progress toward the next level. */
  building: { level: number; daysLeft: number } | null;
  /** Realm that paid for it (upkeep). */
  owner: number;
  /** v0.5: a track worn by caravans on a trade route (free of upkeep until a realm improves it). */
  auto?: boolean;
}

export const roadKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function roadBetween(state: GameState, a: number, b: number): Road | undefined {
  return state.roads[roadKey(a, b)];
}

/** Built road level between two counties (0 = none). */
export function roadLevel(state: GameState, a: number, b: number): number {
  return state.roads[roadKey(a, b)]?.level ?? 0;
}

// Hot path (pathfinding over 33k casillas): edges with a built road as numbers, no string keys.
// Levels only ever rise, so the set grows as works finish or tracks are worn (markRoaded).
// Keyed by the roads object itself: a loaded game swaps in its saved roads on the same state.
const roadIndex = new WeakMap<GameState["roads"], Set<number>>();
export const edgeKey = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
/** Set of edgeKey(a, b) for every built road (level ≥ 1). */
export function roadedEdges(state: GameState): Set<number> {
  let set = roadIndex.get(state.roads);
  if (!set) {
    set = new Set<number>();
    for (const r of Object.values(state.roads)) if (r.level > 0) set.add(edgeKey(r.a, r.b));
    roadIndex.set(state.roads, set);
  }
  return set;
}
/** Keep the index in step when a road reaches its first level. */
export function markRoaded(state: GameState, a: number, b: number): void {
  roadIndex.get(state.roads)?.add(edgeKey(a, b));
}

function terrainFactor(state: GameState, a: number, b: number): number {
  const t = (c: number) => TERRAIN_BUILD[state.world.terrain[state.geo.counties[c]!.seat]!] ?? 1;
  return (t(a) + t(b)) / 2;
}

/** Gold and days to raise the road between a and b to `level`. */
export function roadCost(state: GameState, link: Link, a: number, level: number): { gold: number; days: number } {
  const tf = terrainFactor(state, a, link.to);
  const bridge = link.river > 0 ? link.river : 0;
  const gold = link.km * GOLD_PER_KM[level]! * tf + (bridge ? BRIDGE_GOLD[bridge]! * level : 0);
  const days = link.km * DAYS_PER_KM[level]! * tf + (bridge ? BRIDGE_DAYS[bridge]! : 0);
  return { gold: Math.round(gold), days: Math.max(10, Math.round(days)) };
}

/** Why `realm` can't build (or raise) the road between a and b, or null. */
export function roadBlocker(state: GameState, realm: Realm, a: number, b: number): string | null {
  const link = linkBetween(state.links, a, b);
  if (!link || link.sea) return "No land route between these counties.";
  const mine = (c: number) => state.countyOwner[c] !== 0 && sameRealm(state, state.countyOwner[c]!, realm.id);
  if (!mine(a) || !mine(b)) return "Both counties must be in your realm.";
  if (state.counties[a]!.occupier || state.counties[b]!.occupier) return "Occupied land: no road works in wartime.";
  const road = roadBetween(state, a, b);
  if (road?.building) return `${ROAD_NAMES[road.building.level]} under construction (${road.building.daysLeft} days).`;
  const level = (road?.level ?? 0) + 1;
  if (level > MAX_ROAD) return "Already a royal road.";
  const cost = roadCost(state, link, a, level);
  if (realm.gold < cost.gold) return `Needs ${cost.gold} gold.`;
  return null;
}

/** Start building (or raising) the road between a and b. */
export function buildRoad(state: GameState, realm: Realm, a: number, b: number): boolean {
  if (roadBlocker(state, realm, a, b)) return false;
  const link = linkBetween(state.links, a, b)!;
  const key = roadKey(a, b);
  const road = state.roads[key] ?? { a: Math.min(a, b), b: Math.max(a, b), level: 0, building: null, owner: realm.id };
  const level = road.level + 1;
  const cost = roadCost(state, link, a, level);
  realm.gold -= cost.gold;
  road.building = { level, daysLeft: cost.days };
  road.owner = realm.id;
  road.auto = false;
  state.roads[key] = road;
  return true;
}

/** Daily: work goes on unless an end is occupied. */
export function roadsTick(state: GameState, onDone: (road: Road) => void): void {
  for (const road of Object.values(state.roads)) {
    if (!road.building) continue;
    if (state.counties[road.a]!.occupier || state.counties[road.b]!.occupier) continue;
    if (--road.building.daysLeft > 0) continue;
    road.level = road.building.level;
    road.building = null;
    markRoaded(state, road.a, road.b);
    onDone(road);
  }
}

/** Gold per month a realm pays to keep its roads. */
const upkeepCache = new WeakMap<GameState, { key: string; by: Map<number, number> }>();

/** Gold/month for a realm's roads (all realms summed in one pass, cached per day and road set). */
export function roadUpkeep(state: GameState, realmId: number): number {
  // Levels change only when works finish (roadsTick, once a day): one pass per day is enough.
  const key = `${state.tick}`;
  let hit = upkeepCache.get(state);
  if (!hit || hit.key !== key) {
    const roads = Object.values(state.roads);
    const by = new Map<number, number>();
    for (const road of roads) {
      if (!road.level || road.auto) continue; // caravan tracks cost nothing
      const km = linkBetween(state.links, road.a, road.b)?.km ?? 0;
      by.set(road.owner, (by.get(road.owner) ?? 0) + road.level * UPKEEP_PER_LEVEL_100KM * (km / 100));
    }
    hit = { key, by };
    upkeepCache.set(state, hit);
  }
  return hit.by.get(realmId) ?? 0;
}

/** Tax multiplier a county gets from the roads that reach it. */
const tradeCache = new WeakMap<GameState, { tick: number; vals: Float32Array }>();
export function roadTrade(state: GameState, county: number): number {
  // Cached per day: taxes ask for it for every casilla every day, and levels change only in roadsTick.
  // One pass over the roads (all on land links: roadBlocker and caravan tracks never cross the sea).
  let hit = tradeCache.get(state);
  if (!hit || hit.tick !== state.tick) {
    const levels = new Float32Array(state.counties.length);
    for (const r of Object.values(state.roads)) {
      if (!r.level) continue;
      levels[r.a]! += r.level;
      levels[r.b]! += r.level;
    }
    for (let c = 0; c < levels.length; c++) levels[c] = 1 + Math.min(TRADE_MAX, levels[c]! * TRADE_PER_LEVEL);
    hit = { tick: state.tick, vals: levels };
    tradeCache.set(state, hit);
  }
  return hit.vals[county]!;
}
