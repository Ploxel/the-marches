// Caravans (v0.5; user 2026-12-02): automatic trade between neighbouring markets, by land
// and by sea. Each month, along every open route, goods flow from the market where they are
// cheap to the one where they are dear — evening out prices — and grain is shipped to where
// food is short. The trade counts toward both markets' profit (shared by influence). A route
// is closed while its way is occupied or an army at war stands on it. Land routes follow the land
// (roads first, never open water); sea routes run between the markets' ports. On the map
// (caravanLayer.ts), wagons and ships come and go between towns when you zoom in.
import { MinHeap } from "./heap";
import { atWar, tradeRelation } from "./diplomacy";
import { edgeKey, markRoaded, roadKey, roadedEdges, roadLevel } from "./roads";
import type { GameState } from "./types";

export interface TradeRoute {
  id: number;
  /** "land": wagons along the land between the two market towns (roads preferred, no open water);
   *  "sea": ships between the two markets' ports. */
  kind: "land" | "sea";
  /** Market ids at each end (a < b). */
  a: number;
  b: number;
  /** Land: cells from a's market town to b's. Sea: the two ports. */
  path: number[];
  km: number;
  open: boolean;
  /** Last month: gold of trade carried, goods moved (from = market id they left) and food shipped. */
  value: number;
  goods: { id: string; amount: number; from: number }[];
  food: number;
  foodFrom: number;
  /** Why it is closed: no dealings between the two rulers, or war on the way. */
  closed?: "relations" | "war";
}

/** Units of one good a route carries a month (sea routes carry more). */
export const ROUTE_GOODS = 1.5;
/** Food a route ships a month at most. */
export const ROUTE_FOOD = 1500;
const SEA_FACTOR = 1.5;
/** Goods only move when the dear market pays this much more. */
const GAP = 1.15;

export const routeCapacity = (r: TradeRoute) => (r.kind === "sea" ? SEA_FACTOR : 1);
export const routesOfMarket = (state: GameState, m: number) => (state.tradeRoutes ?? []).filter((r) => r.a === m || r.b === m);

const standingTown = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");
const isPortCell = (state: GameState, c: number) => (state.links[c] ?? []).some((l) => l.sea);

/** A market's port: its market town if it is on the sea, else its nearest town that is (−1 none). */
export function marketPort(state: GameState, m: number): number {
  const market = state.markets![m]!;
  if (isPortCell(state, market.centre)) return market.centre;
  const C = state.geo.counties[market.centre]!;
  let best = -1, bd = Infinity;
  for (let c = 0; c < state.geo.count; c++) {
    if (state.cellMarket![c] !== m || !standingTown(state, c) || !isPortCell(state, c)) continue;
    const g = state.geo.counties[c]!;
    const d = Math.hypot(g.x - C.x, g.y - C.y);
    if (d < bd) [bd, best] = [d, c];
  }
  return best;
}

// Reused Dijkstra buffers: a generation stamp marks the cells touched by the current search.
let buf: { gen: number; stamp: Int32Array; dist: Float64Array; prev: Int32Array } | null = null;
function scratch(n: number) {
  if (!buf || buf.stamp.length < n) buf = { gen: 0, stamp: new Int32Array(n), dist: new Float64Array(n), prev: new Int32Array(n) };
  return buf;
}

/**
 * Shortest way over land between two cells, through the given markets' regions only: roads are
 * quicker, rivers slower, open water is never crossed. Returns the cells, or null.
 */
export function landPath(state: GameState, from: number, to: number, allowed: (m: number) => boolean): { path: number[]; km: number } | null {
  const cm = state.cellMarket!;
  const roads = roadedEdges(state);
  const S = scratch(state.links.length);
  const gen = ++S.gen;
  const seen = (c: number) => S.stamp[c] === gen;
  S.stamp[from] = gen;
  S.dist[from] = 0;
  S.prev[from] = -1;
  const heap = new MinHeap();
  heap.push(0, from);
  while (heap.size) {
    const c = heap.pop()!;
    if (c === to) break;
    const dc = S.dist[c]!;
    for (const l of state.links[c] ?? []) {
      if (l.sea || !allowed(cm[l.to]!)) continue;
      const road = roads.has(edgeKey(c, l.to));
      const cost = l.km * (road ? 0.5 : 1) * (l.river >= 2 && !road ? 2 : l.river || l.water ? 1.3 : 1);
      const d = dc + cost;
      if (!seen(l.to) || d < S.dist[l.to]!) {
        S.stamp[l.to] = gen;
        S.dist[l.to] = d;
        S.prev[l.to] = c;
        heap.push(d, l.to);
      }
    }
  }
  if (from !== to && !seen(to)) return null;
  const path = [to];
  for (let c = to; c !== from; ) {
    c = S.prev[c]!;
    path.push(c);
  }
  path.reverse();
  let km = 0;
  for (let i = 0; i + 1 < path.length; i++) km += state.links[path[i]!]!.find((l) => l.to === path[i + 1])?.km ?? 0;
  return { path, km };
}

