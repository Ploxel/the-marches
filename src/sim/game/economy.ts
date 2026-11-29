// Economy (D-17, D-19, D-31..D-34). Population (= the men armies are raised
// from) grows logistically toward a cap set by the fertility of the realm's
// land and its settlements. Gold comes from a population tax plus land
// yield, scaled by how full the land is and by administrative efficiency,
// with a brake on hoarding. Armies cost upkeep that grows with distance
// from home; debt breaks morale and makes men desert. Ideas drawn from
// Fantasy Map Simulator's province economy and CK3; constants our own.
import type { Army, County, GameState, Realm, Regiment } from "./types";
import { countiesOf, countyPopCap, countyPopulation } from "./counties";
import { rulerOf } from "./characters";
import { HOLDINGS, REGIMENT_SIZE, UNITS } from "./units";
import { applyLosses } from "./armyUnits";
import { DAYS_PER_MONTH } from "./calendar";

export const SETTLEMENT_BASE_COST = 750;
export const SETTLEMENT_COST_GROWTH = 1.6;
export const SETTLEMENT_POP_BONUS = 2500;
export const SETTLEMENT_MIN_SPACING = 7;

const GROWTH_SPEED = 2.2;
const WAR_GROWTH_FACTOR = 0.7;
const POP_PER_FERTILITY = 130;
const MINOR_POP_PER_FERTILITY = 11;

// All gold flows are per month (D-36); a day accrues 1/DAYS_PER_MONTH.
const BASE_INCOME = 3;
const TAX_PER_PERSON = 0.0075; // gold/month per inhabitant
const LAND_YIELD = 0.135; // gold/month per fertility point at full population
const ADMIN_FREE_SHARE = 0.08; // of the map's land, before efficiency drops
const ADMIN_MAX_PENALTY = 0.5;
const HOARD_START_MONTHS = 30; // gold beyond this many months of income...
const HOARD_FULL_MONTHS = 100; // ...decays income down to HOARD_FLOOR here
const HOARD_FLOOR = 0.15;
const DEBT_LIMIT_MONTHS = 40;

export const UPKEEP_PER_MAN = 0.0105; // gold/month
const HOME_SUPPLY_RANGE = 6; // tiles from an own settlement
const HOME_UPKEEP_FACTOR = 0.5;
const SUPPLY_COST_PER_TILE = 0.12;
const SUPPLY_COST_MAX = 3;
const DEBT_DESERTION_PER_TICK = 0.0015;
const DEBT_MORALE_LOSS_PER_TICK = 0.003;

export function maxTroops(realm: Realm, state?: GameState): number {
  if (realm.kind === "minor") return Math.round(300 + realm.fertility * MINOR_POP_PER_FERTILITY);
  let countyBonus = Math.max(0, realm.settlements.length - 1) * SETTLEMENT_POP_BONUS * 0.4;
  if (state) for (const c of countiesOf(state, realm.id)) countyBonus += countyPopCap(c);
  return Math.round(1500 + POP_PER_FERTILITY * Math.pow(Math.max(realm.fertility, 0), 0.78) + countyBonus);
}

/** D-41: counties a ruler can manage before income suffers. */
export function domainLimit(state: GameState, realm: Realm): number {
  return 3 + Math.floor((rulerOf(state, realm.id)?.stewardship ?? 8) / 4);
}

export function countyTax(state: GameState, county: County): number {
  const realm = state.realms[state.owner[county.tile]!];
  if (!realm) return 0;
  const pop = countyPopulation(state, county);
  const fill = Math.min(1, realm.troops / Math.max(1, maxTroops(realm, state)));
  const market = county.buildings.includes("market") ? 1.35 : 1;
  return (pop * TAX_PER_PERSON + county.fertility * LAND_YIELD * (0.5 + 0.5 * fill)) *
    (1 + county.development / 50) * (county.control / 100) * HOLDINGS[county.kind].tax * market;
}

/** True while the realm has armies abroad or enemy armies on its land (D-34). */
export function atWar(state: GameState, realm: Realm): boolean {
  for (const a of state.armies) {
    const landOwner = state.owner[a.tile];
    if (a.owner === realm.id && landOwner !== realm.id) return true;
    if (a.owner !== realm.id && landOwner === realm.id) return true;
  }
  return false;
}

