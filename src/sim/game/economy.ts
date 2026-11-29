// Population (= troops) and gold (D-17, D-19). Logistic growth toward a cap
// that rises with land and settlements, in the spirit of OpenFront's curve
// but with our own constants.
import type { GameState, Realm } from "./types";
import { TICKS_PER_SECOND } from "./types";

export const SETTLEMENT_BASE_COST = 750;
export const SETTLEMENT_COST_GROWTH = 1.7;
export const SETTLEMENT_POP_BONUS = 2500;
export const SETTLEMENT_MIN_SPACING = 7;
/** Global pace knobs (playtest 2026-11-29: "clunky, lento"). */
const GROWTH_SPEED = 2.2;
const GOLD_SPEED = 1.6;

export function maxTroops(realm: Realm): number {
  if (realm.kind === "minor") return 300 + realm.tiles * 9;
  const extraSettlements = Math.max(0, realm.settlements.length - 1);
  return Math.round(1500 + 110 * Math.pow(realm.tiles, 0.75) + extraSettlements * SETTLEMENT_POP_BONUS);
}

/** Troops gained this tick (can be negative above the cap). */
export function troopGrowth(realm: Realm): number {
  const cap = maxTroops(realm);
  if (realm.troops > cap) return -(realm.troops - cap) * 0.01;
  const base = (2 + Math.pow(Math.max(realm.troops, 1), 0.73) / 40) * GROWTH_SPEED;
  const rate = base * (1 - realm.troops / cap);
  return realm.kind === "minor" ? rate * 0.35 : rate;
}

export function goldPerSecond(realm: Realm): number {
  if (realm.kind === "minor") return 0;
  return (1 + realm.tiles * 0.04 * (1 + 0.1 * Math.max(0, realm.settlements.length - 1))) * GOLD_SPEED;
}

export function settlementCost(realm: Realm): number {
  const extra = Math.max(0, realm.settlements.length - 1);
  return Math.round(SETTLEMENT_BASE_COST * Math.pow(SETTLEMENT_COST_GROWTH, extra));
}

/** Reason the realm can't settle `tile`, or null if it can. */
export function settleBlocker(state: GameState, realm: Realm, tile: number): string | null {
  if (state.owner[tile] !== realm.id) return "Settlements must be founded on your own land.";
  if (realm.gold < settlementCost(realm)) return `Not enough gold — need ${settlementCost(realm)}.`;
  const w = state.map.width;
  const x = tile % w;
  const y = (tile / w) | 0;
  for (const s of realm.settlements) {
    const dx = (s % w) - x;
    const dy = ((s / w) | 0) - y;
    if (dx * dx + dy * dy < SETTLEMENT_MIN_SPACING * SETTLEMENT_MIN_SPACING) {
      return "Too close to another of your settlements.";
    }
  }
  return null;
}

export function economyTick(state: GameState): void {
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.id === 0) continue;
    realm.troops = Math.max(0, realm.troops + troopGrowth(realm));
    realm.gold += goldPerSecond(realm) / TICKS_PER_SECOND;
    // Settlements on land lost to an enemy are gone.
    realm.settlements = realm.settlements.filter((s) => state.owner[s] === realm.id);
  }
}
