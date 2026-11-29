import type { EntityId } from "./EntityId";
import type { Realm } from "./components/Realm";
import type { Ruler } from "./components/Ruler";
import type { InfluenceSource, TileCoord } from "./components/InfluenceSource";

// Kept in sync by hand with the structurally-identical TerrainType redeclared
// in src/sim/combat/resolveCombat.ts (deliberately import-free, see that
// file's header comment) — if you add/remove a terrain variant here, update
// the other declaration too (WR-03, 01-REVIEW.md).
export type TerrainType = "plains" | "forest" | "hills";

export interface Tile {
  coord: TileCoord;
  owner?: EntityId;
  terrain: TerrainType;
  isCity: boolean;
}

// UI-02 / 01-06's endConditionSystem result, cached on GameState for the UI
// layer (01-08) to read without recomputing it.
export interface MatchResult {
  ended: boolean;
  winnerId?: EntityId;
  reason?: "dominance" | "elimination";
}

export interface GameState {
  tick: number;
  tiles: Tile[];
  width: number;
  height: number;
  realms: Map<EntityId, Realm>;
  rulers: Map<EntityId, Ruler>;
  influenceSources: InfluenceSource[];
  // Keyed by AI realm id; value is the signed scalar toward the player
  // (AI-02). Phase 1 only tracks the player-pair subset per CONTEXT.md D-08.
  attitudes: Map<EntityId, number>;
  realmCreationOrder: EntityId[];
  // Added in 01-06 (not anticipated by 01-02): identifies which realm is
  // human-controlled so tick.ts's accumulator knows which realms to run
  // decideAiIntents() for. Optional so every pre-01-06 GameState literal
  // (tests, etc.) stays valid unchanged; tick.ts treats "no realm equals
  // undefined" as "every realm is AI" when unset.
  playerRealmId?: EntityId;
  // Added in 01-06 (not anticipated by 01-02): the latest
  // endConditionSystem.checkEndCondition() result, written once per tick by
  // tick.ts's accumulator for the UI layer (01-08) to read.
  matchResult?: MatchResult;
}
