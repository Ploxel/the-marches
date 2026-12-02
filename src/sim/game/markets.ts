// Markets (v0.5, after EU5; user 2026-12-01/02): the land is split into market regions,
// each centred on a great town and drawn by distance over land and sea. A market sets
// prices by scarcity — a good its region lacks is dear there, a good it is full of is
// cheap. Every member sells its goods and food there, and the market's profit (a share of
// all its trade) is split by **influence** (user 2026-12-02): a realm with 80 % of a
// market's influence takes 80 % of its profit and the rest share what is left. Influence
// comes from the people and towns a realm has in the region; the holder of the market town
// gets a large bonus, so conquering it pays. Caravans between markets come later.
import { MinHeap } from "./heap";
import { flowGoods } from "./caravans";
import { countyName, countyPopCap } from "./counties";
import { RESOURCES, casillaOutput, resourceOf } from "./resources";
import type { GameState } from "./types";

export interface Market {
  id: number;
  name: string;
  /** Cell of the market town. */
  centre: number;
  /** Price multiplier per resource id (1 = the world's usual price). */
  prices: Record<string, number>;
  /** Gold per unit of food (a unit feeds one person for a month). */
  foodPrice: number;
  /** Food held by the market's traders (spoils a little each month). */
  stock: number;
  /** Last month's trade (gold): goods and food sold and bought here. */
  trade: number;
  /** Last month's food grown and eaten in the region (for prices and the market window). */
  foodMade: number;
  foodEaten: number;
  /** Food eaten over food grown, averaged over about half a year (missing in old saves). */
  foodRatio?: number;
  /** Share of the market's influence per realm id (sums to 1; missing in old saves). */
  influence?: Record<number, number>;
}

/**
 * Influence in each market: a realm's people in the region, with its towns counting double
 * (trade lives in towns), plus a bonus for the holder of the market town.
 */
export function updateInfluence(state: GameState): void {
  const markets = state.markets ?? [];
  if (!markets.length || !state.cellMarket) return;
  const power = markets.map(() => new Map<number, number>());
  for (let c = 0; c < state.geo.count; c++) {
    const owner = state.countyOwner[c]!;
    const m = state.cellMarket[c]!;
    if (!owner || m < 0) continue;
    const k = state.counties[c]!;
    const town = k.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");
    const p = k.population * (town ? 2 : 1) * (1 + k.development / 100);
    if (p > 0) power[m]!.set(owner, (power[m]!.get(owner) ?? 0) + p);
  }
  markets.forEach((m, i) => {
    const pw = power[i]!;
    const holder = state.countyOwner[m.centre]!;
    let total = 0;
    for (const v of pw.values()) total += v;
    if (holder && total > 0) {
      const others = total - (pw.get(holder) ?? 0);
      pw.set(holder, (pw.get(holder) ?? 0) + Math.max(others * CENTRE_INFLUENCE, total * 0.1));
      total = 0;
      for (const v of pw.values()) total += v;
    }
    const inf: Record<number, number> = {};
    for (const [r, v] of pw) if (total > 0) inf[r] = v / total;
    m.influence = inf;
  });
}

/** About this many markets on a continent the size of Sundermark. */
export const MARKET_TARGET = 14;
/** Base price of a unit of food. */
export const FOOD_PRICE = 0.01;
/** Share of a market's trade that is profit, split among its members by influence. */
export const MARKET_PROFIT = 0.15;
/** The market town's holder gains influence equal to this share of everyone else's. */
export const CENTRE_INFLUENCE = 0.5;
export const PRICE_MIN = 0.4;
export const PRICE_MAX = 2.5;
const STOCK_SPOILAGE = 0.15;

export const marketOf = (state: GameState, cell: number): Market | undefined => {
  const m = state.cellMarket?.[cell] ?? -1;
  return m >= 0 ? state.markets?.[m] : undefined;
};
/** The realm holding a market's centre. */
export const marketHolder = (state: GameState, m: Market) => state.countyOwner[m.centre]!;
/** Price multiplier of a resource in the cell's market (1 without a market). */
export const priceAt = (state: GameState, cell: number, resource: string) => marketOf(state, cell)?.prices[resource] ?? 1;

const isTown = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");

