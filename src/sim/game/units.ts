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
  /** v0.4 army rework (EU5 + CK3): trained men hold together and strike harder. */
  discipline: number;
  /** March speed (km/day); an army moves at its slowest troop. */
  speed: number;
  /** Men per regiment (knights come in lances of 50). */
  size: number;
  /** Morale shock dealt by each man in the first days of a battle (cavalry charge). */
  shock: number;
  /** Ranged troops shoot over the front line: they fight outside the combat width. */
  ranged: boolean;
  /** Siege engines: daily siege progress per crew and the ability to breach walls. */
  siege?: number;
  blurb: string;
}

export const REGIMENT_SIZE = 100;
/**
 * Levies are peasants with whatever they own (EU5: −20 % discipline, 75 % efficiency against trained troops):
 * per man they are the weakest thing on the field, and they lose heart sooner. Their strength is numbers — but
 * only as many men fight at once as the field is wide (battles.ts). Tuned so that professionals are worth their
 * gold without making levies useless: a knight is worth about five or six levies, a spearman two or three.
 */
export const LEVY: UnitStats = { label: "Levies", damage: 8, toughness: 8, pursuit: 0, cost: 0, upkeep: 0, counters: [], cavalry: false, discipline: 0.85, speed: 18, size: 0, shock: 0, ranged: false, blurb: "Peasants called from their fields." };
/** Levies deal this share of their damage (their poor arms and training, EU5's levy combat efficiency). */
export const LEVY_EFFICIENCY = 0.85;

export const UNITS: Record<RegimentType, UnitStats> = {
  spearmen: { label: "Spearmen", damage: 10, toughness: 11, pursuit: 0, cost: 150, upkeep: 2.6, counters: ["lightCavalry", "heavyCavalry", "knights"], cavalry: false, discipline: 1, speed: 20, size: 100, shock: 0, ranged: false, blurb: "Hold the line; the bane of horsemen." },
  heavyInfantry: { label: "Heavy Infantry", damage: 14, toughness: 12, pursuit: 0, cost: 180, upkeep: 3.2, counters: ["spearmen"], cavalry: false, discipline: 1.05, speed: 18, size: 100, shock: 0, ranged: false, blurb: "Armoured foot that breaks spear walls." },
  archers: { label: "Archers", damage: 12, toughness: 5, pursuit: 0, cost: 110, upkeep: 2, counters: ["heavyInfantry"], cavalry: false, discipline: 1, speed: 20, size: 100, shock: 0, ranged: true, blurb: "Shoot over the line; weak if caught." },
  lightCavalry: { label: "Light Cavalry", damage: 12, toughness: 8, pursuit: 30, cost: 140, upkeep: 2.6, counters: ["archers"], cavalry: true, discipline: 1, speed: 34, size: 100, shock: 0.5, ranged: false, blurb: "Fast; rides down archers and fleeing men." },
  heavyCavalry: { label: "Mounted Sergeants", damage: 22, toughness: 11, pursuit: 15, cost: 280, upkeep: 5, counters: [], cavalry: true, discipline: 1.05, speed: 28, size: 100, shock: 1, ranged: false, blurb: "Armoured horsemen of common birth." },
  siegeEngines: { label: "Siege Engines", damage: 2, toughness: 4, pursuit: 0, cost: 220, upkeep: 3, counters: [], cavalry: false, discipline: 0.9, speed: 12, size: 25, shock: 0, ranged: false, siege: 0.4, blurb: "Trebuchets and their crews: breach walls so they can be stormed; slow to march." },
  knights: { label: "Knights", damage: 19, toughness: 10, pursuit: 20, cost: 400, upkeep: 7.5, counters: [], cavalry: true, discipline: 1.15, speed: 26, size: 50, shock: 1.5, ranged: false, blurb: "Noble lances: each knight is worth five or six levies, and costs like it. One lance per castle you hold." },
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
