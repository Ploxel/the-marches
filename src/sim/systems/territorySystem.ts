// GRID-02's ownership-as-computed-field sweep (01-RESEARCH.md Pattern 5).
//
// INVARIANT: recomputeOwnership() is the ONLY function in the entire
// codebase permitted to assign `tile.owner`. combatSystem (01-06) and every
// other system only ever add/remove InfluenceSource entries; this is the
// single sweep that turns that source set into the cached `tile.owner`
// value. Adding a new InfluenceSource type (e.g. a Phase 2 castle, or an
// army in the field) changes ownership results with zero edits to this
// file - that is the literal GRID-02 requirement. Enforced via:
//   grep -rn "\.owner\s*=" src/sim/ | grep -v '^\s*//'
// which must return hits ONLY in this file.

import type { EntityId } from "../state/EntityId";
import type { GameState } from "../state/GameState";
import { chebyshevDistance } from "../../grid/squareGrid";

// Tie-break order: (a) current owner stays owner if tied for the max
// (stability - prevents flicker on exact ties), then (b) realmCreationOrder
// index (deterministic, no Math.random()).
function argmaxWithStableTiebreak(
  totals: Map<EntityId, number>,
  currentOwner: EntityId | undefined,
  realmCreationOrder: EntityId[],
): EntityId | undefined {
  if (totals.size === 0) return undefined;

  let maxValue = -Infinity;
  for (const value of totals.values()) {
    if (value > maxValue) maxValue = value;
  }

  const tied = [...totals.keys()].filter((id) => totals.get(id) === maxValue);
  if (tied.length === 1) return tied[0];

  if (currentOwner !== undefined && tied.includes(currentOwner)) {
    return currentOwner;
  }

  for (const id of realmCreationOrder) {
    if (tied.includes(id)) return id;
  }

  // Fallback - only reached if a tied realm is missing from
  // realmCreationOrder, which should never happen in practice.
  return tied[0];
}

export function recomputeOwnership(state: GameState): void {
  for (const tile of state.tiles) {
    const totals = new Map<EntityId, number>();
    for (const source of state.influenceSources) {
      const distance = chebyshevDistance(source.tile, tile.coord);
      if (distance <= source.radius) {
        totals.set(source.realmId, (totals.get(source.realmId) ?? 0) + source.strength);
      }
    }
    tile.owner = argmaxWithStableTiebreak(totals, tile.owner, state.realmCreationOrder);
  }
}