/** Land routes between markets whose regions touch by land; sea routes between markets with ports linked by sea. */
export function buildTradeRoutes(state: GameState): void {
  const cm = state.cellMarket;
  const markets = state.markets ?? [];
  if (!cm || markets.length < 2) {
    state.tradeRoutes = [];
    return;
  }
  const landPairs = new Set<string>(), seaPairs = new Set<string>();
  for (let c = 0; c < state.geo.count; c++) {
    for (const l of state.links[c] ?? []) {
      const a = cm[c]!, b = cm[l.to]!;
      if (a < 0 || b < 0 || a === b) continue;
      (l.sea ? seaPairs : landPairs).add(a < b ? `${a}-${b}` : `${b}-${a}`);
    }
  }
  const routes: TradeRoute[] = [];
  const blank = { open: true, value: 0, goods: [], food: 0, foodFrom: -1 };
  for (const key of [...landPairs].sort()) {
    const [a, b] = key.split("-").map(Number) as [number, number];
    const way = landPath(state, markets[a]!.centre, markets[b]!.centre, (m) => m === a || m === b);
    if (way) routes.push({ id: routes.length, kind: "land", a, b, path: way.path, km: way.km, ...blank, goods: [] });
  }
  const ports = markets.map((_, m) => marketPort(state, m));
  for (const key of [...seaPairs].sort()) {
    const [a, b] = key.split("-").map(Number) as [number, number];
    const pa = ports[a]!, pb = ports[b]!;
    if (pa < 0 || pb < 0) continue;
    const A = state.geo.counties[pa]!, B = state.geo.counties[pb]!;
    routes.push({ id: routes.length, kind: "sea", a, b, path: [pa, pb], km: Math.hypot(A.x - B.x, A.y - B.y) * state.world.kmPerTile * 1.3, ...blank, goods: [] });
  }
  state.tradeRoutes = routes;
}

/** Is the way clear? Not while a cell on it is occupied or an army at war with its owner stands there. */
function routeOpen(state: GameState, r: TradeRoute, hostile: Set<number>): boolean {
  // v0.5 (user): no dealings between the market towns' rulers, no caravans.
  const markets = state.markets!;
  if (!tradeRelation(state, state.countyOwner[markets[r.a]!.centre]!, state.countyOwner[markets[r.b]!.centre]!)) {
    r.closed = "relations";
    return false;
  }
  for (const c of r.path) if (state.counties[c]!.occupier || hostile.has(c)) {
    r.closed = "war";
    return false;
  }
  r.closed = undefined;
  return true;
}

const NEW_TRADE_PATHS_PER_MONTH = 400;

/** Segments of a path that still lack a road, in order. */
const missingRoads = (state: GameState, path: number[]) => {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < path.length; i++) if (!roadLevel(state, path[i]!, path[i + 1]!)) out.push([path[i]!, path[i + 1]!]);
  return out;
};
/** Is every step of the way on a road (caravans only travel real roads)? */
export const pathRoaded = (state: GameState, path: number[]) => missingRoads(state, path).length === 0;

function wearTrack(state: GameState, a: number, b: number, owner: number): void {
  const key = roadKey(a, b);
  if (state.roads[key]?.level) return;
  state.roads[key] = { a: Math.min(a, b), b: Math.max(a, b), level: 1, building: null, owner, auto: true };
  markRoaded(state, a, b);
}

/**
 * Monthly (v0.5, user): trade wears its own tracks. Along each town's way to its market town (when its
 * ruler deals with the market's), and along each busy land route between market towns, a stretch of
 * level-1 track appears each month until the way is a road end to end; caravans then use it.
 */
