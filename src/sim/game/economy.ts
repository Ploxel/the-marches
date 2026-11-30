// Economy (D-17, D-31..D-34, D-41). Population (= the men levies and
// settlers come from) grows logistically toward a cap set by the fertility
// and development of the realm's counties. Gold comes from county taxes,
// scaled by development, control, holding kind and the domain limit, with a
// brake on hoarding. Armies cost upkeep that grows with distance from home;
// debt breaks morale and makes men desert. Ideas drawn from Fantasy Map
// Simulator's province economy and CK3; constants our own.
import type { Army, County, GameState, Realm, Regiment } from "./types";
import { atSea } from "./routes";
import { roadTrade, roadUpkeep } from "./roads";
import { addCountyPop, countiesOf, countyPopCap, countyPopGrowth, holdingStats, realmPopCap } from "./counties";
import { countyDistance, vassalsOf } from "./territory";
import { TITLE_TAX, duchyOf, titlesOf } from "./duchies";
import { atWar as atWarWith } from "./diplomacy";

/** D-65: tax and levy shares a vassal owes per obligation level (Low, Normal, High). */
export const TAX_SHARE = [0.1, 0.2, 0.3] as const;
export const LEVY_SHARE = [0.15, 0.3, 0.45] as const;
import { rulerOf } from "./characters";
import { REGIMENT_SIZE, UNITS } from "./units";
import { applyLosses } from "./armyUnits";
import { DAYS_PER_MONTH } from "./calendar";


// All gold flows are per month (D-36); a day accrues 1/DAYS_PER_MONTH.
const BASE_INCOME = 3;
const TAX_PER_PERSON = 0.0075; // gold/month per inhabitant
const LAND_YIELD = 0.135; // gold/month per fertility point at full population
const HOARD_START_MONTHS = 30;
const HOARD_FULL_MONTHS = 100;
const HOARD_FLOOR = 0.15;
const DEBT_LIMIT_MONTHS = 40;

export const UPKEEP_PER_MAN = 0.0105; // gold/month
const HOME_SUPPLY_RANGE = 110; // px (~440 km) from an own county
const HOME_UPKEEP_FACTOR = 0.5;
/** Embarked armies pay for their ships (v0.2, CK3-style). */
const SEA_UPKEEP_FACTOR = 2;
const SUPPLY_COST_PER_PX = 0.006;
const SUPPLY_COST_MAX = 3;
const DEBT_DESERTION_PER_TICK = 0.0015;
const DEBT_MORALE_LOSS_PER_TICK = 0.003;

/** People the realm's counties can hold (v0.2: the sum of their caps). */
export function maxPopulation(realm: Realm, state: GameState): number {
  return realmPopCap(state, realm.id);
}

/** D-41: settlements a ruler can manage before income suffers. */
export function domainLimit(state: GameState, realm: Realm): number {
  return 4 + Math.floor((rulerOf(state, realm.id)?.stewardship ?? 8) / 3) + titlesOf(state, realm.id).length;
}

export function countyTax(state: GameState, county: County): number {
  const realm = state.realms[state.countyOwner[county.id]!];
  if (!realm || county.occupier) return 0; // occupied: the enemy takes it (D-57)
  const pop = county.population;
  const fill = Math.min(1, pop / Math.max(1, countyPopCap(state, county)));
  const market = county.buildings.includes("market") ? 1.35 : 1;
  const title = duchyOf(state, county.id).holder === realm.id ? TITLE_TAX : 1; // D-64
  return (pop * TAX_PER_PERSON + state.geo.counties[county.id]!.fertility * LAND_YIELD * (0.5 + 0.5 * fill)) *
    (1 + county.development / 50) * (county.control / 100) * holdingStats(county).tax * market * title * roadTrade(state, county.id);
}

/** True while the realm is in any declared war (D-34, D-55). */
export function atWar(state: GameState, realm: Realm): boolean {
  return state.wars.some((w) => w.attackers.includes(realm.id) || w.defenders.includes(realm.id));
}

/** People the realm gains this day over all its counties (negative above the caps). */
export function populationGrowth(state: GameState, realm: Realm): number {
  const war = realm.kind !== "minor" && atWar(state, realm);
  let sum = 0;
  for (const c of countiesOf(state, realm.id)) sum += countyPopGrowth(state, c, war);
  return sum;
}

