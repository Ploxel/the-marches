import type { EntityId } from "../EntityId";

// Shared coordinate shape re-used by grid/squareGrid.ts and every tile-aware
// sim/ module — a single flat {x, y} pair, never a packed index, so sim/ and
// render/ can both consume it without re-deriving conversions independently.
export interface TileCoord {
  x: number;
  y: number;
}

// Per-tile influence emitter — the sole input to territorySystem's ownership
// sweep (01-RESEARCH.md Pattern 5). Every realm-owned tile contributes one of
// these; combatSystem only ever adds/removes entries here, never writes
// tile.owner directly.
export interface InfluenceSource {
  realmId: EntityId;
  tile: TileCoord;
  strength: number;
  radius: number;
}