/** Match setup: pick market towns (the greatest, spread apart) and draw each market's region. */
export function generateMarkets(state: GameState): void {
  const geo = state.geo;
  const towns: number[] = [];
  for (let c = 0; c < geo.count; c++) if (isTown(state, c)) towns.push(c);
  towns.sort((a, b) => countyPopCap(state, state.counties[b]!) - countyPopCap(state, state.counties[a]!) || a - b);
  let land = 0;
  for (const g of geo.counties) land += g.area;
  const spacing = Math.sqrt(land / MARKET_TARGET);
  const centres: number[] = [];
  for (const t of towns) {
    const T = geo.counties[t]!;
    if (centres.every((c) => Math.hypot(geo.counties[c]!.x - T.x, geo.counties[c]!.y - T.y) >= spacing)) centres.push(t);
  }
  state.markets = centres.map((c, id) => ({ id, name: `${countyName(state, c)} market`, centre: c, prices: {}, foodPrice: FOOD_PRICE, stock: 0, trade: 0, foodMade: 0, foodEaten: 0 }));
  // Regions: nearest centre by travel distance (sea crossings count double).
  const cellMarket = new Int32Array(geo.count).fill(-1);
  const dist = new Float64Array(geo.count).fill(Infinity);
  const heap = new MinHeap();
  centres.forEach((c, id) => {
    dist[c] = 0;
    cellMarket[c] = id;
    heap.push(0, c);
  });
  while (heap.size) {
    const c = heap.pop()!;
    for (const l of state.links[c] ?? []) {
      const d = dist[c]! + l.km * (l.sea ? 2 : 1);
      if (d < dist[l.to]!) {
        dist[l.to] = d;
        cellMarket[l.to] = cellMarket[c]!;
        heap.push(d, l.to);
      }
    }
  }
  // Anything no route reaches joins the nearest centre as the crow flies.
  for (let c = 0; c < geo.count; c++) {
    if (cellMarket[c]! >= 0 || !centres.length) continue;
    const C = geo.counties[c]!;
    let best = 0, bd = Infinity;
    centres.forEach((m, id) => {
      const d = Math.hypot(geo.counties[m]!.x - C.x, geo.counties[m]!.y - C.y);
      if (d < bd) [bd, best] = [d, id];
    });
    cellMarket[c] = best;
  }
  state.cellMarket = cellMarket;
  updatePrices(state);
  updateInfluence(state);
}

/** Base prices by id (built on first use: resources.ts and this module import each other). */
let RES_PRICE: Map<string, number> | null = null;
const basePrice = (id: string) => (RES_PRICE ??= new Map(RESOURCES.map((r) => [r.id, r.price]))).get(id) ?? 1;

/** Monthly: prices follow each region's supply against its people, relative to the whole world. */
export function updatePrices(state: GameState): void {
  const markets = state.markets ?? [];
  if (!markets.length || !state.cellMarket) return;
  const n = markets.length;
  const pop = new Float64Array(n);
  const supply = new Map<string, Float64Array>();
  for (const r of RESOURCES) supply.set(r.id, new Float64Array(n));
  let popW = 0;
  for (let c = 0; c < state.geo.count; c++) {
    const m = state.cellMarket[c]!;
    if (m < 0) continue;
    const people = state.counties[c]!.population;
    pop[m]! += people;
    popW += people;
    const units = casillaOutput(state, c);
    if (units) supply.get(resourceOf(state, c)!.id)![m]! += units;
  }
  const worldSupply = new Map<string, number>();
  for (const [id, s] of supply) worldSupply.set(id, s.reduce((a, b) => a + b, 0));
  // The region's share of the world's buyers against its share of the supply (softened by a
  // little trade from elsewhere, so one mine more or less doesn't swing a price to its limit).
  const priceOf = (good: string, m: number) => {
    const sW = worldSupply.get(good)!;
    if (!(sW > 0 && popW > 0 && pop[m]! > 0)) return 1;
    const soft = 0.3 / n;
    return Math.min(PRICE_MAX, Math.max(PRICE_MIN, Math.sqrt((pop[m]! / popW + soft) / (supply.get(good)![m]! / sW + soft))));
  };
  // v0.5 caravans: goods move from cheap to dear along open routes before prices settle.
  flowGoods(state, supply, priceOf, basePrice);
  for (const r of RESOURCES) {
    for (let m = 0; m < n; m++) {
      markets[m]!.prices[r.id] = priceOf(r.id, m);
    }
  }
  for (const m of markets) {
    // Food: dear where the region eats more than it grows.
    // Averaged over about half a year, so the price follows the region's harvests, not the season.
    const now = m.foodMade > 0 ? m.foodEaten / m.foodMade : 1;
    const ratio = (m.foodRatio = m.foodRatio === undefined || m.foodMade === 0 ? now : m.foodRatio * 0.85 + now * 0.15);
    m.foodPrice = FOOD_PRICE * Math.min(3, Math.max(0.5, ratio ** 1.5));
    m.stock *= 1 - STOCK_SPOILAGE;
  }
}
