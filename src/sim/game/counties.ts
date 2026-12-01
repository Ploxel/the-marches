// Counties (D-37..D-42, Phase 01.35): every county of the world exists from
// the start; development, control, holding kind and buildings scale its tax
// and levies once a realm holds it.
import { BUILDINGS, HOLDINGS } from "./units";
import { holdingsTick } from "./actions";
import { districtWeight, districtsOf, hasDistrict, holdingLevelBonus } from "./districts";
import type { County, GameState, HoldingKind } from "./types";
import { DAYS_PER_WEEK, isWeekTick } from "./calendar";
import { growthWeather } from "./climate";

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

/** Effective holding stats: the principal settlement's kind, plus +20 % tax/levies per extra settlement. */
export function holdingStats(county: County) {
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
  const out: County[] = [];
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) if (o[i] === realmId) out.push(state.counties[i]!);
  return out;
}

export function countyName(state: GameState, county: number): string {
  return state.geo.counties[county]?.name ?? "?";
}

// ---------- population (v0.2: lives in each county) ----------

// v0.5 casillas: one Azgaar cell each, so the land weighs more and development less than per old county.
const POP_PER_FERTILITY = 120;
const POP_PER_DEVELOPMENT = 6;
const FARMS_POP = 1500;
const CAPITAL_POP = 800;
const CAPITAL_FACTOR = 1.5;
/** Independent minor polities: tribal land nobody organises, so far fewer people. */
const MINOR_LAND_FACTOR = 0.2;
const GROWTH_PER_HEAD = 0.007; // per day, logistic toward the cap
const GROWTH_SEED = 50; // a near-empty county still draws people
const OVERCAP_DECLINE = 0.01; // share of the excess lost per day
export const WAR_GROWTH_FACTOR = 0.7;
const MINOR_GROWTH_FACTOR = 0.35;

/** How strongly a county draws people: fertile, developed land and the capital. */
export function popWeight(state: GameState, county: County): number {
  const realm = state.realms[state.countyOwner[county.id]!];
  const capital = realm?.capital === county.id ? 1.8 : 1;
  const built = builtHoldings(county).length;
  const city = !built ? 0.7 : (county.kind === "city" ? 1.25 : 1) * (1 + 0.15 * (built - 1));
  return state.geo.counties[county.id]!.fertility * (1 + county.development / 15) * capital * city;
}

export function countyPopulation(_state: GameState, county: County): number {
  return county.population;
}

/** People the county can hold, as its parts (v0.3 tooltips): land, development, farms, then the capital and minor-realm factors. */
export function countyPopCapParts(state: GameState, county: County): { label: string; value: number; mul?: boolean }[] {
  const realm = state.realms[state.countyOwner[county.id]!];
  const fert = state.geo.counties[county.id]!.fertility;
  const parts: { label: string; value: number; mul?: boolean }[] = [
    { label: "Land", value: fert * POP_PER_FERTILITY },
    { label: "Development", value: county.development * POP_PER_DEVELOPMENT },
  ];
  if (hasDistrict(county, "farms")) parts.push({ label: "Farmland", value: FARMS_POP * districtWeight(county, "farms") });
  if (realm?.capital === county.id) {
    const before = parts.reduce((s, p) => s + p.value, 0);
    parts.push({ label: "Capital", value: before * (CAPITAL_FACTOR - 1) + CAPITAL_POP });
  }
  if (realm && realm.kind === "minor" && !realm.liege) parts.push({ label: "Independent minor", value: MINOR_LAND_FACTOR, mul: true });
  return parts;
}

/** People the county can hold: its land, development, farms and the seat of the realm. */
export function countyPopCap(state: GameState, county: County): number {
  let add = 0, mul = 1;
  for (const p of countyPopCapParts(state, county)) if (p.mul) mul *= p.value; else add += p.value;
  return add * mul;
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
  if (county.population > cap) return -(county.population - cap) * OVERCAP_DECLINE;
  let rate = GROWTH_PER_HEAD * (county.population + GROWTH_SEED) * (1 - county.population / Math.max(1, cap));
  if (atWar) rate *= WAR_GROWTH_FACTOR;
  rate *= growthWeather(state, county.id); // v0.3: cold winters slow growth
  return realm.kind === "minor" ? rate * MINOR_GROWTH_FACTOR : rate;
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
  return county.population * LEVY_RATE * (county.control / 100) * holdingStats(county).levy * barracks * (1 + county.development / 200);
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
    const holding = holdingStats(county);
    const besieged = enemyIn.has(i);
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
