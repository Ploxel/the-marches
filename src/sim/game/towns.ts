// Living towns (v0.2): what a settlement holds, derived from its people alone.
// No villager or building is stored — a town's trades, inns, smithies and
// homes follow from its population through "support values" (one business
// per N inhabitants), the classic demographic rule of thumb popularised by
// S. John Ross's *Medieval Demographics Made Easy*. The values below are our
// own approximations in that spirit, rounded and grouped for the game.
// The renderer (render/townPlan.ts) lays the resulting buildings out on a
// growing street plan; the county panel lists the trades.
import type { County, GameState, HoldingKind } from "./types";

/** How a trade shows on the map. */
export type TradeKind = "shop" | "tavern" | "smithy" | "tannery" | "mill" | "chapel" | "guard";

export interface Trade {
  name: string;
  /** Inhabitants needed to support one. */
  support: number;
  kind: TradeKind;
}

export const TRADES: Trade[] = [
  { name: "Shoemakers", support: 150, kind: "shop" },
  { name: "Tailors", support: 250, kind: "shop" },
  { name: "Furriers", support: 250, kind: "shop" },
  { name: "Barbers", support: 350, kind: "shop" },
  { name: "Taverns", support: 400, kind: "tavern" },
  { name: "Old-clothes sellers", support: 400, kind: "shop" },
  { name: "Masons", support: 500, kind: "shop" },
  { name: "Carpenters", support: 550, kind: "shop" },
  { name: "Weavers", support: 600, kind: "shop" },
  { name: "Coopers", support: 700, kind: "shop" },
  { name: "Chandlers", support: 700, kind: "shop" },
  { name: "Bakers", support: 800, kind: "shop" },
  { name: "Wine sellers", support: 900, kind: "shop" },
  { name: "Saddlers", support: 1000, kind: "shop" },
  { name: "Millers", support: 1000, kind: "mill" },
  { name: "Butchers", support: 1200, kind: "shop" },
  { name: "Fishmongers", support: 1200, kind: "shop" },
  { name: "Blacksmiths", support: 1500, kind: "smithy" },
  { name: "Chapels", support: 1500, kind: "chapel" },
  { name: "Physicians", support: 1700, kind: "shop" },
  { name: "Ropemakers", support: 1900, kind: "shop" },
  { name: "Inns", support: 2000, kind: "tavern" },
  { name: "Tanners", support: 2000, kind: "tannery" },
  { name: "Watch posts", support: 2000, kind: "guard" },
  { name: "Jewellers", support: 2500, kind: "shop" },
  { name: "Spice merchants", support: 3000, kind: "shop" },
  { name: "Bookbinders", support: 4000, kind: "shop" },
];

export const PEOPLE_PER_HOUSEHOLD = 5;
/** On the map one roof stands for this many people (towns are drawn exaggerated). */
export const PEOPLE_PER_ROOF = 30;
/** Workshops share a street front: one shop sprite per this many retail trades. */
const TRADES_PER_SHOP_ROOF = 6;
/** Rural counties: most people live on farmsteads; this share clusters at the seat as a hamlet. */
export const RURAL_HAMLET_SHARE = 0.25;

export const TIER_POP = [300, 900, 2200, 5000];
export const TIER_NAMES = ["Hamlet", "Village", "Town", "City", "Great city"];

export function settlementTier(pop: number): number {
  let t = 0;
  while (t < TIER_POP.length && pop >= TIER_POP[t]!) t++;
  return t;
}
export const tierName = (t: number) => TIER_NAMES[t] ?? "Hamlet";

/** A stable 0..1 threshold per (place, trade): counts rise smoothly and never flicker. */
function threshold(seed: number, k: number): number {
  let h = (seed * 374761393 + k * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How many of a trade `pop` people support: floor of the expectation, plus one past a stable threshold. */
export function tradeCount(pop: number, trade: Trade, seed: number, k: number): number {
  const e = pop / trade.support;
  return Math.floor(e) + (e - Math.floor(e) > threshold(seed, k) ? 1 : 0);
}

export interface TownProfile {
  population: number;
  tier: number;
  households: number;
  /** Trade name → count, only those present. */
  trades: { name: string; count: number; kind: TradeKind }[];
  /** Map buildings by kind (homes included). */
  roofs: Record<TradeKind | "home", number>;
}

/** Everything a settlement of `pop` people holds. `seed` keeps rounding stable per place. */
export function townProfile(pop: number, seed: number, holding?: HoldingKind): TownProfile {
  const trades: TownProfile["trades"] = [];
  const kinds: Record<TradeKind, number> = { shop: 0, tavern: 0, smithy: 0, tannery: 0, mill: 0, chapel: 0, guard: 0 };
  TRADES.forEach((t, k) => {
    const n = tradeCount(pop, t, seed, k);
    if (n > 0) {
      trades.push({ name: t.name, count: n, kind: t.kind });
      kinds[t.kind] += n;
    }
  });
  // A castle keeps a forge and a watch from the start; a temple town has its chapels.
  if (holding === "castle") {
    kinds.smithy = Math.max(1, kinds.smithy);
    kinds.guard = Math.max(1, kinds.guard);
  }
  const shopRoofs = Math.round(kinds.shop / TRADES_PER_SHOP_ROOF);
  const special = shopRoofs + kinds.tavern + kinds.smithy + kinds.tannery + kinds.chapel + kinds.guard;
  const home = Math.max(1, Math.round(2 + pop / PEOPLE_PER_ROOF) - special);
  return {
    population: pop,
    tier: settlementTier(pop),
    households: Math.round(pop / PEOPLE_PER_HOUSEHOLD),
    trades: trades.sort((a, b) => b.count - a.count),
    roofs: { home, shop: shopRoofs, tavern: kinds.tavern, smithy: kinds.smithy, tannery: kinds.tannery, mill: kinds.mill, chapel: kinds.chapel, guard: kinds.guard },
  };
}

/** People of a county living in each of its standing settlements (principal first), or in its seat hamlet if rural. */
export function townPopulations(county: County): number[] {
  const built = county.holdings.filter((h) => h.daysLeft <= 0);
  if (!built.length) return [county.population * RURAL_HAMLET_SHARE];
  const w = built.map((_, k) => (k === 0 ? 1 : 0.55));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => (county.population * x) / sum);
}

// ---------- ruins: a town that shrinks leaves its empty houses standing ----------

const PEAK_DECAY_PER_DAY = 0.0002; // ruins fade over a decade or so

/** Daily: remember each county's recent peak population (ruins are drawn between it and the present). */
export function townsTick(state: GameState): void {
  for (const c of state.counties) {
    if (c.population >= c.peak) c.peak = c.population;
    else c.peak = Math.max(c.population, c.peak - c.peak * PEAK_DECAY_PER_DAY);
  }
}
