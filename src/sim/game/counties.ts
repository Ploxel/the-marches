// Counties (D-37..D-42, Phase 01.35): every county of the world exists from
// the start; development, control, holding kind and buildings scale its tax
// and levies once a realm holds it.
import { BUILDINGS, HOLDINGS } from "./units";
import { holdingsTick } from "./actions";
import { districtWeight, districtsOf, hasDistrict, holdingLevelBonus } from "./districts";
import type { County, GameState, HoldingKind } from "./types";
import { DAYS_PER_WEEK, isWeekTick } from "./calendar";
import { growthWeather } from "./climate";
import { casillasOf } from "./ownership";
import { fieldsOf } from "./fields";
import { FOOD_RESOURCE_BONUS, isFoodResource } from "./resources";
import { urbanSeat } from "./sprawl";

const CONTROL_PER_DAY = 0.2;
const DEVELOPMENT_PER_DAY = 0.006; // ~2 points a year in peace, CK3 pace
const LEVY_RATE = 0.22;
const LEVY_REFILL_DAYS = 120;
const CAPTURED_CONTROL = 30;

/** Rural land (no settlement founded yet): poorer and weaker. */
const RURAL = { label: "Rural", tax: 0.45, levy: 0.5, development: 0.6, control: 1, defence: 0.35 };

export function builtHoldings(county: County) {
  return county.holdings.filter((h) => h.daysLeft <= 0);
}

/**
 * Effective holding stats: the principal settlement's kind, plus +20 % tax/levies per extra settlement.
 * v0.7: an outer cell of a town over several cells has its seat's stats (pass `state`).
 */
export function holdingStats(county: County, state?: GameState) {
  if (state && !county.holdings.length) {
    const s = urbanSeat(state, county.id);
    if (s >= 0) return holdingStats(state.counties[s]!);
  }
  const built = builtHoldings(county);
  if (!built.length) return RURAL;
  const base = HOLDINGS[built[0]!.kind];
  const extra = 1 + 0.2 * (built.length - 1) + 0.15 * holdingLevelBonus(county);
  return { label: base.label, tax: base.tax * extra, levy: base.levy * extra, development: base.development, control: base.control, defence: base.defence };
}

export function createCountyData(id: number, kind: HoldingKind, development: number): County {
  return { id, kind, holdings: [], occupier: 0, development, control: 100, levies: 0, population: 0, peak: 0 };
}

export function countiesOf(state: GameState, realmId: number): County[] {
  return casillasOf(state, realmId).map((i) => state.counties[i]!);
}

export function countyName(state: GameState, county: number): string {
  // v0.6: in the Kingdoms map a seat is called by its town (the county title's name), not the world cell's.
  if (state.scenario) {
    const town = state.counties[county]?.holdings.find((h) => h.kind !== "castle" && h.name);
    if (town) return town.name;
  }
  return state.geo.counties[county]?.name ?? "?";
}

// ---------- population (v0.2: lives in each county) ----------

// v0.5 (user): people live in the settlements. A town feeds on the land around it, the casillas next to
// a settlement are its fields (a few farmsteads), and the rest is near-empty wild land.
const TOWN_BASE = 150;
const TOWN_PER_FERTILITY = 70; // the town's own casilla
const TOWN_PER_FIELD = 160; // per fertility of each worked field around it
const TOWN_PER_DEVELOPMENT = 8;
const SITE_RIVER_POP = 250;
const SITE_HARBOUR_POP = 250;
const SITE_GOOD_POP = 150;
const CASTLE_POP_SHARE = 0.35;
/** v0.7: base room of a town's outer cell (a quarter of streets; the seat's own base is TOWN_BASE). */
const URBAN_BASE = 100;
const FIELDS_PER_FERTILITY = 90;
const FIELDS_PER_DEVELOPMENT = 3;
const WILD_PER_FERTILITY = 0; // v0.5: unworked land holds nobody
const FARMS_POP = 600;
const CAPITAL_POP = 800;
const CAPITAL_FACTOR = 1.5;
/** Independent minor polities: tribal land nobody organises, so far fewer people. */
const MINOR_LAND_FACTOR = 0.2;
/**
 * v0.6: only tribal minors — never sworn to a crown — keep few people and grow slowly. A count freed from its
 * liege (independence, a won faction war) keeps its organised land (audit: a freed realm lost 80 % of its cap at once
 * and half a million people died within months). Old saves: `vassalSince > 0` marks a realm that once swore fealty.
 */
