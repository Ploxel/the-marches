// Economy (D-17, D-31..D-34, D-41). Population (= the men levies and
// settlers come from) grows logistically toward a cap set by the fertility
// and development of the realm's counties. Gold comes from county taxes,
// scaled by development, control, holding kind and the domain limit, with a
// brake on hoarding. Armies cost upkeep that grows with distance from home;
// debt breaks morale and makes men desert. Ideas drawn from Fantasy Map
// Simulator's province economy and CK3; constants our own.
import { castleUpkeep, isTownHolding } from "./castles";
import { courtUpkeep, holdingsUpkeep } from "./expenses";
import { inflationCost } from "./mines";
import { goodsIncome } from "./resources";
import { COUNTY_TITLE_TAX, countyTitleOf } from "./titles";
import { highTitleTax } from "./highTitles";
import { districtWeight, hasDistrict } from "./districts";
import type { Army, County, GameState, Realm, Regiment } from "./types";
import { atSea } from "./routes";
import { roadTrade, roadUpkeep } from "./roads";
import { addCountyPop, countiesOf, countyPopCap, countyPopGrowth, holdingStats, landUse, realmPopCap, unspoiled, withPopCapMemo } from "./counties";
import { countyDistance, vassalsOf } from "./territory";
import { TITLE_TAX, duchyOf, titlesOf } from "./duchies";
import { atWar as atWarWith, liegeOpinion, loyaltyTributeShare } from "./diplomacy";

/** D-65: tax and levy shares a vassal owes per obligation level (Low, Normal, High). */
export const TAX_SHARE = [0.1, 0.2, 0.3] as const;
export const LEVY_SHARE = [0.15, 0.3, 0.45] as const;
import { rulerStewardship } from "./characters";
import { UNITS } from "./units";
import { applyLosses } from "./armyUnits";
import { DAYS_PER_MONTH, DAYS_PER_WEEK, dateOf, isWeekTick } from "./calendar";
import { harvestFactors } from "./climate";
import { mercRegimentUpkeep } from "./mercs";
import { levyYield } from "./levies";
import { blockadeFactor, fleetUpkeep } from "./navy";
import { SKY_NAMES, seasonLabel } from "../world/weather";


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
/** Armies on hired ships pay for them (v0.2, CK3-style; v0.4: ×3 — your own fleet is far cheaper). */
const SEA_UPKEEP_FACTOR = 3;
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
  return 4 + Math.floor(rulerStewardship(state, realm.id) / 3) + titlesOf(state, realm.id).length;
}

/** One line of a formula breakdown (v0.3 tooltips): an added amount or a multiplier. */
const WILD_YIELD = 0.15;

export interface Part {
  label: string;
  value: number;
  mul?: boolean;
}

interface TaxTerms {
  realm: Realm;
  pop: number;
  land: number;
  h: ReturnType<typeof harvestFactors>;
  levy: number;
  held: ReturnType<typeof holdingStats>;
  market: number;
  countyTitle: number;
  duchyTitle: number;
  royal: number;
  roads: number;
  blockade: number;
}

/** The numbers behind a county's tax (null when it pays nothing). */
function taxTerms(state: GameState, county: County): TaxTerms | null {
  const realm = state.realms[state.countyOwner[county.id]!];
  if (!realm || county.occupier) return null; // occupied: the enemy takes it (D-57)
  const pop = county.population;
  const fill = Math.min(1, pop / Math.max(1, countyPopCap(state, county)));
  // v0.3: the land's yield follows the farming year and the day's weather (climate.ts).
  // v0.5: only worked land pays — a town and its fields; wild land yields a little game and timber.
  const worked = landUse(state, county) === "wild" ? WILD_YIELD : 1;
  const land = state.geo.counties[county.id]!.fertility * LAND_YIELD * (0.5 + 0.5 * fill) * worked * unspoiled(county);
  return {
    realm,
    pop,
    land,
    h: harvestFactors(state, county.id),
    levy: levyYield(state, county.id),
    held: holdingStats(county, state),
    market: 1 + 0.35 * districtWeight(county, "market"),
    countyTitle: countyTitleOf(state, county.id)?.holder === realm.id ? COUNTY_TITLE_TAX : 1, // v0.5
    duchyTitle: duchyOf(state, county.id)?.holder === realm.id ? TITLE_TAX : 1, // D-64
    royal: highTitleTax(state, realm.id), // v0.5 kingdoms and empires
    roads: roadTrade(state, county.id),
    blockade: blockadeFactor(state, county.id),
  };
}

