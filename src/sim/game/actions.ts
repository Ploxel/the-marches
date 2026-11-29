// Realm actions shared by player commands and AI (D-38, D-39, D-43):
// building, converting holdings, buying men-at-arms.
import { BUILDINGS, BUILDING_SLOTS, CONVERT_COST, REGIMENT_SIZE, UNITS } from "./units";
import type { BuildingId, GameState, HoldingKind, Realm, RegimentType } from "./types";

const REGIMENT_REFILL_PER_DAY = 1;

export function regimentCap(_state: GameState, realm: Realm): number {
  return 2 + Math.ceil(realm.counties / 2);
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

export function buildBlocker(state: GameState, realm: Realm, county: number, building: BuildingId): string | null {
  const data = state.counties[county];
  if (!data || state.countyOwner[county] !== realm.id) return "Not your county.";
  if (data.construction) return "Already building something here.";
  if (data.buildings.includes(building)) return "Already built.";
  if (data.buildings.length >= BUILDING_SLOTS) return "No free building slots.";
  if (realm.gold < BUILDINGS[building].cost) return `Not enough gold — need ${BUILDINGS[building].cost}.`;
  return null;
}

export function startBuilding(state: GameState, realm: Realm, county: number, building: BuildingId): boolean {
  if (buildBlocker(state, realm, county, building)) return false;
  realm.gold -= BUILDINGS[building].cost;
  state.counties[county]!.construction = { id: building, daysLeft: BUILDINGS[building].days };
  return true;
}

export function convertHolding(state: GameState, realm: Realm, county: number, holding: HoldingKind): boolean {
  const data = state.counties[county];
  if (!data || state.countyOwner[county] !== realm.id || data.kind === holding || realm.gold < CONVERT_COST) return false;
  realm.gold -= CONVERT_COST;
  data.kind = holding;
  return true;
}

/** Daily: regiments at home slowly refill to full strength. */
export function militaryTick(state: GameState): void {
  for (const r of state.regiments) {
    if (!r.army && r.size < REGIMENT_SIZE) r.size = Math.min(REGIMENT_SIZE, r.size + REGIMENT_REFILL_PER_DAY);
  }
}