const tribal = (r: { kind: string; liege: number; sworn?: boolean; vassalSince: number }) => r.kind === "minor" && !r.liege && !r.sworn && !(r.vassalSince > 0);
// v0.5 (user: realism): natural growth of up to ~10 % a year on empty land (a frontier boom, compressed for
// play: a game year passes in seconds), slowing to nothing as the land fills; new towns fill mostly by migration.
const GROWTH_PER_HEAD = 0.1 / 365; // per day, logistic toward the cap
/** People drawn to a near-empty place each day: a town draws settlers, fields a few, the wild none. */
const GROWTH_SEED = { town: 20, urban: 10, fields: 2, wild: 0 } as const;
/** Devastation heals by this much a week in peace (a burned harvest takes about a year to come back). */
const DEVASTATION_HEAL = 1 / 52;
// v0.6: 0.01 → 0.003 — devastation drops caps at once; the excess now fades about as fast as the land heals
// (it used to die off within weeks, the main reason the world bled people in long wars).
const OVERCAP_DECLINE = 0.003; // share of the excess lost per day
export const WAR_GROWTH_FACTOR = 0.7;
const MINOR_GROWTH_FACTOR = 0.35;

export type LandUse = "town" | "urban" | "fields" | "wild";
/** Share of the land's yield left after war damage. */
export const unspoiled = (c: County) => 1 - (c.devastation ?? 0) * 0.8;
const standing = (c: County) => c.holdings.some((h) => h.daysLeft <= 0);

/** What a casilla is: a settlement, part of one (v0.7 sprawl), the fields of one next to it (same lord), or wild land. */
export function landUse(state: GameState, county: County): LandUse {
  if (standing(county)) return "town";
  if (state.sprawl && urbanSeat(state, county.id) >= 0) return "urban";
  // v0.5 (user): only land cleared by hand is worked; everything else stays wild.
  return county.worked ? "fields" : "wild";
}

export const LAND_USE_TEXT: Record<LandUse, string> = { town: "Settlement", urban: "Town quarter", fields: "Fields", wild: "Wild land" };

/** How strongly a casilla draws people at setup: its room for them. */
export function popWeight(state: GameState, county: County): number {
  return countyPopCap(state, county);
}

export function countyPopulation(_state: GameState, county: County): number {
  return county.population;
}

/** People the casilla can hold, as its parts (v0.3 tooltips; v0.5 by land use). */
export function countyPopCapParts(state: GameState, county: County): { label: string; value: number; mul?: boolean }[] {
  const realm = state.realms[state.countyOwner[county.id]!];
  const geo = state.geo.counties[county.id]!;
  const use = landUse(state, county);
  const parts: { label: string; value: number; mul?: boolean }[] = [];
  if (use === "town") {
    const fields = fieldsOf(state, county.id);
    const worked = fields.reduce((s, c) => s + state.geo.counties[c]!.fertility, 0);
    const f = state.sites?.[county.id] ?? 0;
    parts.push({ label: "Town", value: TOWN_BASE });
    parts.push({ label: "Its own land", value: geo.fertility * TOWN_PER_FERTILITY * unspoiled(county) * (isFoodResource(state, county.id) ? FOOD_RESOURCE_BONUS : 1) });
    if (fields.length) {
      // v0.5: fields on a food resource (grain, fish, livestock…) feed more.
      const yieldOf = fields.reduce((s, c) => s + state.geo.counties[c]!.fertility * unspoiled(state.counties[c]!) * (isFoodResource(state, c) ? FOOD_RESOURCE_BONUS : 1), 0);
      parts.push({ label: `Worked fields (${fields.length})`, value: yieldOf * TOWN_PER_FIELD });
      void worked;
    }
    parts.push({ label: "Development", value: county.development * TOWN_PER_DEVELOPMENT });
    if (f & 2) parts.push({ label: "River", value: SITE_RIVER_POP });
    if (f & 4) parts.push({ label: "Harbour", value: SITE_HARBOUR_POP });
    if (f & 1) parts.push({ label: "Good site", value: SITE_GOOD_POP });
    if (f & 32) parts.push({ label: "Ore", value: SITE_GOOD_POP });
    if (hasDistrict(county, "farms")) parts.push({ label: "Farmland", value: FARMS_POP * districtWeight(county, "farms") });
    const lvl = holdingLevelBonus(county);
    if (lvl) parts.push({ label: "Settlement level", value: 1 + 0.15 * lvl, mul: true });
    if (county.kind === "city") parts.push({ label: "City", value: 1.3, mul: true });
    if (county.kind === "castle") parts.push({ label: "Castle (a garrison, not a town)", value: CASTLE_POP_SHARE, mul: true });
    if (realm?.capital === county.id) {
      const before = parts.reduce((s, p) => s + (p.mul ? 0 : p.value), 0);
      parts.push({ label: "Capital", value: before * (CAPITAL_FACTOR - 1) + CAPITAL_POP });
    }
  } else if (use === "urban") {
    // v0.7: an outer cell of a town over several cells: streets and houses, no fields of its own.
    const seat = state.counties[urbanSeat(state, county.id)]!;
    parts.push({ label: "Town quarter", value: URBAN_BASE });
    // Its land still feeds the town, as a worked field would (it was often one).
    parts.push({ label: "Its own land", value: geo.fertility * TOWN_PER_FIELD * unspoiled(county) * (isFoodResource(state, county.id) ? FOOD_RESOURCE_BONUS : 1) });
    parts.push({ label: "Development", value: county.development * TOWN_PER_DEVELOPMENT });
    if (seat.kind === "city") parts.push({ label: "City", value: 1.3, mul: true });
    if (seat.kind === "castle") parts.push({ label: "Castle (a garrison, not a town)", value: CASTLE_POP_SHARE, mul: true });
    if (realm?.capital === seat.id) parts.push({ label: "Capital", value: CAPITAL_FACTOR, mul: true });
  } else if (use === "fields") {
    parts.push({ label: "Fields", value: geo.fertility * FIELDS_PER_FERTILITY * unspoiled(county) });
    parts.push({ label: "Development", value: county.development * FIELDS_PER_DEVELOPMENT });
  } else {
    parts.push({ label: "Wild land", value: geo.fertility * WILD_PER_FERTILITY });
  }
  if (realm && tribal(realm)) parts.push({ label: "Independent minor", value: MINOR_LAND_FACTOR, mul: true });
  return parts;
}

