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
  const defenderTroops = defendingRealm ? defendingRealm.army : 0;

  const outcome = resolveCombat({
    attackerTroops,
    defenderTroops,
    sharedBorderLength,
    terrain: targetTile.terrain,
  });

  attackingRealm.army = Math.max(0, attackingRealm.army - outcome.attackerLosses);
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
      strength: 1.0,
      radius: 1,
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
