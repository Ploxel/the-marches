/**
 * Mutating wrapper around the pure resolveCombat() module (01-03) and the
 * ResolveAttitudeContact Execution from CommandProcessor (01-04).
 *
 * INVARIANT (Pitfall 2 / threat T-01-09): this file never assigns
 * `tile.owner` — that single-writer field belongs exclusively to
 * territorySystem.recomputeOwnership(). Capture is expressed purely as
 * InfluenceSource add/remove; the next tick's territorySystem sweep is what
 * actually turns that into a tile.owner change. Enforced via:
 *   grep -c "\.owner\s*=" src/sim/systems/combatSystem.ts
 * which must return 0 — note every ownership comparison below destructures
 * the owner field into a local first (never a direct triple-equals
 * comparison written inline), since that literal substring would itself
 * trip the same grep (its regex can't distinguish "===" from "=").
 */
import type { EntityId } from "../state/EntityId";
import type { GameState, Tile } from "../state/GameState";
import type { TileCoord } from "../state/components/InfluenceSource";
import type { Intent } from "../intents/Intent";
import type { Execution } from "../commands/CommandProcessor";
import { resolveCombat } from "../combat/resolveCombat";
import { updateAttitude } from "../ai/realmDriver";

// A captured tile gets its own source that outweighs the ambient radius-1
// influence of a realm's capital (strength 1), and covers only itself
// (radius 0). Without this, capturing a tile next to an enemy capital ties
// 1-vs-1 and the stability tie-break hands it straight back to the defender,
// and every capture would grab a whole 3x3 block instead of a single tile.
export const CAPTURE_SOURCE_STRENGTH = 2;
export const CAPTURE_SOURCE_RADIUS = 0;

// Unclaimed land isn't free: settling it costs troops, more for rough terrain.
// The attacker must commit more than this to take the tile, and loses this
// many troops when it does (they stay behind to hold it).
export const NEUTRAL_GARRISON: Record<Tile["terrain"], number> = {
  plains: 2,
  forest: 3,
  hills: 4,
};

function findTile(tiles: Tile[], coord: TileCoord): Tile | undefined {
  return tiles.find((tile) => tile.coord.x === coord.x && tile.coord.y === coord.y);
}

// Whenever the attacker or defender side of an attack is an AI realm (one
// registered in state.attitudes) and the OTHER side is the player's realm
// (not itself in state.attitudes), the AI side's attitude needs a
// SetAttitudeContact{event:"attacked"} follow-up Intent. Fed back into the
// same tick's IntentQueue processing by tick.ts (01-06's documented choice
// — not deferred to next tick, so a single-tick attack is fully reflected
// in attitude before that tick's AI decisions next time around).
function aiContactIntent(
  state: GameState,
  attackerRealmId: EntityId,
  defenderRealmId: EntityId | undefined,
): Intent[] {
  const attackerIsAi = state.attitudes.has(attackerRealmId);
  const defenderIsAi = defenderRealmId !== undefined && state.attitudes.has(defenderRealmId);

  if (attackerIsAi && !defenderIsAi && defenderRealmId !== undefined) {
    return [{ kind: "SetAttitudeContact", realmId: attackerRealmId, event: "attacked" }];
  }
  if (defenderIsAi && !attackerIsAi && defenderRealmId !== undefined) {
    return [{ kind: "SetAttitudeContact", realmId: defenderRealmId, event: "attacked" }];
  }
  return [];
}

function applyCombatExecution(
  state: GameState,
  attackerRealmId: EntityId,
  targetTileCoord: TileCoord,
  commitPct: number,
  sharedBorderLength: number,
): Intent[] {
  const attackingRealm = state.realms.get(attackerRealmId);
  const targetTile = findTile(state.tiles, targetTileCoord);
  if (!attackingRealm || !targetTile) return [];

  const { owner: defendingRealmId } = targetTile;
  const defendingRealm = defendingRealmId !== undefined ? state.realms.get(defendingRealmId) : undefined;

  const attackerTroops = Math.round(attackingRealm.army * (commitPct / 100));
  const neutralGarrison = defendingRealm ? 0 : NEUTRAL_GARRISON[targetTile.terrain];
  const defenderTroops = defendingRealm ? defendingRealm.army : neutralGarrison;

  const outcome = resolveCombat({
    attackerTroops,
    defenderTroops,
    sharedBorderLength,
    terrain: targetTile.terrain,
  });

  // Settling unclaimed land always costs the full garrison on success.
  const attackerLosses =
    !defendingRealm && outcome.attackerWins
      ? Math.min(attackerTroops, neutralGarrison)
      : outcome.attackerLosses;

  attackingRealm.army = Math.max(0, attackingRealm.army - attackerLosses);
  if (defendingRealm) {
    defendingRealm.army = Math.max(0, defendingRealm.army - outcome.defenderLosses);
  }

  if (outcome.attackerWins) {
    state.influenceSources = state.influenceSources.filter((source) => {
      const sameTile = source.tile.x === targetTileCoord.x && source.tile.y === targetTileCoord.y;
      return !(sameTile && source.realmId === defendingRealmId);
    });
    state.influenceSources.push({
      realmId: attackerRealmId,
      tile: targetTileCoord,
      strength: CAPTURE_SOURCE_STRENGTH,
      radius: CAPTURE_SOURCE_RADIUS,
    });
  }

  return aiContactIntent(state, attackerRealmId, defendingRealmId);
}

export function applyExecution(state: GameState, execution: Execution): Intent[] {
  switch (execution.kind) {
    case "ResolveBroadAttack":
      return applyCombatExecution(
        state,
        execution.realmId,
        execution.targetTile,
        execution.commitPct,
        execution.border.length,
      );

    case "ResolveDirectedOffensive":
      // Identical to BroadAttack, but sharedBorderLength is fixed at 1 — a
      // single directed thrust, not a front-wide assault (D-03).
      return applyCombatExecution(
        state,
        execution.realmId,
        execution.targetTile,
        execution.commitPct,
        1,
      );

    case "ResolveAttitudeContact": {
      const current = state.attitudes.get(execution.realmId) ?? 0;
      state.attitudes.set(execution.realmId, updateAttitude(current, execution.event));
      return [];
    }

    default:
      return [];
  }
}
