// Game state for the Crownage-style sandbox (Phase 1.1). Plain serialisable
// data only — no DOM, no Pixi. Tile ownership lives in one typed array that
// only the conquest code writes (D-14 single writer).
import type { MapData } from "../map/generateMap";

export type RealmKind = "player" | "kingdom" | "minor";

export interface Realm {
  /** 1-based; 0 means "nobody" in the owner array. */
  id: number;
  name: string;
  color: number;
  kind: RealmKind;
  alive: boolean;
  /** Population — also the troop pool attacks draw from (D-17). */
  troops: number;
  gold: number;
  tiles: number;
  /** Sum of owned tiles' fertility (D-31), kept in step by setOwner. */
  fertility: number;
  /** Last tick's gold flows per second, for the HUD and AI (D-32, D-33). */
  income: number;
  upkeep: number;
  /** Tile indices of founded settlements (first one is the capital). */
  settlements: number[];
  /** AI only: attitude toward the player, -100..100 (D-08). */
  attitude: number;
  /** AI only: troops lost to each attacker recently, for counter-attacks. */
  grudges: Record<number, number>;
  nextThinkTick: number;
}

export interface Attack {
  id: number;
  attacker: number;
  /** 0 = open land. */
  target: number;
  troops: number;
  /** Tile the wave is biased toward (directed offensive), or -1. */
  focus: number;
}

export type ArmyState = "gathering" | "idle" | "moving" | "battle" | "siege" | "routed";

export type HoldingKind = "castle" | "city" | "temple";
export type BuildingId = "farms" | "barracks" | "walls" | "market" | "stables";
export type RegimentType = "spearmen" | "heavyInfantry" | "archers" | "lightCavalry" | "heavyCavalry";
export type Trait = "Organizer" | "Hill Fighter" | "Forest Fighter" | "Aggressive" | "Cautious";

/** D-37: one county per settlement, keyed by its settlement tile. */
export interface County {
  tile: number;
  name: string;
  kind: HoldingKind;
  development: number; // 0..100
  control: number; // 0..100
  buildings: BuildingId[];
  construction: { id: BuildingId; daysLeft: number } | null;
  /** Levies available to raise right now (D-42). */
  levies: number;
  /** Derived each county rebuild: land and fertility it holds. */
  tiles: number;
  fertility: number;
}

/** D-43: a men-at-arms regiment. */
export interface Regiment {
  id: number;
  owner: number;
  type: RegimentType;
  size: number;
  /** Army it marches with, 0 when at home. */
  army: number;
}

/** D-44: ruler or knight. */
export interface Character {
  id: number;
  name: string;
  realm: number;
  role: "ruler" | "knight";
  martial: number;
  stewardship: number;
  trait: Trait;
  alive: boolean;
  /** Army commanded, 0 if none. */
  army: number;
}

/** A Paradox-style army stack (D-22, D-42..D-44). */
export interface Army {
  id: number;
  owner: number;
  tile: number;
  /** 0..1 progress toward path[0]. */
  progress: number;
  path: number[];
  /** Total men (levies + regiments), kept in step by recountArmy. */
  size: number;
  levies: number;
  /** County tile → levies drawn from it, so survivors can go home. */
  levyFrom: Record<number, number>;
  regiments: number[];
  commander: number;
  morale: number;
  state: ArmyState;
  /** Tick from which a gathering army may move. */
  readyTick: number;
  /** Ticks spent besieging the settlement it stands on. */
  siege: number;
  /** Enemy army id while in battle. */
  foe: number;
}

export type Command =
  | { kind: "spawn"; tile: number }
  | { kind: "attack"; target: number; tile: number; ratio: number; focus: number }
  | { kind: "settle"; tile: number }
  | { kind: "raise"; tile: number; levyShare: number; regiments: number[]; commander: number }
  | { kind: "move"; army: number; tile: number }
  | { kind: "disband"; army: number }
  | { kind: "buyRegiment"; type: RegimentType }
  | { kind: "build"; county: number; building: BuildingId }
  | { kind: "convert"; county: number; holding: HoldingKind }
  | { kind: "assignCommander"; army: number; character: number };

export type GameEventKind = "conquest" | "attacked" | "eliminated" | "settled" | "info";

export interface GameEvent {
  tick: number;
  kind: GameEventKind;
  text: string;
  /** Realm the event is about, for colouring. */
  realm: number;
}

export interface MatchResult {
  winner: number;
  playerWon: boolean;
  reason: "dominance" | "elimination" | "defeat";
}

export type Phase = "spawn" | "play" | "over";

export interface GameState {
  seed: number;
  tick: number;
  phase: Phase;
  map: MapData;
  owner: Uint16Array;
  realms: Realm[]; // index = id, realms[0] is a placeholder
  playerId: number;
  attacks: Attack[];
  nextAttackId: number;
  armies: Army[];
  nextArmyId: number;
  counties: Record<number, County>;
  /** Tile → county (settlement tile) it belongs to, or -1. Rebuilt by counties.ts. */
  countyOf: Int32Array;
  countySignature: string;
  regiments: Regiment[];
  nextRegimentId: number;
  characters: Character[];
  nextCharacterId: number;
  commands: Command[];
  /** Tiles whose owner changed since the renderer last drained this list. */
  changed: number[];
  events: GameEvent[];
  result: MatchResult | null;
  rng: () => number;
}

export const VICTORY_SHARE = 0.8;
