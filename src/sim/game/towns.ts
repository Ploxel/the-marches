// Living towns (v0.2): what a settlement holds, derived from its people alone.
// No villager or building is stored — a town's trades, inns, smithies and
// homes follow from its population through "support values" (one business
// per N inhabitants), the classic demographic rule of thumb popularised by
// S. John Ross's *Medieval Demographics Made Easy*. Rules in the spirit of
// fantasy town generators sit on top: a first-building threshold (a hamlet
// still has its smith and its alehouse), a minimum size for rare trades, and
// site requirements (tanners and dyers need a river, boatwrights a coast).
// Trades belong to guilds, which the renderer gathers into quarters. All
// values are our own approximations, rounded and grouped for the game.
import type { County, GameState, HoldingKind } from "./types";
import type { World } from "../world/world";
import { DAYS_PER_WEEK, isWeekTick } from "./calendar";
import { leviesAway } from "./levies";

/** How a trade shows on the map. */
export type TradeKind = "shop" | "tavern" | "smithy" | "tannery" | "mill" | "chapel" | "guard" | "brewery" | "pottery" | "dock" | "hall" | "school";
/** Which quarter a trade gathers in. */
export type Guild = "market" | "food" | "textile" | "leather" | "metal" | "building" | "brewing" | "pottery" | "inn" | "luxury" | "learning" | "religion" | "military" | "waterfront" | "governance" | "milling";

export interface Trade {
  name: string;
  /** Inhabitants needed to support one. */
  support: number;
  kind: TradeKind;
  guild: Guild;
  /** None below this population. */
  minPop?: number;
  /** One stands as soon as the town reaches this population, whatever the support value says. */
  first?: number;
  needs?: "river" | "coast" | "water";
}

export const TRADES: Trade[] = [
  { name: "Shoemakers", support: 150, kind: "shop", guild: "leather" },
  { name: "Tailors", support: 250, kind: "shop", guild: "textile" },
  { name: "Furriers", support: 250, kind: "shop", guild: "textile" },
  { name: "Barbers", support: 350, kind: "shop", guild: "market" },
  { name: "Taverns", support: 400, kind: "tavern", guild: "inn", first: 60 },
  { name: "Fishermen", support: 400, kind: "dock", guild: "waterfront", needs: "water" },
  { name: "Old-clothes sellers", support: 400, kind: "shop", guild: "market" },
  { name: "Masons", support: 500, kind: "shop", guild: "building" },
  { name: "Carpenters", support: 550, kind: "shop", guild: "building" },
  { name: "Weavers", support: 600, kind: "shop", guild: "textile" },
  { name: "Coopers", support: 700, kind: "shop", guild: "building" },
  { name: "Chandlers", support: 700, kind: "shop", guild: "market" },
  { name: "Bakers", support: 800, kind: "shop", guild: "food" },
  { name: "Wine sellers", support: 900, kind: "shop", guild: "food" },
  { name: "Millers", support: 1000, kind: "mill", guild: "milling", first: 120 },
  { name: "Potters", support: 1000, kind: "pottery", guild: "pottery", minPop: 300 },
  { name: "Saddlers", support: 1000, kind: "shop", guild: "leather" },
  { name: "Brewers", support: 1200, kind: "brewery", guild: "brewing", minPop: 400 },
  { name: "Butchers", support: 1200, kind: "shop", guild: "food" },
  { name: "Fishmongers", support: 1200, kind: "shop", guild: "food", needs: "water" },
  { name: "Blacksmiths", support: 1500, kind: "smithy", guild: "metal", first: 100 },
  { name: "Chapels", support: 1500, kind: "chapel", guild: "religion", first: 200 },
  { name: "Dyers", support: 1500, kind: "tannery", guild: "textile", minPop: 800, needs: "river" },
  { name: "Physicians", support: 1700, kind: "shop", guild: "luxury", minPop: 800 },
  { name: "Locksmiths", support: 1900, kind: "shop", guild: "metal", minPop: 800 },
  { name: "Inns", support: 2000, kind: "tavern", guild: "inn", minPop: 500 },
  { name: "Tanners", support: 2000, kind: "tannery", guild: "leather", minPop: 400, needs: "river" },
  { name: "Watch posts", support: 2000, kind: "guard", guild: "military", minPop: 600 },
  { name: "Boatwrights", support: 2000, kind: "dock", guild: "waterfront", minPop: 800, needs: "coast" },
  { name: "Cutlers", support: 2300, kind: "shop", guild: "metal", minPop: 1200 },
  { name: "Armourers", support: 2500, kind: "smithy", guild: "metal", minPop: 1500 },
  { name: "Jewellers", support: 2500, kind: "shop", guild: "luxury", minPop: 1500 },
  { name: "Spice merchants", support: 3000, kind: "shop", guild: "luxury", minPop: 2000 },
  { name: "Bookbinders", support: 4000, kind: "shop", guild: "learning", minPop: 2500 },
  { name: "Guild halls", support: 6000, kind: "hall", guild: "governance", minPop: 2300, first: 2300 },
  { name: "Town hall", support: 1e9, kind: "hall", guild: "governance", first: 1600 },
  { name: "Colleges", support: 8000, kind: "school", guild: "learning", minPop: 6000, first: 6000 },
];