/** County tax as its parts: people and land, then each multiplier (null when it pays nothing). */
export function countyTaxParts(state: GameState, county: County): Part[] | null {
  const t = taxTerms(state, county);
  if (!t) return null;
  const { land, h } = t;
  return [
    { label: "People", value: t.pop * TAX_PER_PERSON },
    { label: "Land", value: land },
    { label: `Harvest (${seasonLabel(dateOf(state.tick).month, h.w.climate).toLowerCase()})`, value: land * (h.season - 1) },
    { label: `Weather (${SKY_NAMES[h.w.sky].toLowerCase()})`, value: land * h.season * (h.weather - 1) },
    { label: "Men away at war", value: land * h.season * h.weather * (t.levy - 1) },
    { label: "Development", value: 1 + county.development / 50, mul: true },
    { label: "Control", value: county.control / 100, mul: true },
    { label: t.held.label, value: t.held.tax, mul: true },
    { label: "Market", value: t.market, mul: true },
    { label: "County title", value: t.countyTitle, mul: true },
    { label: "Duchy title", value: t.duchyTitle, mul: true },
    { label: "Royal title", value: t.royal, mul: true },
    { label: "Roads", value: t.roads, mul: true },
    { label: "Blockade", value: t.blockade, mul: true },
  ];
}

/** The same total as partsTotal(countyTaxParts(…)), in the same order of operations, without the labels. */
function countyTaxValue(state: GameState, county: County): number {
  const t = taxTerms(state, county);
  if (!t) return 0;
  const { land, h } = t;
  let add = 0, mul = 1;
  add += t.pop * TAX_PER_PERSON;
  add += land;
  add += land * (h.season - 1);
  add += land * h.season * (h.weather - 1);
  add += land * h.season * h.weather * (t.levy - 1);
  mul *= 1 + county.development / 50;
  mul *= county.control / 100;
  mul *= t.held.tax;
  mul *= t.market;
  mul *= t.countyTitle;
  mul *= t.duchyTitle;
  mul *= t.royal;
  mul *= t.roads;
  mul *= t.blockade;
  return add * mul;
}

/** Sum the added parts, then apply the multipliers. */
export function partsTotal(parts: Part[]): number {
  let add = 0, mul = 1;
  for (const p of parts) if (p.mul) mul *= p.value; else add += p.value;
  return add * mul;
}

// While economyTick pays the realms, a county's tax is the same for every realm that asks
// (its holder, then its liege's tribute): worked out once. Cleared when anything changes.
let taxMemo: Float64Array | null = null;

export function countyTax(state: GameState, county: County): number {
  if (taxMemo) {
    const v = taxMemo[county.id]!;
    if (!Number.isNaN(v)) return v;
  }
  const v = countyTaxValue(state, county);
  if (taxMemo) taxMemo[county.id] = v;
  return v;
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
    const vr = state.realms[v]!;
    const share = TAX_SHARE[vr.obligation] * loyaltyTributeShare(liegeOpinion(state, vr)); // v0.6: bitter vassals withhold
    sum += (vr.taxBase ?? vassalTaxBase(state, vr)) * share;
  }
  return sum;
}

/** All county taxes of a vassal's land (what its tribute is a share of). */
function vassalTaxBase(state: GameState, vr: Realm): number {
  let sum = 0;
  for (const c of countiesOf(state, vr.id)) sum += countyTax(state, c);
  return sum;
}

