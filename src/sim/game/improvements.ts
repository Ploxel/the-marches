// Improvements on the land (v0.5.0; .planning/ECONOMY-RACES-PLAN.md "what you build adds production"):
// an orchard, vineyard, fishery, pasture, lumber camp, quarry, mine, apiary or hunting lodge on a worked
// cell of yours. Built on its own resource it works it harder (×1.6, and a mine digs its vein faster);
// built where the land suits it but the resource is something else (or nothing), it adds a second
// output of its own kind — so a cell can end up with two. Food improvements also feed the town more.
// Each is limited by terrain, biome, coast and rivers; each costs gold and time, and upkeep after.
import { Terrain } from "../world/terrain";
import { Climate, climateOf } from "../world/weather";
import { RESOURCES, resourceOf, type ResourceDef } from "./resources";
import { countyName } from "./counties";
import type { GameState, Realm } from "./types";

export type ImprovementId = "orchard" | "vineyard" | "fishery" | "pasture" | "lumber_camp" | "quarry" | "mine" | "apiary" | "hunting_lodge";

export interface ImprovementDef {
  id: ImprovementId;
  label: string;
  /** Resources it works harder when built on them. */
  works: string[];
  /** What it adds where the cell's own resource is something else (none: it needs its resource). */
  adds: string | null;
  cost: number;
  days: number;
  /** Where it can stand at all. */
  fits: (s: Spot) => boolean;
  blurb: string;
}

interface Spot { terrain: number; climate: Climate; forest: boolean; coast: boolean; river: boolean; biome: number }

const open = (s: Spot) => s.terrain !== Terrain.Mountains && !s.forest;
const mild = (s: Spot) => s.climate === Climate.Temperate || s.climate === Climate.Tropical || s.climate === Climate.Wetland;

export const IMPROVEMENTS: Record<ImprovementId, ImprovementDef> = {
  orchard: { id: "orchard", label: "Orchard", works: ["fruit", "spices", "dyes", "silk"], adds: "fruit", cost: 90, days: 90, fits: (s) => open(s) && mild(s) && s.terrain !== Terrain.Sand, blurb: "Fruit trees and olive groves." },
  vineyard: { id: "vineyard", label: "Vineyard", works: ["vines"], adds: "vines", cost: 110, days: 120, fits: (s) => (s.terrain === Terrain.Hills || open(s)) && (s.climate === Climate.Temperate || s.climate === Climate.Arid), blurb: "Vines on sunny slopes; wine sells dear." },
  fishery: { id: "fishery", label: "Fishery", works: ["fish", "pearls", "amber"], adds: "fish", cost: 70, days: 60, fits: (s) => s.coast || s.river, blurb: "Boats, weirs and drying racks." },
  pasture: { id: "pasture", label: "Pasture", works: ["livestock", "sheep", "horses"], adds: "livestock", cost: 70, days: 60, fits: (s) => s.terrain !== Terrain.Mountains && !s.forest && s.terrain !== Terrain.Sand, blurb: "Herds on common grazing." },
  lumber_camp: { id: "lumber_camp", label: "Lumber camp", works: ["timber", "pitch", "elderwood"], adds: "timber", cost: 60, days: 45, fits: (s) => s.forest, blurb: "Woodcutters and a sawpit." },
  quarry: { id: "quarry", label: "Quarry", works: ["stone", "clay", "marble", "runestone", "obsidian"], adds: "stone", cost: 80, days: 75, fits: (s) => s.terrain === Terrain.Hills || s.terrain === Terrain.Mountains, blurb: "Cut stone for walls and roads." },
  mine: { id: "mine", label: "Mine", works: ["iron", "tin", "copper", "silver", "gold", "gems", "mithril", "star_iron", "mana_crystals"], adds: null, cost: 140, days: 120, fits: () => true, blurb: "Shafts and adits: digs the vein harder — and empties it sooner." },
  apiary: { id: "apiary", label: "Apiary", works: ["honey"], adds: "honey", cost: 50, days: 45, fits: (s) => open(s) && s.climate === Climate.Temperate, blurb: "Hives in the meadows: honey and wax." },
  hunting_lodge: { id: "hunting_lodge", label: "Hunting lodge", works: ["game", "furs", "ivory"], adds: "game", cost: 60, days: 45, fits: (s) => s.forest || s.climate === Climate.Cold, blurb: "Huntsmen, trappers and a smokehouse." },
};
export const IMPROVEMENT_IDS = Object.keys(IMPROVEMENTS) as ImprovementId[];

/** Output on its own resource, and the second output where it adds one. */
export const WORK_BOOST = 1.6;
export const SECOND_OUTPUT = 0.6;
/** Food improvements feed the cell's town this much more. */
export const FOOD_IMPROVEMENT = 1.15;
/** Upkeep (gold/month) of a standing improvement. */
export const IMPROVEMENT_UPKEEP = 0.4;

function spotOf(state: GameState, cell: number): Spot {
  const g = state.geo.counties[cell]!;
  const seat = g.seat;
  const biome = state.world.biome[seat]!;
  // Azgaar biomes 5–9: tropical seasonal forest, temperate deciduous, tropical and temperate rainforest, taiga.
  return { terrain: state.world.terrain[seat]!, climate: climateOf(biome), forest: biome >= 5 && biome <= 9, coast: g.coastal, river: !!state.world.river[seat], biome };
}

