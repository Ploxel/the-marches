// v0.5 resources (user, 2026-12-01; after EU5's raw goods): every casilla holds at most one
// natural resource, drawn from its biome, terrain, coast and rivers. Each resource also has
// broad regions where it is common and others where it is absent (value noise), so the map is
// unequal on purpose — scarcity is what will drive trade. Hidden (◆) resources are unknown until
// the casilla is settled (exploration and prospecting come later). Fixed per match: rebuilt from
// the world and the seed, then saved (mines will deplete).
import { SECOND_OUTPUT, outputBoost, secondOutput } from "./improvements";
import { priceAt } from "./markets";
import { valueNoise } from "../world/subcells";
import { Terrain } from "../world/terrain";
import type { GameState } from "./types";

export type ResourceGroup = "food" | "materials" | "coin" | "valuables" | "fantasy";

/** What a casilla offers to weigh a resource: Azgaar biome, terrain, height (0–100), water and soil. */
interface Spot {
  biome: number;
  terrain: number;
  h: number;
  coast: boolean;
  river: boolean;
  fert: number;
}

export interface ResourceDef {
  id: string;
  name: string;
  group: ResourceGroup;
  /** Base price in gold per unit (markets will move it). */
  price: number;
  /** Unknown until the casilla is settled (◆). */
  hidden: boolean;
  /** How the land is worked for it (button label and map icon later). */
  work: "farm" | "herd" | "fish" | "hunt" | "cut" | "quarry" | "mine" | "gather";
  /** Size of its regions in tiles, and how much of the map has none of it (0 = everywhere it fits). */
  region: number;
  scarcity: number;
  /** Chance weight on a casilla (0 = never). */
  weight: (s: Spot) => number;
}

// Azgaar biome ids.
const MARINE = 0, HOT_DESERT = 1, COLD_DESERT = 2, SAVANNA = 3, GRASSLAND = 4, TROP_SEASONAL = 5, TEMP_DECIDUOUS = 6;
const TROP_RAIN = 7, TEMP_RAIN = 8, TAIGA = 9, TUNDRA = 10, WETLAND = 12;
const is = (b: number, ...ids: number[]) => ids.includes(b);
const warm = (b: number) => is(b, HOT_DESERT, SAVANNA, TROP_SEASONAL, TROP_RAIN);
const temperate = (b: number) => is(b, MARINE, GRASSLAND, TEMP_DECIDUOUS, TEMP_RAIN);
const cold = (b: number) => is(b, TAIGA, TUNDRA);
const forest = (b: number) => is(b, TROP_SEASONAL, TEMP_DECIDUOUS, TROP_RAIN, TEMP_RAIN, TAIGA);
const hills = (s: Spot) => s.terrain === Terrain.Hills;
const peaks = (s: Spot) => s.terrain === Terrain.Mountains;
const open = (s: Spot) => s.terrain === Terrain.Plains || s.terrain === Terrain.Grassland;