/** Gross income in gold/month before upkeep, as its parts (D-32, D-41): base and taxes, the domain limit, tribute, the hoarding brake. */
export function incomeParts(state: GameState, realm: Realm): Part[] {
  if (realm.kind === "minor" || !realm.alive) return [];
  const counties = countiesOf(state, realm.id);
  let tax = 0;
  for (const c of counties) tax += countyTax(state, c);
  // D-41: the domain limit counts settlements held, as in CK3.
  const held = counties.reduce((s, c) => s + c.holdings.filter(isTownHolding).length, 0); // v0.5: castles aren't domain
  const over = Math.max(0, held - domainLimit(state, realm));
  const domain = Math.max(0.5, 1 - over * 0.04);
  const base = BASE_INCOME + tax;
  const tribute = vassalTribute(state, realm);
  const parts: Part[] = [
    { label: "Crown base", value: BASE_INCOME },
    { label: `County taxes (${counties.length})`, value: tax },
  ];
  if (domain < 1) parts.push({ label: `Over domain limit (${held}/${domainLimit(state, realm)})`, value: -base * (1 - domain) });
  if (tribute) parts.push({ label: "Vassal tribute", value: tribute });
  // v0.5: goods from worked land, sold to traders until markets exist.
  const goods = goodsIncome(state, counties.map((c) => c.id)).total;
  if (goods) parts.push({ label: "Trade goods", value: goods });
  // v0.5: food sold to (or bought from) the market, and our share of the markets' profit (by influence).
  const food = realm.foodTrade ?? 0;
  if (food) parts.push({ label: food >= 0 ? "Food sold" : "Food bought", value: food });
  const dues = realm.marketDues ?? 0;
  if (dues) parts.push({ label: "Market profits (influence)", value: dues });
  const income = base * domain + tribute + goods + food + dues;
  const hoardStart = income * HOARD_START_MONTHS;
  if (realm.gold > hoardStart) {
    const t = Math.min(1, (realm.gold - hoardStart) / (income * (HOARD_FULL_MONTHS - HOARD_START_MONTHS)));
    parts.push({ label: "Hoarding (treasury too full)", value: -income * t * (1 - HOARD_FLOOR) });
  }
  return parts;
}

