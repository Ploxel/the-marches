// The single Intent-validation gate every human and AI action passes through
// (SIM-02, 01-RESEARCH.md Pattern 1). resolve() never mutates GameState — it
// only reads state.tiles/state.attitudes to decide validity and returns a
// descriptor (Execution | NO_OP) for a later system (01-06) to apply.

import type { EntityId } from "../state/EntityId";
import type { GameState, Tile } from "../state/GameState";
import type { TileCoord } from "../state/components/InfluenceSource";
import type { Intent } from "../intents/Intent";
import { isAdjacent, sharedBorderTiles } from "../../grid/squareGrid";
import {
  isBroadAttack,
  isDirectedOffensive,
  isSetAttitudeContact,
} from "../intents/schemas";

export const NO_OP = { kind: "NoOp" } as const;

export type Execution =
  | typeof NO_OP
  | {
      kind: "ResolveBroadAttack";
      realmId: EntityId;
      targetTile: TileCoord;
      commitPct: number;
      border: Tile[];
    }
  | {
      kind: "ResolveDirectedOffensive";
      realmId: EntityId;
      fromTile: TileCoord;
      targetTile: TileCoord;
      commitPct: number;
    }
  | {
      kind: "ResolveAttitudeContact";
      realmId: EntityId;
      event: "attacked" | "turnPassedPeaceful";
    };

// Defense-in-depth per ASVS V5 — never trust that the UI-side slider already
// clamped commitPct; this seam re-validates regardless of caller.
function isValidCommitPct(commitPct: number): boolean {
  return commitPct >= 0 && commitPct <= 100;
}

function ownsTile(tiles: Tile[], realmId: EntityId, coord: TileCoord): boolean {
  return tiles.some((tile) => {
    const { owner } = tile;
    return owner === realmId && tile.coord.x === coord.x && tile.coord.y === coord.y;
  });
}

export function resolve(state: GameState, intent: Intent): Execution {
  if (isBroadAttack(intent)) {
    if (!isValidCommitPct(intent.commitPct)) return NO_OP;
    if (ownsTile(state.tiles, intent.realmId, intent.targetTile)) return NO_OP;
    const border = sharedBorderTiles(state.tiles, intent.realmId, intent.targetTile);
    if (border.length === 0) return NO_OP;
    return {
      kind: "ResolveBroadAttack",
      realmId: intent.realmId,
      targetTile: intent.targetTile,
      commitPct: intent.commitPct,
      border,
    };
  }

  if (isDirectedOffensive(intent)) {
    if (!isValidCommitPct(intent.commitPct)) return NO_OP;
    if (!isAdjacent(intent.fromTile, intent.targetTile)) return NO_OP;
    if (!ownsTile(state.tiles, intent.realmId, intent.fromTile)) return NO_OP;
    if (ownsTile(state.tiles, intent.realmId, intent.targetTile)) return NO_OP;
    return {
      kind: "ResolveDirectedOffensive",
      realmId: intent.realmId,
      fromTile: intent.fromTile,
      targetTile: intent.targetTile,
      commitPct: intent.commitPct,
    };
  }

  if (isSetAttitudeContact(intent)) {
    if (!state.attitudes.has(intent.realmId)) return NO_OP;
    return {
      kind: "ResolveAttitudeContact",
      realmId: intent.realmId,
      event: intent.event,
    };
  }

  return NO_OP;
}