/** D-65: gold/month owed by a realm's vassals (a share of their counties' tax). */
export function vassalTribute(state: GameState, realm: Realm): number {
  let sum = 0;
  for (const v of vassalsOf(state, realm.id)) {
    if (atWarWith(state, v, realm.id)) continue; // rebels pay nothing
    const share = TAX_SHARE[state.realms[v]!.obligation];
    for (const c of countiesOf(state, v)) sum += countyTax(state, c) * share;
  }
  return sum;
}

/** Gross income in gold/month before upkeep (D-32, D-41). */
export function grossIncome(state: GameState, realm: Realm): number {
  if (realm.kind === "minor" || !realm.alive) return 0;
  const counties = countiesOf(state, realm.id);
  let tax = 0;
  for (const c of counties) tax += countyTax(state, c);
  // D-41: the domain limit counts settlements held, as in CK3.
  const held = counties.reduce((s, c) => s + c.holdings.length, 0);
  const over = Math.max(0, held - domainLimit(state, realm));
  const domain = Math.max(0.5, 1 - over * 0.04);
  let income = (BASE_INCOME + tax) * domain + vassalTribute(state, realm);
  const hoardStart = income * HOARD_START_MONTHS;
  if (realm.gold > hoardStart) {
    const t = Math.min(1, (realm.gold - hoardStart) / (income * (HOARD_FULL_MONTHS - HOARD_START_MONTHS)));
    income *= 1 - t * (1 - HOARD_FLOOR);
  }
  return income;
}

function supplyDistance(state: GameState, army: Army): number {
  if (state.countyOwner[army.county] === army.owner) return 0;
  let best = Infinity;
  for (const nb of state.geo.counties[army.county]!.neighbors) {
    if (state.countyOwner[nb] === army.owner) return countyDistance(state, nb, army.county);
  }
  const realm = state.realms[army.owner]!;
  if (realm.capital >= 0) best = countyDistance(state, realm.capital, army.county);
  return best === Infinity ? 1000 : best;
}

function regimentUpkeep(state: GameState, reg: Regiment): number {
  const stats = UNITS[reg.type];
  const stables = stats.cavalry && countiesOf(state, reg.owner).some((c) => c.buildings.includes("stables")) ? 0.7 : 1;
  return stats.upkeep * (reg.size / REGIMENT_SIZE) * stables;
}

/** Gold/month an army costs right now (D-33, D-43). */
export function armyUpkeep(state: GameState, army: Army): number {
  let base = army.levies * UPKEEP_PER_MAN;
  for (const id of army.regiments) {
    const reg = state.regiments.find((r) => r.id === id);
    if (reg) base += regimentUpkeep(state, reg);
  }
  if (atSea(state, army)) return base * SEA_UPKEEP_FACTOR; // hired ships (v0.2)
  const dist = supplyDistance(state, army);
  if (dist === 0) return base * HOME_UPKEEP_FACTOR;
  const extra = Math.min(SUPPLY_COST_MAX, Math.max(0, dist - HOME_SUPPLY_RANGE) * SUPPLY_COST_PER_PX);
  return base * (1 + extra);
}

export function realmUpkeep(state: GameState, realm: Realm): number {
  let total = roadUpkeep(state, realm.id);
  for (const a of state.armies) if (a.owner === realm.id) total += armyUpkeep(state, a);
  for (const r of state.regiments) if (r.owner === realm.id && !r.army) total += regimentUpkeep(state, r) * 0.5;
  return total;
}

/** Battle multiplier from the treasury: solvent ×1.1, in debt ×0.9. */
export function treasuryCombatFactor(realm: Realm): number {
  return realm.gold >= 0 ? 1.1 : 0.9;
}

export function economyTick(state: GameState): void {
  const warOf = new Map<number, boolean>();
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) {
    const id = o[i]!;
    if (!id) continue;
    const realm = state.realms[id]!;
    let war = warOf.get(id);
    if (war === undefined) warOf.set(id, (war = realm.kind !== "minor" && atWar(state, realm)));
    const g = countyPopGrowth(state, state.counties[i]!, war);
    if (g) addCountyPop(state, i, g);
  }
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.id === 0) continue;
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