export function grossIncome(state: GameState, realm: Realm): number {
  return incomeParts(state, realm).reduce((s, p) => s + p.value, 0);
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
  if (reg.merc) return mercRegimentUpkeep(reg); // v0.6 R5: sellswords cost double, at home too
  const stats = UNITS[reg.type];
  const stables = stats.cavalry && countiesOf(state, reg.owner).some((c) => hasDistrict(c, "stables")) ? 0.7 : 1;
  return stats.upkeep * (reg.size / stats.size) * stables;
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

/** Monthly upkeep as its parts: armies in the field, men-at-arms at home, roads. */
export function upkeepParts(state: GameState, realm: Realm): Part[] {
  let armies = 0, home = 0, n = 0;
  for (const a of state.armies) if (a.owner === realm.id) {
    armies += armyUpkeep(state, a);
    n++;
  }
  let mercs = 0;
  for (const r of state.regiments) {
    if (r.owner !== realm.id) continue;
    if (r.merc) {
      if (!r.army) mercs += regimentUpkeep(state, r); // in the field they are part of the army's cost
    } else if (!r.army) home += regimentUpkeep(state, r) * 0.5;
  }
  const parts: Part[] = [];
  if (n) parts.push({ label: `Armies in the field (${n})`, value: armies });
  if (home) parts.push({ label: "Men-at-arms at home", value: home });
  if (mercs) parts.push({ label: "Free companies (in camp)", value: mercs });
  const ships = fleetUpkeep(state, realm.id);
  if (ships) parts.push({ label: "Fleets", value: ships });
  const roads = roadUpkeep(state, realm.id);
  if (roads) parts.push({ label: "Roads", value: roads });
  const castles = castleUpkeep(state, realm.id);
  if (castles) parts.push({ label: "Castles", value: castles });
  // v0.5: court, garrisons, buildings and army provisions.
  if (realm.kind !== "minor") {
    parts.push({ label: "Court", value: courtUpkeep(state, realm.id) });
    const h = holdingsUpkeep(state, realm.id);
    if (h.garrisons) parts.push({ label: "Garrisons", value: h.garrisons });
    if (h.buildings) parts.push({ label: "Buildings", value: h.buildings });
  }
  if ((realm.provisions ?? 0) > 0.05) parts.push({ label: "Army provisions", value: realm.provisions! });
  if (realm.loan && state.tick < realm.loan.until) parts.push({ label: "Loan repayment", value: realm.loan.payment }); // v0.6 events
  const infl = inflationCost(realm);
  if (infl > 0.05) parts.push({ label: `Inflation (${Math.round((realm.inflation ?? 0) * 100)} %)`, value: infl });
  return parts;
}

export function realmUpkeep(state: GameState, realm: Realm): number {
  return upkeepParts(state, realm).reduce((s, p) => s + p.value, 0);
}

/** Battle multiplier from the treasury: solvent ×1.1, in debt ×0.9. */
export function treasuryCombatFactor(realm: Realm): number {
  return realm.gold >= 0 ? 1.1 : 0.9;
}

export function economyTick(state: GameState): void {
  withPopCapMemo(state, () => payDay(state));
}

function payDay(state: GameState): void {
  const week = isWeekTick(state.tick);
  const warOf = new Map<number, boolean>();
  const o = state.countyOwner;
  // People grow once a week, a week's worth at a time.
  for (let i = 0; week && i < o.length; i++) {
    const id = o[i]!;
    if (!id) continue;
    const realm = state.realms[id]!;
    let war = warOf.get(id);
    if (war === undefined) warOf.set(id, (war = realm.kind !== "minor" && atWar(state, realm)));
    const g = countyPopGrowth(state, state.counties[i]!, war) * DAYS_PER_WEEK;
    if (g) addCountyPop(state, i, g);
  }
  taxMemo = new Float64Array(state.counties.length).fill(NaN);
  try {
    payRealms(state, week);
  } finally {
    taxMemo = null;
  }
}

function payRealms(state: GameState, week: boolean): void {
  // v0.6 perf: a vassal's tax base (its tribute's basis) is refreshed once a month, staggered, and saved with it —
  // the crowns' tribute used to re-tax the whole map every day.
  for (const v of state.realms) {
    if (!v || !v.alive || !v.liege) continue;
    if (v.taxBase === undefined || (state.tick + v.id) % DAYS_PER_MONTH === 0) v.taxBase = vassalTaxBase(state, v);
  }
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.id === 0) continue;
    // Rates are kept current every day (HUD, AI); the treasury is paid once a week.
    // v0.4.1 (B4): the player's rates every day (the top bar), the AI's once a week, staggered by realm.
    if (realm.id === state.playerId || (state.tick + realm.id) % DAYS_PER_WEEK === 0 || !Number.isFinite(realm.income) || state.tick < DAYS_PER_WEEK) {
      realm.income = grossIncome(state, realm);
      realm.upkeep = realmUpkeep(state, realm);
    }
    if (week) {
      // Army provisions are paid when bought (supply.ts); they are in the upkeep only to be shown.
      realm.gold += ((realm.income - (realm.upkeep - (realm.provisions ?? 0))) * DAYS_PER_WEEK) / DAYS_PER_MONTH;
      const debtLimit = -Math.max(200, realm.income * DEBT_LIMIT_MONTHS);
      if (realm.gold < debtLimit) realm.gold = debtLimit;
    }
    if (realm.gold < 0) {
      for (const a of state.armies) {
        if (a.owner !== realm.id) continue;
        taxMemo?.fill(NaN); // losses change the men away from the land
        applyLosses(state, a, a.size * DEBT_DESERTION_PER_TICK, false);
        a.morale = Math.max(0, a.morale - DEBT_MORALE_LOSS_PER_TICK);
      }
    }
  }
}