export const RESOURCES: ResourceDef[] = [
  // ---- Food (one bar, each with its own price) ----
  { id: "grain", name: "Grain", group: "food", price: 1, hidden: false, work: "farm", region: 0, scarcity: 0, weight: (s) => (open(s) && (temperate(s.biome) || s.biome === SAVANNA) ? 4 + s.fert * 3 : 0) },
  { id: "rice", name: "Rice", group: "food", price: 1, hidden: false, work: "farm", region: 120, scarcity: 0.3, weight: (s) => (s.biome === WETLAND || (warm(s.biome) && s.river) ? 4 : 0) },
  { id: "livestock", name: "Livestock", group: "food", price: 1.5, hidden: false, work: "herd", region: 0, scarcity: 0, weight: (s) => (is(s.biome, GRASSLAND, SAVANNA, MARINE) && !peaks(s) ? 3 : hills(s) && temperate(s.biome) ? 2 : 0) },
  { id: "sheep", name: "Sheep and goats", group: "food", price: 1.5, hidden: false, work: "herd", region: 0, scarcity: 0, weight: (s) => (hills(s) ? 3 : s.biome === COLD_DESERT ? 2.5 : s.biome === GRASSLAND ? 1 : 0) },
  { id: "fish", name: "Fish", group: "food", price: 1, hidden: false, work: "fish", region: 0, scarcity: 0, weight: (s) => (s.coast ? 4 : s.river ? 1.2 : 0) },
  { id: "game", name: "Game", group: "food", price: 1, hidden: false, work: "hunt", region: 0, scarcity: 0, weight: (s) => (forest(s.biome) ? 3 : s.biome === TUNDRA ? 1 : 0) },
  { id: "fruit", name: "Fruit and olives", group: "food", price: 2, hidden: false, work: "farm", region: 150, scarcity: 0.3, weight: (s) => (warm(s.biome) && !peaks(s) && s.biome !== HOT_DESERT ? 2.5 : s.biome === HOT_DESERT && s.river ? 2 : 0) },
  { id: "vines", name: "Vines", group: "food", price: 3, hidden: false, work: "farm", region: 160, scarcity: 0.45, weight: (s) => (hills(s) && (temperate(s.biome) || s.biome === SAVANNA) ? 2.5 : 0) },
  { id: "honey", name: "Honey", group: "food", price: 2, hidden: false, work: "gather", region: 0, scarcity: 0, weight: (s) => (temperate(s.biome) && !peaks(s) ? 0.8 : 0) },
  { id: "mushrooms", name: "Deep mushrooms", group: "food", price: 2, hidden: true, work: "gather", region: 120, scarcity: 0.4, weight: (s) => (peaks(s) ? 0.8 : 0) },
  // ---- Materials ----
  { id: "timber", name: "Timber", group: "materials", price: 1, hidden: false, work: "cut", region: 0, scarcity: 0, weight: (s) => (forest(s.biome) ? 4 : 0) },
  { id: "stone", name: "Stone", group: "materials", price: 1, hidden: false, work: "quarry", region: 0, scarcity: 0, weight: (s) => (hills(s) ? 2.5 : peaks(s) ? 2 : 0) },
  { id: "clay", name: "Clay", group: "materials", price: 0.5, hidden: false, work: "quarry", region: 0, scarcity: 0, weight: (s) => (s.river && open(s) ? 1.5 : s.biome === WETLAND ? 1.5 : 0) },
  { id: "iron", name: "Iron", group: "materials", price: 3, hidden: true, work: "mine", region: 110, scarcity: 0.35, weight: (s) => (hills(s) ? 1.6 : peaks(s) ? 1.4 : 0) },
  { id: "tin", name: "Tin and lead", group: "materials", price: 2, hidden: true, work: "mine", region: 140, scarcity: 0.55, weight: (s) => (peaks(s) || hills(s) ? 0.9 : 0) },
  { id: "hemp", name: "Hemp and flax", group: "materials", price: 2, hidden: false, work: "farm", region: 130, scarcity: 0.35, weight: (s) => (open(s) && (temperate(s.biome) || s.biome === WETLAND) ? (s.river ? 1.5 : 0.5) : 0) },
  { id: "pitch", name: "Pitch and resin", group: "materials", price: 2, hidden: false, work: "cut", region: 130, scarcity: 0.35, weight: (s) => (is(s.biome, TAIGA, TEMP_RAIN) ? 1.4 : 0) },
  // ---- Coin metals (minted into gold) ----
  { id: "copper", name: "Copper", group: "coin", price: 3, hidden: true, work: "mine", region: 140, scarcity: 0.5, weight: (s) => (hills(s) ? 1.1 : peaks(s) ? 0.6 : 0) },
  { id: "silver", name: "Silver", group: "coin", price: 6, hidden: true, work: "mine", region: 180, scarcity: 0.65, weight: (s) => (peaks(s) ? 0.7 : hills(s) ? 0.3 : 0) },
  { id: "gold", name: "Gold", group: "coin", price: 8, hidden: true, work: "mine", region: 200, scarcity: 0.75, weight: (s) => (peaks(s) ? 0.5 : hills(s) && s.river ? 0.5 : 0) },
  // ---- Valuables (economy only) ----
  { id: "salt", name: "Salt", group: "valuables", price: 4, hidden: false, work: "gather", region: 160, scarcity: 0.4, weight: (s) => (s.coast && (s.biome === HOT_DESERT || s.biome === COLD_DESERT || s.biome === SAVANNA) ? 2 : peaks(s) ? 0.3 : 0) },
  { id: "furs", name: "Furs", group: "valuables", price: 2, hidden: false, work: "hunt", region: 0, scarcity: 0, weight: (s) => (cold(s.biome) ? 2.5 : 0) },
  { id: "dyes", name: "Dyes", group: "valuables", price: 4, hidden: false, work: "farm", region: 170, scarcity: 0.5, weight: (s) => (warm(s.biome) && s.biome !== HOT_DESERT ? 1 : 0) },
  { id: "spices", name: "Spices", group: "valuables", price: 5, hidden: true, work: "farm", region: 220, scarcity: 0.7, weight: (s) => (is(s.biome, TROP_SEASONAL, TROP_RAIN) ? 1.2 : 0) },
  { id: "incense", name: "Incense", group: "valuables", price: 2.5, hidden: true, work: "gather", region: 200, scarcity: 0.6, weight: (s) => (is(s.biome, HOT_DESERT, SAVANNA) ? 0.9 : 0) },
  { id: "silk", name: "Silk", group: "valuables", price: 4, hidden: true, work: "farm", region: 220, scarcity: 0.75, weight: (s) => (s.biome === TROP_SEASONAL || (warm(s.biome) && s.river) ? 0.8 : 0) },
  { id: "amber", name: "Amber", group: "valuables", price: 4, hidden: true, work: "gather", region: 180, scarcity: 0.65, weight: (s) => (s.coast && (cold(s.biome) || s.biome === TEMP_RAIN) ? 1 : 0) },
  { id: "pearls", name: "Pearls", group: "valuables", price: 4, hidden: true, work: "fish", region: 200, scarcity: 0.65, weight: (s) => (s.coast && warm(s.biome) ? 0.8 : 0) },
  { id: "gems", name: "Gems", group: "valuables", price: 4, hidden: true, work: "mine", region: 200, scarcity: 0.7, weight: (s) => (peaks(s) ? 0.5 : 0) },
  { id: "marble", name: "Marble", group: "valuables", price: 5, hidden: true, work: "quarry", region: 180, scarcity: 0.65, weight: (s) => (hills(s) && (temperate(s.biome) || warm(s.biome)) ? 0.6 : 0) },
  { id: "ivory", name: "Ivory", group: "valuables", price: 4, hidden: false, work: "hunt", region: 200, scarcity: 0.55, weight: (s) => (s.biome === SAVANNA || s.biome === TROP_RAIN ? 0.9 : 0) },
  { id: "horses", name: "Horses", group: "valuables", price: 3, hidden: false, work: "herd", region: 160, scarcity: 0.4, weight: (s) => (open(s) && (s.biome === GRASSLAND || s.biome === COLD_DESERT || s.biome === SAVANNA) ? 1.6 : 0) },
  // ---- Fantasy (always hidden, rare) ----
  { id: "mithril", name: "Mithril", group: "fantasy", price: 60, hidden: true, work: "mine", region: 260, scarcity: 0.7, weight: (s) => (peaks(s) && s.h >= 75 ? 0.35 : 0) },
  { id: "star_iron", name: "Star iron", group: "fantasy", price: 45, hidden: true, work: "mine", region: 300, scarcity: 0.9, weight: (s) => (s.terrain !== Terrain.Mountains ? 0.08 : 0) },
  { id: "mana_crystals", name: "Mana crystals", group: "fantasy", price: 30, hidden: true, work: "mine", region: 240, scarcity: 0.85, weight: () => 0.12 },
  { id: "elderwood", name: "Elderwood", group: "fantasy", price: 15, hidden: true, work: "cut", region: 220, scarcity: 0.8, weight: (s) => (is(s.biome, TEMP_DECIDUOUS, TEMP_RAIN, TROP_RAIN) ? 0.4 : 0) },
  { id: "moonsilver", name: "Moonsilver", group: "fantasy", price: 25, hidden: true, work: "gather", region: 260, scarcity: 0.85, weight: (s) => (s.river ? 0.25 : 0) },
  { id: "runestone", name: "Runestone", group: "fantasy", price: 15, hidden: true, work: "quarry", region: 240, scarcity: 0.7, weight: (s) => (peaks(s) ? 0.3 : 0) },
  { id: "spirit_herbs", name: "Spirit herbs", group: "fantasy", price: 6, hidden: true, work: "gather", region: 220, scarcity: 0.8, weight: (s) => (s.biome === WETLAND || forest(s.biome) ? 0.3 : 0) },
  { id: "obsidian", name: "Obsidian and deepglass", group: "fantasy", price: 5, hidden: true, work: "quarry", region: 240, scarcity: 0.85, weight: (s) => (peaks(s) && s.h >= 70 ? 0.4 : 0) },
];

