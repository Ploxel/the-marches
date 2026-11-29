// UI-02 / D-09's end condition check (01-RESEARCH.md §End Condition Check).
// Read-only: tallies state.tiles by owner and compares against the
// dominance threshold and elimination (only-one-realm-alive) conditions.
// Never mutates GameState - tick.ts is responsible for storing the result
// on state.matchResult.

import type { EntityId } from "../state/EntityId";
import type { GameState, MatchResult } from "../state/GameState";

export const DOMINANCE_THRESHOLD_PCT = 70;

export function checkEndCondition(state: GameState): MatchResult {
  const totalTiles = state.tiles.length;
  if (totalTiles === 0) return { ended: false };

  const tileCountByRealm = new Map<EntityId, number>();
  for (const tile of state.tiles) {
    const { owner } = tile;
    if (owner === undefined) continue;
    tileCountByRealm.set(owner, (tileCountByRealm.get(owner) ?? 0) + 1);
  }

  for (const [realmId, count] of tileCountByRealm) {
    if ((count / totalTiles) * 100 >= DOMINANCE_THRESHOLD_PCT) {
      return { ended: true, winnerId: realmId, reason: "dominance" };
    }
  }

  const aliveRealmIds = [...state.realms.keys()].filter(
    (realmId) => (tileCountByRealm.get(realmId) ?? 0) > 0,
  );
  if (aliveRealmIds.length === 1) {
    return { ended: true, winnerId: aliveRealmIds[0], reason: "elimination" };
  }

  return { ended: false };
}