export const PEOPLE_PER_HOUSEHOLD = 5;
/** On the map one roof stands for this many people (towns are drawn exaggerated). */
export const PEOPLE_PER_ROOF = 30;
/** Workshops share a street front: one shop sprite per this many shops of a guild. */
const TRADES_PER_SHOP_ROOF = 5;
/** Rural counties: most people live on farmsteads; this share clusters at the seat as a hamlet. */
export const RURAL_HAMLET_SHARE = 0.25;
/** Clergy, watchmen and noble households per inhabitant (Medieval Demographics rule of thumb). */
export const CLERGY_PER = 40;
export const WATCH_PER = 150;
export const NOBLES_PER = 200;

/** Ten sizes, as in fantasy town generators; thresholds fitted to our county populations. */
export const TIER_POP = [120, 350, 700, 1100, 1600, 2300, 3200, 4500, 6500];
export const TIER_NAMES = ["Hamlet", "Village", "Big village", "Small town", "Town", "Big town", "Small city", "City", "Big city", "Metropolis"];
/** From this tier a town raises walls on its own (or earlier with the Walls building). */
export const WALLED_TIER = 6;

export function settlementTier(pop: number): number {
  let t = 0;
  while (t < TIER_POP.length && pop >= TIER_POP[t]!) t++;
  return t;
}
export const tierName = (t: number) => TIER_NAMES[t] ?? "Hamlet";

/** Main roads a town of this tier has filled: dead-end or through-road for a village, up to six ways for a metropolis. */
export function roadsForTier(tier: number): number {
  return tier <= 1 ? 2 : tier <= 5 ? 4 : tier <= 7 ? 5 : 6;
}

/** What a settlement's spot offers. */
export interface TownSite {
  river: boolean;
  coast: boolean;
  climate: "temperate" | "arid" | "cold";
}

const ARID = new Set([1, 3]); // hot desert, savanna
const COLD = new Set([2, 9, 10, 11]); // cold desert, taiga, tundra, glacier

/** River, coast and climate at a cell and the cells around it. */
export function townSite(state: GameState, cell: number): TownSite {
  return worldTownSite(state.world, cell);
}

/** The same from the world alone (the town lab has no game). */
export function worldTownSite(w: World, cell: number): TownSite {
  let river = w.river[cell]! > 0;
  let coast = !!w.coast[cell];
  for (let k = w.nbOffset[cell]!; k < w.nbOffset[cell + 1]!; k++) {
    const nb = w.nb[k]!;
    if (w.river[nb]! > 0) river = true;
    if (w.water[nb] && !w.lake[nb]) coast = true;
  }
  const b = w.biome[cell]!;
  return { river, coast, climate: ARID.has(b) ? "arid" : COLD.has(b) ? "cold" : "temperate" };
}

