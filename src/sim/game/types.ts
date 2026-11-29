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

export type ArmyState = "idle" | "moving" | "battle" | "siege" | "routed";

/** A Paradox-style army stack (D-22). */
export interface Army {
  id: number;
  owner: number;
  tile: number;
  /** 0..1 progress toward path[0]. */
  progress: number;
  path: number[];
  size: number;
  morale: number;
  state: ArmyState;
  /** Ticks spent besieging the settlement it stands on. */
  siege: number;
  /** Enemy army id while in battle. */
  foe: number;
}

export type Command =
  | { kind: "spawn"; tile: number }
  | { kind: "attack"; target: number; tile: number; ratio: number; focus: number }
  | { kind: "settle"; tile: number }
  | { kind: "raise"; tile: number; ratio: number }
  | { kind: "move"; army: number; tile: number }
  | { kind: "disband"; army: number };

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
  commands: Command[];
  /** Tiles whose owner changed since the renderer last drained this list. */
  changed: number[];
  events: GameEvent[];
  result: MatchResult | null;
  rng: () => number;
}

export const VICTORY_SHARE = 0.8;