/** Derived goods (from another resource, not found on their own): leather, wool, wax, beast remains. */
export const DERIVED: Record<string, { name: string; group: ResourceGroup; from: string; share: number; price: number }> = {
  leather: { name: "Leather", group: "materials", from: "livestock", share: 0.3, price: 2 },
  wool: { name: "Wool", group: "valuables", from: "sheep", share: 0.5, price: 2.5 },
  wax: { name: "Wax", group: "valuables", from: "honey", share: 0.4, price: 2.5 },
};

export const GROUP_NAMES: Record<ResourceGroup, string> = { food: "Food", materials: "Materials", coin: "Coin metals", valuables: "Valuables", fantasy: "Arcane" };
export const GROUP_COLORS: Record<ResourceGroup, [number, number, number]> = {
  food: [196, 200, 80],
  materials: [150, 110, 70],
  coin: [230, 180, 60],
  valuables: [170, 90, 190],
  fantasy: [80, 200, 220],
};

/**
 * Tuning (measured on the Avantrere map, 33k casillas): multipliers that bring each resource to a target
 * count — staples in the thousands, metals in the hundreds, precious and arcane goods in the dozens.
 */
const BOOST: Record<string, number> = {
  sheep: 0.4, // user 2026-12-02: far too many goats in the hills
  vines: 6, mushrooms: 4, hemp: 5, pitch: 2, iron: 3, tin: 4, copper: 6, silver: 10, gold: 5,
  salt: 6, silk: 5, spices: 2, incense: 2, amber: 5, pearls: 5, gems: 14, marble: 16, ivory: 2,
  // v0.6 (user): the arcane goods of the lore are a handful of famous deposits, worth a war.
  mithril: 10, star_iron: 0.55, mana_crystals: 1.2, elderwood: 2, moonsilver: 8, runestone: 2.3, obsidian: 3.7, spirit_herbs: 0.7,
};
/** Regions are softened: value noise rarely reaches its extremes, so the scarcity cut is eased by this much. */
const SCARCITY_EASE = 0.22;