/** People the county can hold: its land, development, farms and the seat of the realm. */
export function countyPopCap(state: GameState, county: County): number {
  if (capMemo) {
    const v = capMemo[county.id]!;
    if (!Number.isNaN(v)) return v;
  }
  let add = 0, mul = 1;
  for (const p of countyPopCapParts(state, county)) if (p.mul) mul *= p.value; else add += p.value;
  if (capMemo) capMemo[county.id] = add * mul;
  return add * mul;
}

// Caps don't depend on how many people live there: while only people move (growth, migration,
// taxes), each casilla's cap is worked out once.
let capMemo: Float64Array | null = null;
/** Run `f` with casilla caps memoised; `f` must not change land, towns, fields, owners or titles. */
export function withPopCapMemo<T>(state: GameState, f: () => T): T {
  if (capMemo) return f();
  capMemo = new Float64Array(state.counties.length).fill(NaN);
  try {
    return f();
  } finally {
    capMemo = null;
  }
}

export function realmPopCap(state: GameState, realmId: number): number {
  let cap = 0;
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) if (o[i] === realmId) cap += countyPopCap(state, state.counties[i]!);
  return cap;
}

/** Change a county's population (clamped at 0), keeping its owner's cached total in step. */
export function addCountyPop(state: GameState, county: number, delta: number): number {
  const c = state.counties[county]!;
  const next = Math.max(0, c.population + delta);
  const applied = next - c.population;
  c.population = next;
  const owner = state.countyOwner[county]!;
  if (owner) state.realms[owner]!.population += applied;
  return applied;
}

/** Spread `total` people over a realm's counties by popWeight (match setup and spawn). */
export function seedRealmPopulation(state: GameState, realmId: number, total: number): void {
  const mine = countiesOf(state, realmId);
  const weights = mine.map((c) => Math.max(0.01, popWeight(state, c)));
  const sum = weights.reduce((a, b) => a + b, 0);
  mine.forEach((c, i) => addCountyPop(state, c.id, (total * weights[i]!) / sum - c.population));
}

/** Remove `men` from a realm's counties, in proportion to their population (settlers, plague). */
export function takeRealmPop(state: GameState, realmId: number, men: number): void {
  const realm = state.realms[realmId]!;
  if (realm.population <= 0 || men <= 0) return;
  const share = Math.min(1, men / realm.population);
  for (const c of countiesOf(state, realmId)) addCountyPop(state, c.id, -c.population * share);
}

