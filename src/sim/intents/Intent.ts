import type { EntityId } from "../state/EntityId";
import type { TileCoord } from "../state/components/InfluenceSource";

// Discriminated union of every mutation-intent a human (via UI) or an AI
// driver can emit — the single pipeline both share (SIM-02). No direct
// GameState mutation anywhere outside CommandProcessor's resolve() seam.
//
// Phase 1 only tracks attitude toward the player (CONTEXT.md D-08), so
// SetAttitudeContact carries no otherRealmId field — simpler than
// 01-RESEARCH.md's general sketch.
export type Intent =
  | {
      kind: "BroadAttack";
      realmId: EntityId;
      targetTile: TileCoord;
      commitPct: number;
    }
  | {
      kind: "DirectedOffensive";
      realmId: EntityId;
      fromTile: TileCoord;
      targetTile: TileCoord;
      commitPct: number;
    }
  | {
      kind: "SetAttitudeContact";
      realmId: EntityId;
      event: "attacked" | "turnPassedPeaceful";
    };