/** A casilla with no resource at all: weight of "nothing" against the rest. v0.6 (user): about half the land is plain. */
const EMPTY_FACTOR = 7;
const NOTHING = (s: Spot) => EMPTY_FACTOR * (s.terrain === Terrain.Mountains ? 3 : s.biome === HOT_DESERT || s.biome === 11 ? 4 : 1.2);

/** Resource index + 1 per casilla (0 = none). */
export function generateResources(state: GameState): Uint8Array {
  const { world, geo } = state;
  const out = new Uint8Array(geo.count);
  // Deterministic per match: a hash of the seed shifts every noise field.
  const sx = ((state.seed * 7919) % 10007) * 3.1;
  const sy = ((state.seed * 104729) % 10009) * 2.7;
  for (const g of geo.counties) {
    const c = g.seat;
    const spot: Spot = { biome: world.biome[c]!, terrain: world.terrain[c]!, h: world.h[c]!, coast: g.coastal, river: !!world.river[c], fert: g.fertility };
    const weights = RESOURCES.map((r, k) => {
      let w = r.weight(spot);
      if (w <= 0) return 0;
      if (r.region > 0) {
        // Broad regions rich in it, others with none: (noise − scarcity), stretched back to 0..1.
        const cut = Math.max(0, r.scarcity - SCARCITY_EASE);
        const n = valueNoise((g.x + sx + k * 977) / r.region, (g.y + sy + k * 613) / r.region);
        w *= Math.max(0, (n - cut) / (1 - cut));
      }
      return w * (BOOST[r.id] ?? 1);
    });
    const none = NOTHING(spot);
    const total = weights.reduce((a, b) => a + b, 0) + none;
    // A per-casilla roll from a hash (stable whatever else the RNG does).
    let roll = (((Math.imul(g.id + 1, 2654435761) ^ Math.imul(state.seed + 7, 40503)) >>> 0) / 4294967296) * total;
    let pick = 0;
    for (let k = 0; k < weights.length; k++) {
      roll -= weights[k]!;
      if (roll < 0) {
        pick = k + 1;
        break;
      }
    }
    out[g.id] = pick;
  }
  return out;
}

