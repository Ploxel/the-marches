/**
 * Standalone, stateless combat resolver (EXP-02).
 *
 * Deliberately takes only plain data in and returns only plain data out —
 * zero imports from sim/state, so a future tactical sub-map (Phase 6) can
 * call the same function at finer granularity without pulling in map-wide
 * state. `TerrainType` is redeclared locally (structurally identical to
 * `src/sim/state/GameState.ts`'s own union) rather than imported, since this
 * module's whole point is to stay importable without that dependency.
 */
// Kept in sync by hand with src/sim/state/GameState.ts's own TerrainType —
// deliberately redeclared (not imported) so this module stays import-free
// for a future tactical sub-map. If you add/remove a terrain variant in
// GameState.ts, update this union too (WR-03, 01-REVIEW.md).
type TerrainType = "plains" | "forest" | "hills";
export interface CombatInput {
  attackerTroops: number;
  defenderTroops: number;
  sharedBorderLength: number;
  terrain: TerrainType;
}

export interface CombatOutcome {
  attackerWins: boolean;
  attackerLosses: number;
  defenderLosses: number;
}

export const TERRAIN_MODIFIERS: Record<TerrainType, { attackSpeed: number; defenseBonus: number }> = {
  plains: { attackSpeed: 1.0, defenseBonus: 1.0 },
  forest: { attackSpeed: 0.85, defenseBonus: 1.15 },
  hills: { attackSpeed: 0.75, defenseBonus: 1.3 },
};

export function resolveCombat(input: CombatInput): CombatOutcome {
  const mod = TERRAIN_MODIFIERS[input.terrain];
  const attackPower = input.attackerTroops * input.sharedBorderLength * mod.attackSpeed;
  const defensePower = input.defenderTroops * mod.defenseBonus;
  const attackerWins = attackPower > defensePower;
  return {
    attackerWins,
    attackerLosses: Math.min(input.attackerTroops, Math.round(defensePower * 0.3)),
    defenderLosses: attackerWins ? input.defenderTroops : Math.round(attackPower * 0.3),
  };
}
