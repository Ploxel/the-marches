// Caravans (v0.5; user 2026-12-02): automatic trade between neighbouring markets, by land
// and by sea. Each month, along every open route, goods flow from the market where they are
// cheap to the one where they are dear — evening out prices — and grain is shipped to where
// food is short. The trade counts toward both markets' profit (shared by influence). A route
// is closed while its way is occupied or an army at war stands on it. On the map, wagons and
// ships move along the routes.
import { MinHeap } from "./heap";
import { atWar } from "./diplomacy";
import type { GameState } from "./types";

export interface TradeRoute {
  id: number;
  /** Market ids at each end (a < b). */
  a: number;
  b: number;
  /** Cells from a's market town to b's. */
  path: number[];
  /** 1 where the step path[i] → path[i+1] is by sea. */
  sea: number[];
  km: number;
  open: boolean;
  /** Last month: gold of trade carried, goods moved (from = market id they left) and food shipped. */
  value: number;
  goods: { id: string; amount: number; from: number }[];
  food: number;
  foodFrom: number;
}

/** Units of one good a route carries a month (sea routes carry more). */
export const ROUTE_GOODS = 1.5;
/** Food a route ships a month at most. */
export const ROUTE_FOOD = 1500;
const SEA_FACTOR = 1.5;
/** Goods only move when the dear market pays this much more. */
const GAP = 1.15;

export const routeCapacity = (r: TradeRoute) => (r.sea.some((s) => s) ? SEA_FACTOR : 1);
export const routesOfMarket = (state: GameState, m: number) => (state.tradeRoutes ?? []).filter((r) => r.a === m || r.b === m);

/** Routes between markets that touch (over land or sea), along the shortest way through the two regions. */
export function buildTradeRoutes(state: GameState): void {
  const cm = state.cellMarket;
  const markets = state.markets ?? [];
  if (!cm || markets.length < 2) {
    state.tradeRoutes = [];
    return;
  }
  const pairs = new Set<string>();
  for (let c = 0; c < state.geo.count; c++) {
    for (const l of state.links[c] ?? []) {
      const a = cm[c]!, b = cm[l.to]!;
      if (a >= 0 && b >= 0 && a !== b) pairs.add(a < b ? `${a}-${b}` : `${b}-${a}`);
    }
  }
  const routes: TradeRoute[] = [];
  for (const key of [...pairs].sort()) {
    const [a, b] = key.split("-").map(Number) as [number, number];
    const from = markets[a]!.centre, to = markets[b]!.centre;
    const dist = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, { c: number; sea: boolean }>();
    const heap = new MinHeap();
    heap.push(0, from);
    while (heap.size) {
      const c = heap.pop()!;
      if (c === to) break;
      const dc = dist.get(c)!;
      for (const l of state.links[c] ?? []) {
        const m = cm[l.to]!;
        if (m !== a && m !== b) continue;
        const d = dc + l.km * (l.sea ? 0.8 : 1); // ships are cheaper per km
        if (d < (dist.get(l.to) ?? Infinity)) {
          dist.set(l.to, d);
          prev.set(l.to, { c, sea: l.sea });
          heap.push(d, l.to);
        }
      }
    }
    if (!prev.has(to)) continue;
    const path = [to];
    const sea: number[] = [];
    for (let c = to; c !== from; ) {
      const p = prev.get(c)!;
      path.push(p.c);
      sea.push(p.sea ? 1 : 0);
      c = p.c;
    }
    path.reverse();
    sea.reverse();
    let km = 0;
    for (let i = 0; i + 1 < path.length; i++) km += state.links[path[i]!]!.find((l) => l.to === path[i + 1])?.km ?? 0;
    routes.push({ id: routes.length, a, b, path, sea, km, open: true, value: 0, goods: [], food: 0, foodFrom: -1 });
  }
  state.tradeRoutes = routes;
}

/** Is the way clear? Not while a cell on it is occupied or an army at war with its owner stands there. */
function routeOpen(state: GameState, r: TradeRoute, hostile: Set<number>): boolean {
  for (const c of r.path) if (state.counties[c]!.occupier || hostile.has(c)) return false;
  return true;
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
  if (!state.tradeRoutes) buildTradeRoutes(state);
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
