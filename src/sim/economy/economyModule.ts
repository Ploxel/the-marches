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
// A paid troop is only raised if, after paying its upkeep, the realm still
// nets at least this much per tick — otherwise mercenaries pile up until
// upkeep exceeds income and the treasury drains forever.
export const MIN_NET_INCOME_AFTER_RAISE = 0.25;
// While the treasury is negative, this many paid troops desert per tick.
export const DESERTION_PER_TICK_WHEN_BANKRUPT = 1;

export function tickEconomy(inputs: EconomyInputs): EconomyDelta {
  // 1. Gold from territory + trade bonus.
  const grossIncome =
    inputs.territoryTileCount * GOLD_PER_TILE_PER_TICK +
    inputs.connectedCityPairs * TRADE_BONUS_PER_CONNECTED_PAIR;
  let goldDelta = grossIncome;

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

  const paidTroopsAboveCap = Math.max(0, inputs.currentArmy - levyCap);

  // 5. One-time paid-raise cost — only attempted once already at/above cap,
  // when affordable now AND sustainable (upkeep including the new troop
  // still leaves the realm a positive net income).
  const netIncomeAfterRaise =
    grossIncome - (paidTroopsAboveCap + 1) * PAID_TROOP_UPKEEP_GOLD_PER_TICK;
  if (
    inputs.currentArmy >= levyCap &&
    inputs.currentGold >= PAID_TROOP_RAISE_COST_GOLD &&
    netIncomeAfterRaise >= MIN_NET_INCOME_AFTER_RAISE
  ) {
    armyDelta += 1;
    goldDelta -= PAID_TROOP_RAISE_COST_GOLD;
  }

  // 6. Continuous upkeep — D-06's actual "costs gold continuously" requirement.
  // Applied every tick for every unit already held above the levy cap,
  // independent of whether step 5's raise is attempted/succeeds/is blocked.
  goldDelta -= paidTroopsAboveCap * PAID_TROOP_UPKEEP_GOLD_PER_TICK;

  // 7. Unpaid mercenaries desert: while the treasury is negative, paid troops
  // above the levy cap leave, so a realm that lost income recovers instead
  // of sinking further every tick.
  if (inputs.currentGold < 0 && paidTroopsAboveCap > 0) {
    armyDelta -= Math.min(DESERTION_PER_TICK_WHEN_BANKRUPT, paidTroopsAboveCap);
  }

  return { goldDelta, populationDelta, populationCap, armyDelta };
}
