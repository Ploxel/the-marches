import type { EntityId } from "./EntityId";
import type { Realm } from "./components/Realm";
import type { Ruler } from "./components/Ruler";
import type { InfluenceSource, TileCoord } from "./components/InfluenceSource";

export type TerrainType = "plains" | "forest" | "hills";

export interface Tile {
  coord: TileCoord;
  owner?: EntityId;
  terrain: TerrainType;
  isCity: boolean;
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
}