export function wearTracksTick(state: GameState): void {
  const markets = state.markets ?? [];
  if (!state.cellMarket) return;
  // v0.6: a world of thousands of towns would find all their ways in one day (a stall): a few
  // hundred a month, the rest the months after.
  let budget = NEW_TRADE_PATHS_PER_MONTH;
  for (let t = 0; t < state.geo.count; t++) {
    const owner = state.countyOwner[t]!;
    const k = state.counties[t]!;
    if (!owner || !k.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) continue;
    const m = state.cellMarket[t]!;
    const centre = markets[m]?.centre ?? -1;
    if (centre < 0 || centre === t || !tradeRelation(state, owner, state.countyOwner[centre]!)) continue;
    if (!k.tradePath) {
      if (budget-- <= 0) continue;
      k.tradePath = landPath(state, t, centre, (x) => x === m)?.path;
    }
    if (!k.tradePath) continue;
    // Two stretches a month, from the town outward.
    for (const gap of missingRoads(state, k.tradePath).slice(0, 2)) wearTrack(state, gap[0], gap[1], owner);
  }
  for (const r of state.tradeRoutes ?? []) {
    if (r.kind !== "land" || !r.open || r.value <= 0) continue;
    const gaps = missingRoads(state, r.path);
    const holder = state.countyOwner[markets[r.a]!.centre]!;
    // From both ends at once: long roads between great towns still get built.
    if (gaps[0]) wearTrack(state, gaps[0][0], gaps[0][1], holder);
    const last = gaps[gaps.length - 1];
    if (last && last !== gaps[0]) wearTrack(state, last[0], last[1], holder);
  }
}

/** Cells where an army stands on the land of a realm it is at war with. */
function hostileCells(state: GameState): Set<number> {
  const out = new Set<number>();
  for (const a of state.armies) {
    const owner = state.countyOwner[a.county]!;
    if (owner && owner !== a.owner && atWar(state, a.owner, owner)) out.add(a.county);
  }
  return out;
}

/** Monthly, before prices: open or close routes, and move goods from cheap to dear (adjusting supply). */
export function flowGoods(state: GameState, supply: Map<string, Float64Array>, rawPrice: (good: string, m: number) => number, basePrice: (good: string) => number): void {
  if (!state.tradeRoutes || state.tradeRoutes.some((r) => !r.kind)) buildTradeRoutes(state);
  const hostile = hostileCells(state);
  for (const r of state.tradeRoutes!) {
    r.open = routeOpen(state, r, hostile);
    r.goods = [];
    r.value = 0;
    if (!r.open) continue;
    const cap = ROUTE_GOODS * routeCapacity(r);
    for (const [good, s] of supply) {
      const pa = rawPrice(good, r.a), pb = rawPrice(good, r.b);
      const [from, to, pf, pt] = pa < pb ? [r.a, r.b, pa, pb] : [r.b, r.a, pb, pa];
      if (pt < pf * GAP || s[from]! <= 0) continue;
      // Carry as much as the route allows, but not so much that the dear market becomes the cheap one.
      const max = Math.min(cap, s[from]! * 0.3);
      const apply = (x: number) => {
        s[from]! -= x;
        s[to]! += x;
      };
      let lo = 0, hi = max;
      apply(max);
      if (rawPrice(good, to) < rawPrice(good, from)) {
        apply(-max);
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) / 2;
          apply(mid);
          const ok = rawPrice(good, to) >= rawPrice(good, from);
          apply(-mid);
          if (ok) lo = mid;
          else hi = mid;
        }
        apply(lo);
      } else lo = max;
      const amount = lo;
      if (amount < 0.05) {
        apply(-amount);
        continue;
      }
      r.goods.push({ id: good, amount, from });
      r.value += amount * basePrice(good) * rawPrice(good, to);
      void pf;
      void pt;
    }
  }
}

/** Monthly, before towns buy food: grain shipped from markets with plenty to those short of it. */
export function flowFood(state: GameState): void {
  const markets = state.markets ?? [];
  for (const r of state.tradeRoutes ?? []) {
    r.food = 0;
    r.foodFrom = -1;
    if (!r.open) continue;
    const A = markets[r.a]!, B = markets[r.b]!;
    const [from, to] = A.foodPrice <= B.foodPrice ? [A, B] : [B, A];
    if (to.foodPrice < from.foodPrice * GAP || from.stock <= 0) continue;
    const amount = Math.min(ROUTE_FOOD * routeCapacity(r), from.stock * 0.4);
    from.stock -= amount;
    to.stock += amount;
    r.food = amount;
    r.foodFrom = from.id;
    const value = amount * to.foodPrice;
    r.value += value;
  }
}

/** The caravans' trade counts toward both markets' trade (and so their profit). */
export function caravanTrade(state: GameState): void {
  const markets = state.markets ?? [];
  for (const r of state.tradeRoutes ?? []) {
    if (!r.value) continue;
    markets[r.a]!.trade += r.value / 2;
    markets[r.b]!.trade += r.value / 2;
  }
}