export const improvementOf = (state: GameState, cell: number) => state.counties[cell]!.improvement;
export const standingImprovement = (state: GameState, cell: number): ImprovementDef | undefined => {
  const im = state.counties[cell]!.improvement;
  return im && im.daysLeft <= 0 ? IMPROVEMENTS[im.id] : undefined;
};

/** Does it work the cell's own resource (×1.6), add a second output, or neither? */
export function improvementEffect(state: GameState, cell: number, id: ImprovementId): "boost" | "adds" | null {
  const def = IMPROVEMENTS[id];
  const r = resourceOf(state, cell);
  if (r && def.works.includes(r.id)) return "boost";
  return def.adds && def.adds !== r?.id ? "adds" : null;
}

/** The second output's resource, where the improvement adds one. */
export function secondOutput(state: GameState, cell: number): ResourceDef | undefined {
  const def = standingImprovement(state, cell);
  if (!def || improvementEffect(state, cell, def.id) !== "adds") return undefined;
  return RESOURCES.find((x) => x.id === def.adds);
}

/** Multiplier on the cell's own resource output. */
export const outputBoost = (state: GameState, cell: number) => {
  const def = standingImprovement(state, cell);
  return def && improvementEffect(state, cell, def.id) === "boost" ? WORK_BOOST : 1;
};

/** Multiplier on the food the cell grows. */
export function foodBoost(state: GameState, cell: number): number {
  const def = standingImprovement(state, cell);
  if (!def) return 1;
  const own = resourceOf(state, cell);
  const adds = def.adds ? RESOURCES.find((x) => x.id === def.adds) : undefined;
  const effect = improvementEffect(state, cell, def.id);
  return (effect === "boost" && own?.group === "food") || (effect === "adds" && adds?.group === "food") ? FOOD_IMPROVEMENT : 1;
}

export function improveBlocker(state: GameState, realm: Realm, cell: number, id: ImprovementId): string | null {
  const def = IMPROVEMENTS[id];
  const c = state.counties[cell]!;
  if (state.countyOwner[cell] !== realm.id) return "Only on your own land.";
  if (c.occupier) return "The cell is occupied.";
  if (c.improvement) return c.improvement.daysLeft > 0 ? "Something is already being built here." : `A ${IMPROVEMENTS[c.improvement.id].label.toLowerCase()} already stands here.`;
  if (!c.worked && !c.holdings.some((h) => h.daysLeft <= 0)) return "Work the land first (fields of a nearby town) or found a town here.";
  if (!def.fits(spotOf(state, cell))) return `This land can't take a ${def.label.toLowerCase()}.`;
  if (!improvementEffect(state, cell, id)) return def.adds ? `It would add nothing here.` : `A ${def.label.toLowerCase()} needs its ore in the ground: prospect first.`;
  if (realm.gold < def.cost) return `Needs ${def.cost} gold.`;
  return null;
}

export function buildImprovement(state: GameState, realm: Realm, cell: number, id: ImprovementId): boolean {
  if (improveBlocker(state, realm, cell, id)) return false;
  const def = IMPROVEMENTS[id];
  realm.gold -= def.cost;
  state.counties[cell]!.improvement = { id, daysLeft: def.days };
  return true;
}

/** Daily: works under way advance; burned land loses its improvement. */
export function improvementsTick(state: GameState): void {
  for (let c = 0; c < state.geo.count; c++) {
    const k = state.counties[c]!;
    const im = k.improvement;
    if (!im) continue;
    if (!state.countyOwner[c]) {
      k.improvement = null;
      continue;
    }
    if (im.daysLeft > 0) {
      if (k.occupier) continue; // work stops under occupation
      im.daysLeft--;
      if (im.daysLeft === 0 && state.countyOwner[c] === state.playerId) {
        state.events.push({ tick: state.tick, kind: "settled", text: `The ${IMPROVEMENTS[im.id].label.toLowerCase()} at ${countyName(state, c)} is finished.`, realm: state.playerId });
      }
    } else if ((k.devastation ?? 0) > 0.6 && state.rng() < 0.02) {
      // War burned it down.
      if (state.countyOwner[c] === state.playerId) state.events.push({ tick: state.tick, kind: "attacked", text: `The ${IMPROVEMENTS[im.id].label.toLowerCase()} at ${countyName(state, c)} was burned in the war.`, realm: state.playerId });
      k.improvement = null;
    }
  }
}

/** Which improvements a cell could take (for the window and the AI), best first. */
export function improvementOptions(state: GameState, cell: number): ImprovementId[] {
  const spot = spotOf(state, cell);
  return IMPROVEMENT_IDS.filter((id) => IMPROVEMENTS[id].fits(spot) && improvementEffect(state, cell, id)).sort((a, b) => (improvementEffect(state, cell, a) === "boost" ? 0 : 1) - (improvementEffect(state, cell, b) === "boost" ? 0 : 1));
}