/** A stable 0..1 threshold per (place, trade): counts rise smoothly and never flicker. */
function threshold(seed: number, k: number): number {
  let h = (seed * 374761393 + k * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const allowed = (t: Trade, site?: TownSite) =>
  !t.needs || !site || (t.needs === "river" ? site.river : t.needs === "coast" ? site.coast : site.river || site.coast);

/** How many of a trade `pop` people support: floor of the expectation, plus one past a stable threshold. */
export function tradeCount(pop: number, trade: Trade, seed: number, k: number, site?: TownSite): number {
  if (!allowed(trade, site) || pop < (trade.minPop ?? 0)) return 0;
  const e = pop / trade.support;
  const n = Math.floor(e) + (e - Math.floor(e) > threshold(seed, k) ? 1 : 0);
  return trade.first !== undefined && pop >= trade.first ? Math.max(1, n) : n;
}

/** Buildings of one kind and guild on the map. */
export interface TownBuilding {
  kind: TradeKind;
  guild: Guild;
  count: number;
}

export interface TownProfile {
  population: number;
  tier: number;
  households: number;
  /** Trade name → count, only those present, most numerous first. */
  trades: { name: string; count: number; kind: TradeKind; guild: Guild }[];
  /** Map buildings other than homes and mills, grouped by kind and guild. */
  buildings: TownBuilding[];
  homes: number;
  mills: number;
  clergy: number;
  watch: number;
  nobles: number;
}

/** Everything a settlement of `pop` people holds. `seed` keeps rounding stable per place. */
export function townProfile(pop: number, seed: number, holding?: HoldingKind, site?: TownSite): TownProfile {
  const trades: TownProfile["trades"] = [];
  const shops = new Map<Guild, number>();
  const buildings: TownBuilding[] = [];
  let mills = 0;
  TRADES.forEach((t, k) => {
    const n = tradeCount(pop, t, seed, k, site);
    if (n <= 0) return;
    trades.push({ name: t.name, count: n, kind: t.kind, guild: t.guild });
    if (t.kind === "mill") mills += n;
    else if (t.kind === "shop") shops.set(t.guild, (shops.get(t.guild) ?? 0) + n);
    else buildings.push({ kind: t.kind, guild: t.guild, count: n });
  });
  // A castle keeps a forge and a watch from the start.
  if (holding === "castle") {
    if (!buildings.some((b) => b.kind === "smithy")) buildings.push({ kind: "smithy", guild: "metal", count: 1 });
    if (!buildings.some((b) => b.kind === "guard")) buildings.push({ kind: "guard", guild: "military", count: 1 });
  }
  for (const [guild, n] of shops) {
    const roofs = Math.round(n / TRADES_PER_SHOP_ROOF);
    if (roofs > 0) buildings.push({ kind: "shop", guild, count: roofs });
  }
  const special = buildings.reduce((s, b) => s + b.count, 0);
  const homes = Math.max(1, Math.round(2 + pop / PEOPLE_PER_ROOF) - special);
  return {
    population: pop,
    tier: settlementTier(pop),
    households: Math.round(pop / PEOPLE_PER_HOUSEHOLD),
    trades: trades.sort((a, b) => b.count - a.count),
    buildings,
    homes,
    mills,
    clergy: Math.round(pop / CLERGY_PER),
    watch: Math.round(pop / WATCH_PER),
    nobles: Math.round(pop / NOBLES_PER),
  };
}

/** Roofs a profile puts on lots (homes and trades; mills stand in the fields). */
export const roofsOf = (p: TownProfile) => p.homes + p.buildings.reduce((s, b) => s + b.count, 0);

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
  if (!isWeekTick(state.tick)) return; // v0.3 weekly cycle
  // Men away at war still have homes: they count toward the peak, so their towns show no ruins (v0.4).
  const away = leviesAway(state);
  for (const c of state.counties) {
    const pop = c.population + (away.get(c.id) ?? 0);
    if (pop >= c.peak) c.peak = pop;
    else c.peak = Math.max(pop, c.peak - c.peak * PEAK_DECAY_PER_DAY * DAYS_PER_WEEK);
  }
}
