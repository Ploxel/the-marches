/**
 * Isolated economy module (ECON-01..04, D-06).
 *
 * Pure, stateless: takes plain data in, returns plain deltas out. Never
 * touches GameState directly, keeping the Phase 4 logistics swap (which
 * replaces, not extends, this module) a one-file replacement.
 *
 * `connectedCityPairs` must be computed by the caller (economySystem, 01-06)
 * using `tilesReachable()` from `src/grid/squareGrid.ts` over the realm's
 * own owned+city tiles — never via "same realm id" equality (01-RESEARCH.md
 * Pitfall 4). This module only consumes the already-computed integer.
 */

export interface EconomyInputs {
  territoryTileCount: number;
  cityCount: number;
  connectedCityPairs: number;
  currentGold: number;
  currentPopulation: number;
  currentArmy: number;
}

export interface EconomyDelta {
  goldDelta: number;
  populationDelta: number;
  populationCap: number;
  armyDelta: number;
}

export const GOLD_PER_TILE_PER_TICK = 0.5;
export const TRADE_BONUS_PER_CONNECTED_PAIR = 0.3;
export const BASE_POP_CAP_PER_TILE = 1;
export const POP_CAP_BONUS_PER_CITY = 10;
export const LEVY_PER_TILE = 2;
export const FREE_LEVY_REGEN_PER_TICK = 1;
export const PAID_TROOP_RAISE_COST_GOLD = 5;
export const PAID_TROOP_UPKEEP_GOLD_PER_TICK = 0.1;

export function tickEconomy(inputs: EconomyInputs): EconomyDelta {
  // 1. Gold from territory + trade bonus.
  let goldDelta =
    inputs.territoryTileCount * GOLD_PER_TILE_PER_TICK +
    inputs.connectedCityPairs * TRADE_BONUS_PER_CONNECTED_PAIR;

  // 2. Population cap / growth.
  const populationCap =
    inputs.territoryTileCount * BASE_POP_CAP_PER_TILE + inputs.cityCount * POP_CAP_BONUS_PER_CITY;
  const populationDelta =
    inputs.currentPopulation < populationCap
      ? Math.min(1, populationCap - inputs.currentPopulation)
      : 0;

  // 3. Territory-based free-levy cap.
  const levyCap = inputs.territoryTileCount * LEVY_PER_TILE;

  let armyDelta = 0;

  // 4. Free levy regen — zero gold cost, only while below the cap.
  if (inputs.currentArmy < levyCap) {
    armyDelta += Math.min(FREE_LEVY_REGEN_PER_TICK, levyCap - inputs.currentArmy);
  }

  // 5. One-time paid-raise cost — only attempted once already at/above cap.
  if (inputs.currentArmy >= levyCap && inputs.currentGold >= PAID_TROOP_RAISE_COST_GOLD) {
    armyDelta += 1;
    goldDelta -= PAID_TROOP_RAISE_COST_GOLD;
  }

  // 6. Continuous upkeep — D-06's actual "costs gold continuously" requirement.
  // Applied every tick for every unit already held above the levy cap,
  // independent of whether step 5's raise is attempted/succeeds/is blocked.
  const paidTroopsAboveCap = Math.max(0, inputs.currentArmy - levyCap);
  goldDelta -= paidTroopsAboveCap * PAID_TROOP_UPKEEP_GOLD_PER_TICK;

  return { goldDelta, populationDelta, populationCap, armyDelta };
}
