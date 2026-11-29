// Realm actions shared by player commands and AI (D-38, D-39, D-43):
// founding counties, building, converting holdings, buying men-at-arms.
import { createCounty, countiesOf } from "./counties";
import { settleBlocker, settlementCost } from "./economy";
import { BUILDINGS, BUILDING_SLOTS, CONVERT_COST, REGIMENT_SIZE, UNITS } from "./units";
import type { BuildingId, GameState, HoldingKind, Realm, RegimentType } from "./types";

const REGIMENT_REFILL_PER_DAY = 1;

export function regimentCap(state: GameState, realm: Realm): number {
  return 2 + countiesOf(state, realm.id).length;
}

export function regimentsOfRealm(state: GameState, realmId: number) {
  return state.regiments.filter((r) => r.owner === realmId);
}

export function buyBlocker(state: GameState, realm: Realm, type: RegimentType): string | null {
  if (regimentsOfRealm(state, realm.id).length >= regimentCap(state, realm)) return "Regiment limit reached — more counties raise it.";
  if (realm.gold < UNITS[type].cost) return `Not enough gold — need ${UNITS[type].cost}.`;
  return null;
}

export function buyRegiment(state: GameState, realm: Realm, type: RegimentType): boolean {
  if (buyBlocker(state, realm, type)) return false;
  realm.gold -= UNITS[type].cost;
  state.regiments.push({ id: state.nextRegimentId++, owner: realm.id, type, size: REGIMENT_SIZE, army: 0 });
  return true;
}

export function buildBlocker(state: GameState, realm: Realm, countyTile: number, building: BuildingId): string | null {
  const county = state.counties[countyTile];
  if (!county || state.owner[countyTile] !== realm.id) return "Not your county.";
  if (county.construction) return "Already building something here.";
  if (county.buildings.includes(building)) return "Already built.";
  if (county.buildings.length >= BUILDING_SLOTS) return "No free building slots.";
  if (realm.gold < BUILDINGS[building].cost) return `Not enough gold — need ${BUILDINGS[building].cost}.`;
  return null;
}

export function startBuilding(state: GameState, realm: Realm, countyTile: number, building: BuildingId): boolean {
  if (buildBlocker(state, realm, countyTile, building)) return false;
  realm.gold -= BUILDINGS[building].cost;
  state.counties[countyTile]!.construction = { id: building, daysLeft: BUILDINGS[building].days };
  return true;
}

export function convertHolding(state: GameState, realm: Realm, countyTile: number, holding: HoldingKind): boolean {
  const county = state.counties[countyTile];
  if (!county || state.owner[countyTile] !== realm.id || county.kind === holding || realm.gold < CONVERT_COST) return false;
  realm.gold -= CONVERT_COST;
  county.kind = holding;
  return true;
}

export function foundSettlement(state: GameState, realm: Realm, tile: number): boolean {
  if (settleBlocker(state, realm, tile)) return false;
  realm.gold -= settlementCost(realm);
  realm.settlements.push(tile);
  createCounty(state, tile, "castle", { control: 60 });
  return true;
}

/** Daily: regiments at home slowly refill to full strength. */
export function militaryTick(state: GameState): void {
  for (const r of state.regiments) {
    if (!r.army && r.size < REGIMENT_SIZE) r.size = Math.min(REGIMENT_SIZE, r.size + REGIMENT_REFILL_PER_DAY);
  }
}
