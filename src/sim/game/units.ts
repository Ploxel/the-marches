// Static tables for units, holdings and buildings (D-38, D-39, D-43).
// CK3-inspired shape, our own numbers.
import type { BuildingId, HoldingKind, RegimentType, Trait } from "./types";

export interface UnitStats {
  label: string;
  damage: number; // per man
  toughness: number; // per man
  pursuit: number;
  cost: number; // gold per regiment
  upkeep: number; // gold per month per regiment, raised
  counters: RegimentType[];
  cavalry: boolean;
}

export const REGIMENT_SIZE = 100;
export const LEVY: UnitStats = { label: "Levies", damage: 10, toughness: 10, pursuit: 0, cost: 0, upkeep: 0, counters: [], cavalry: false };

export const UNITS: Record<RegimentType, UnitStats> = {
  spearmen: { label: "Spearmen", damage: 22, toughness: 24, pursuit: 0, cost: 120, upkeep: 2.2, counters: ["lightCavalry", "heavyCavalry"], cavalry: false },
  heavyInfantry: { label: "Heavy Infantry", damage: 34, toughness: 26, pursuit: 0, cost: 170, upkeep: 3, counters: ["spearmen"], cavalry: false },
  archers: { label: "Archers", damage: 38, toughness: 9, pursuit: 0, cost: 110, upkeep: 2, counters: ["heavyInfantry"], cavalry: false },
  lightCavalry: { label: "Light Cavalry", damage: 22, toughness: 14, pursuit: 30, cost: 140, upkeep: 2.6, counters: ["archers"], cavalry: true },
  heavyCavalry: { label: "Heavy Cavalry", damage: 80, toughness: 26, pursuit: 15, cost: 300, upkeep: 5.5, counters: [], cavalry: true },
};
export const REGIMENT_TYPES = Object.keys(UNITS) as RegimentType[];

export interface HoldingStats {
  label: string;
  tax: number;
  levy: number;
  development: number; // growth multiplier
  control: number; // recovery multiplier
  defence: number; // siege time multiplier
}

export const HOLDINGS: Record<HoldingKind, HoldingStats> = {
  castle: { label: "Castle", tax: 0.85, levy: 1.4, development: 1, control: 1, defence: 1.4 },
  city: { label: "City", tax: 1.5, levy: 0.7, development: 1.2, control: 1, defence: 1 },
  temple: { label: "Temple", tax: 1, levy: 0.8, development: 1.5, control: 1.8, defence: 1.1 },
};
export const CONVERT_COST = 300;

export interface BuildingStats {
  label: string;
  cost: number;
  days: number;
  effect: string;
}

export const BUILDINGS: Record<BuildingId, BuildingStats> = {
  farms: { label: "Farms", cost: 200, days: 180, effect: "+1500 population cap, +development" },
  barracks: { label: "Barracks", cost: 250, days: 180, effect: "+50 % levies" },
  walls: { label: "Walls", cost: 300, days: 240, effect: "+60 % siege time" },
  market: { label: "Market", cost: 250, days: 180, effect: "+35 % tax" },
  stables: { label: "Stables", cost: 220, days: 150, effect: "−30 % cavalry upkeep" },
};
export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];
export const BUILDING_SLOTS = 3;

export const TRAITS: Record<Trait, string> = {
  Organizer: "Armies march 25 % faster",
  "Hill Fighter": "+6 advantage in hills and mountains",
  "Forest Fighter": "+6 advantage in forests",
  Aggressive: "+15 % damage, +15 % own losses",
  Cautious: "−20 % own losses, −10 % damage",
};
export const TRAIT_LIST = Object.keys(TRAITS) as Trait[];
