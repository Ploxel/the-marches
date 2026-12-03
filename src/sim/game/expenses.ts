// Upkeep that makes choices bite (v0.5; user 2026-12-02): a bigger court for a higher title,
// garrisons for every fortified town, the keep of what has been built, and food bought for armies.
// Each grows with something the ruler chose — a title, walls, a district, an army in the field.
import { MAX_LEVEL, districtLevel, levelOf } from "./districts";
import { realmRank } from "./highTitles";
import { casillasOf } from "./ownership";
import { IMPROVEMENT_UPKEEP } from "./improvements";
import type { GameState } from "./types";

/** Court by rank (count, duke, king, emperor), gold/month, plus a little per cell ruled directly. */
export const COURT_BY_RANK = [0, 2, 5, 12, 24] as const;
export const COURT_PER_CELL = 0.05;
/** v0.6 R5: each direct vassal keeps envoys, a seat at court and a share of the feasting. */
export const COURT_PER_VASSAL = 0.4;
/** Garrison per fortification level of each held town (fort level counts castle, walls and capital). */
export const GARRISON_PER_FORT = 0.4;
/** Keep of each district level, and of each settlement level above the first. */
export const DISTRICT_UPKEEP = 0.3;
export const HOLDING_UPKEEP = 0.6;

export function courtUpkeep(state: GameState, realm: number): number {
  let vassals = 0;
  for (const r of state.realms) if (r && r.alive && r.liege === realm) vassals++;
  return COURT_BY_RANK[realmRank(state, realm)] + casillasOf(state, realm).length * COURT_PER_CELL + vassals * COURT_PER_VASSAL;
}

/** Garrisons and the keep of buildings, in one pass over the realm's cells. */
export function holdingsUpkeep(state: GameState, realm: number): { garrisons: number; buildings: number } {
  let garrisons = 0, buildings = 0;
  for (const c of casillasOf(state, realm)) {
    const k = state.counties[c]!;
    if (k.improvement && k.improvement.daysLeft <= 0) buildings += IMPROVEMENT_UPKEEP; // v0.5.0
    if (!k.holdings.length) continue;
    garrisons += fortLevel(state, c) * GARRISON_PER_FORT;
    for (const h of k.holdings) {
      if (h.daysLeft > 0) continue;
      buildings += (levelOf(h) - 1) * HOLDING_UPKEEP;
      for (const d of h.districts ?? []) buildings += d.level * DISTRICT_UPKEEP;
    }
  }
  return { garrisons, buildings };
}

/** How fortified a county is: its main holding (castle 1 + level, city or temple 1, rural 0), walls 1 + level, the capital +1. */
export function fortLevel(state: GameState, county: number): number {
  const data = state.counties[county]!;
  const built = data.holdings.some((h) => h.daysLeft <= 0);
  const principal = data.holdings.find((h) => h.daysLeft <= 0);
  // A castle's level raises its fort (CK3): +1 per level above the first.
  const holding = !built ? 0 : data.kind === "castle" ? 1 + levelOf(principal!) : 1;
  const owner = state.realms[state.countyOwner[county]!];
  const walls = Math.min(MAX_LEVEL, districtLevel(data, "walls"));
  return holding + (walls ? 1 + walls : 0) + (owner?.capital === county ? 1 : 0);
}