/** People a county gains this day (negative above its cap). */
export function countyPopGrowth(state: GameState, county: County, atWar: boolean): number {
  const realm = state.realms[state.countyOwner[county.id]!];
  if (!realm || county.occupier) return 0;
  const cap = countyPopCap(state, county);
  // v0.5: a town in famine does not grow (its deaths are counted in food.ts).
  if ((county.hunger ?? 0) > 0.01 && county.population <= cap) return 0;
  if (county.population > cap) return -(county.population - cap) * OVERCAP_DECLINE;
  let rate = GROWTH_PER_HEAD * (county.population + GROWTH_SEED[landUse(state, county)]) * (1 - county.population / Math.max(1, cap));
  if (atWar) rate *= WAR_GROWTH_FACTOR;
  rate *= growthWeather(state, county.id); // v0.3: cold winters slow growth
  // v0.6: only free minor polities stagnate — a crown's vassal counts grow like the crown's own land.
  return tribal(realm) ? rate * MINOR_GROWTH_FACTOR : rate;
}

/** Recompute every realm's cached population from its counties (daily, cancels float drift). */
export function refreshRealmPopulation(state: GameState): void {
  for (const r of state.realms) if (r) r.population = 0;
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) if (o[i]) state.realms[o[i]!]!.population += state.counties[i]!.population;
}

export function levyCap(_state: GameState, county: County): number {
  if (county.occupier) return 0;
  const barracks = 1 + 0.5 * districtWeight(county, "barracks");
  return county.population * LEVY_RATE * (county.control / 100) * holdingStats(county, _state).levy * barracks * (1 + county.development / 200);
}

export function onCountyCaptured(county: County): void {
  county.control = CAPTURED_CONTROL;
  county.development *= 0.85;
  county.levies = 0;
  for (const h of county.holdings) h.works = null;
}

export function countiesTick(state: GameState): void {
  refreshRealmPopulation(state);
  const enemyIn = new Set<number>();
  const ownIn = new Set<number>();
  for (const a of state.armies) {
    const owner = state.countyOwner[a.county]!;
    if (owner && a.owner !== owner) enemyIn.add(a.county);
    if (state.counties[a.county]!.occupier) enemyIn.add(a.county);
    if (a.owner === owner) ownIn.add(a.county);
  }
  holdingsTick(state, enemyIn);
  // v0.3 weekly cycle: control, development, levies and works settle a week at a time.
  if (!isWeekTick(state.tick)) return;
  const W = DAYS_PER_WEEK;
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) {
    const ownerId = o[i]!;
    if (!ownerId) continue;
    const county = state.counties[i]!;
    const holding = holdingStats(county, state);
    const besieged = enemyIn.has(i);
    // v0.5: war damage heals in peace; a besieged town goes hungry (1 % of its people a week).
    if (county.devastation && !county.occupier) county.devastation = Math.max(0, county.devastation - DEVASTATION_HEAL);
    void besieged; // v0.5: a besieged town lives on its granary (food.ts)
    if (!besieged) county.control = Math.min(100, county.control + W * CONTROL_PER_DAY * holding.control * (ownIn.has(i) ? 2 : 1));
    if (!besieged && county.control > 50) {
      const farms = 1 + 0.3 * districtWeight(county, "farms");
      county.development = Math.min(100, county.development + W * DEVELOPMENT_PER_DAY * holding.development * farms);
    }
    const cap = levyCap(state, county);
    county.levies = Math.min(cap, county.levies + (W * cap) / LEVY_REFILL_DAYS);
    if (!besieged) for (const h of county.holdings) {
      const w = h.works;
      if (!w || h.daysLeft > 0) continue;
      w.daysLeft -= W;
      if (w.daysLeft > 0) continue;
      if (w.what === "holding") h.level = w.level;
      else {
        const d = districtsOf(h).find((x) => x.id === w.what);
        if (d) d.level = w.level;
        else h.districts!.push({ id: w.what, level: w.level });
      }
      if (ownerId === state.playerId) {
        const what = w.what === "holding" ? `${h.name} rises to level ${w.level}` : `${BUILDINGS[w.what].label}${w.level > 1 ? ` level ${w.level}` : ""} completed in ${h.name}`;
        state.events.push({ tick: state.tick, kind: "info", text: `${what} (${countyName(state, i)}).`, realm: ownerId });
      }
      h.works = null;
    }
  }
}