/** Troops gained this tick (can be negative above the cap). */
export function troopGrowth(realm: Realm, war = false, state?: GameState): number {
  const cap = maxTroops(realm, state);
  if (realm.troops > cap) return -(realm.troops - cap) * 0.01;
  const base = (2 + Math.pow(Math.max(realm.troops, 1), 0.73) / 40) * GROWTH_SPEED;
  let rate = base * (1 - realm.troops / cap);
  if (war) rate *= WAR_GROWTH_FACTOR;
  return realm.kind === "minor" ? rate * 0.35 : rate;
}

/** Gross income in gold/month before upkeep (D-32). */
export function grossIncome(state: GameState, realm: Realm): number {
  if (realm.kind === "minor" || !realm.alive) return 0;
  let tax = 0;
  const counties = countiesOf(state, realm.id);
  for (const c of counties) tax += countyTax(state, c);
  const share = realm.tiles / Math.max(1, state.map.landCount);
  const admin = share <= ADMIN_FREE_SHARE ? 1 : 1 - Math.min(1, (share - ADMIN_FREE_SHARE) / 0.5) * ADMIN_MAX_PENALTY;
  const over = Math.max(0, counties.length - domainLimit(state, realm));
  const domain = Math.max(0.5, 1 - over * 0.1);
  let income = (BASE_INCOME + tax) * admin * domain;
  // Hoarding brake: a fat treasury yields less.
  const hoardStart = income * HOARD_START_MONTHS;
  if (realm.gold > hoardStart) {
    const t = Math.min(1, (realm.gold - hoardStart) / (income * (HOARD_FULL_MONTHS - HOARD_START_MONTHS)));
    income *= 1 - t * (1 - HOARD_FLOOR);
  }
  return income;
}

function supplyDistance(state: GameState, army: Army): number {
  const realm = state.realms[army.owner]!;
  const w = state.map.width;
  let best = Infinity;
  for (const s of realm.settlements) {
    const d = Math.max(Math.abs((s % w) - (army.tile % w)), Math.abs(((s / w) | 0) - ((army.tile / w) | 0)));
    if (d < best) best = d;
  }
  return best;
}

function regimentUpkeep(state: GameState, reg: Regiment): number {
  const stats = UNITS[reg.type];
  const stables = stats.cavalry && countiesOf(state, reg.owner).some((c) => c.buildings.includes("stables")) ? 0.7 : 1;
  return stats.upkeep * (reg.size / REGIMENT_SIZE) * stables;
}

/** Gold/month an army costs right now (D-33, D-43): levies by head, regiments by type. */
export function armyUpkeep(state: GameState, army: Army): number {
  let base = army.levies * UPKEEP_PER_MAN;
  for (const id of army.regiments) {
    const reg = state.regiments.find((r) => r.id === id);
    if (reg) base += regimentUpkeep(state, reg);
  }
  const dist = supplyDistance(state, army);
  const home = state.owner[army.tile] === army.owner;
  if (home && dist <= HOME_SUPPLY_RANGE) return base * HOME_UPKEEP_FACTOR;
  const extra = Math.min(SUPPLY_COST_MAX, Math.max(0, dist - HOME_SUPPLY_RANGE) * SUPPLY_COST_PER_TILE);
  return base * (1 + extra);
}

export function realmUpkeep(state: GameState, realm: Realm): number {
  let total = 0;
  for (const a of state.armies) if (a.owner === realm.id) total += armyUpkeep(state, a);
  // Regiments at home cost half.
  for (const r of state.regiments) if (r.owner === realm.id && !r.army) total += regimentUpkeep(state, r) * 0.5;
  return total;
}

/** Battle multiplier from the treasury: solvent ×1.1, in debt ×0.9. */
export function treasuryCombatFactor(realm: Realm): number {
  return realm.gold >= 0 ? 1.1 : 0.9;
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
    // Settlements on land lost to an enemy are gone.
    realm.settlements = realm.settlements.filter((s) => state.owner[s] === realm.id);
    const war = realm.kind !== "minor" && atWar(state, realm);
    realm.troops = Math.max(0, realm.troops + troopGrowth(realm, war, state));

    realm.income = grossIncome(state, realm);
    realm.upkeep = realmUpkeep(state, realm);
    realm.gold += (realm.income - realm.upkeep) / DAYS_PER_MONTH;
    const debtLimit = -Math.max(200, realm.income * DEBT_LIMIT_MONTHS);
    if (realm.gold < debtLimit) realm.gold = debtLimit;

    if (realm.gold < 0) {
      for (const a of state.armies) {
        if (a.owner !== realm.id) continue;
        applyLosses(state, a, a.size * DEBT_DESERTION_PER_TICK, false);
        a.morale = Math.max(0, a.morale - DEBT_MORALE_LOSS_PER_TICK);
      }
    }
  }
}