/** v0.5 prospecting: the odds of each mined resource in a casilla's rock (index + 1, weight), by geology and region. */
export function mineOdds(state: GameState, casilla: number): { id: number; w: number }[] {
  const g = state.geo.counties[casilla]!;
  const { world } = state;
  const c = g.seat;
  const spot: Spot = { biome: world.biome[c]!, terrain: world.terrain[c]!, h: world.h[c]!, coast: g.coastal, river: !!world.river[c], fert: g.fertility };
  const sx = ((state.seed * 7919) % 10007) * 3.1;
  const sy = ((state.seed * 104729) % 10009) * 2.7;
  const out: { id: number; w: number }[] = [];
  RESOURCES.forEach((r, k) => {
    if (r.work !== "mine") return;
    let w = r.weight(spot);
    if (w <= 0) return;
    if (r.region > 0) {
      const cut = Math.max(0, r.scarcity - SCARCITY_EASE);
      const n = valueNoise((g.x + sx + k * 977) / r.region, (g.y + sy + k * 613) / r.region);
      w *= Math.max(0.15, (n - cut) / (1 - cut)); // prospectors find a little even outside the rich regions
    }
    out.push({ id: k + 1, w: w * (BOOST[r.id] ?? 1) });
  });
  return out;
}

export const resourceOf = (state: GameState, casilla: number): ResourceDef | undefined => {
  const k = state.resources?.[casilla] ?? 0;
  return k ? RESOURCES[k - 1] : undefined;
};

// ---------- production (v0.5 first step: before markets, goods are sold at a share of their base price) ----------

/** Monthly units a worked casilla (fields, mine, camp) or a settlement yields: 1, more with development, less after war. */
export function casillaOutput(state: GameState, casilla: number): number {
  const c = state.counties[casilla]!;
  if (!state.countyOwner[casilla] || c.occupier) return 0;
  const worked = c.worked || c.holdings.some((h) => h.daysLeft <= 0);
  if (!worked || !resourceOf(state, casilla)) return 0;
  return (1 + c.development / 100) * (1 - (c.devastation ?? 0) * 0.8) * outputBoost(state, casilla); // v0.5.0: improvements
}

/** v0.5.0: everything a worked cell yields — its own resource and an improvement's second output. */
export function cellOutputs(state: GameState, casilla: number): { r: ResourceDef; units: number }[] {
  const out: { r: ResourceDef; units: number }[] = [];
  const own = casillaOutput(state, casilla);
  if (own) out.push({ r: resourceOf(state, casilla)!, units: own });
  const second = secondOutput(state, casilla);
  if (second) {
    const c = state.counties[casilla]!;
    if (state.countyOwner[casilla] && !c.occupier && (c.worked || c.holdings.some((h) => h.daysLeft <= 0))) {
      out.push({ r: second, units: SECOND_OUTPUT * (1 + c.development / 100) * (1 - (c.devastation ?? 0) * 0.8) });
    }
  }
  return out;
}

/** Until markets exist, traders buy goods at this share of the base price. */
export const SALE_SHARE = 0.6;
/** A food resource on worked land feeds this much more than plain fields. */
export const FOOD_RESOURCE_BONUS = 1.3;

export const isFoodResource = (state: GameState, casilla: number) => resourceOf(state, casilla)?.group === "food";

/** Gold/month a realm makes selling its goods (food stays home to feed its towns), by group. */
export function goodsIncome(state: GameState, realmCasillas: readonly number[]): { total: number; parts: { label: string; value: number }[] } {
  const byName = new Map<string, number>();
  for (const c of realmCasillas) {
    for (const { r, units } of cellOutputs(state, c)) {
      const mul = priceAt(state, c, r.id); // v0.5: the market's price for it
      // v0.5: coin metals become bullion (mines.ts), not sales.
      if (r.group !== "food" && r.group !== "coin") byName.set(r.name, (byName.get(r.name) ?? 0) + units * r.price * mul * SALE_SHARE);
      for (const d of Object.values(DERIVED)) if (d.from === r.id) byName.set(d.name, (byName.get(d.name) ?? 0) + units * d.share * d.price * mul * SALE_SHARE);
    }
  }
  const parts = [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  return { total: parts.reduce((s, p) => s + p.value, 0), parts };
}

/** Hidden resources are known once someone has settled the casilla (exploration and prospecting come later). */
export const resourceKnown = (state: GameState, casilla: number): boolean => {
  const r = resourceOf(state, casilla);
  return !!r && (!r.hidden || state.countyOwner[casilla] !== 0);
};
