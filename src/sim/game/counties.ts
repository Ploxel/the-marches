// Counties (D-37..D-42, Phase 01.35): every county of the world exists from
// the start; development, control, holding kind and buildings scale its tax
// and levies once a realm holds it.
import { BUILDINGS, HOLDINGS } from "./units";
import { holdingsTick } from "./actions";
import type { County, GameState, HoldingKind } from "./types";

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
  const extra = 1 + 0.2 * (built.length - 1);
  return { label: base.label, tax: base.tax * extra, levy: base.levy * extra, development: base.development, control: base.control, defence: base.defence };
}

export function createCountyData(id: number, kind: HoldingKind, development: number): County {
  return { id, kind, holdings: [], occupier: 0, development, control: 100, buildings: [], construction: null, levies: 0 };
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

/** How strongly a county draws people: fertile, developed land and the capital. */
export function popWeight(state: GameState, county: County): number {
  const realm = state.realms[state.countyOwner[county.id]!];
  const capital = realm?.capital === county.id ? 1.8 : 1;
  const built = builtHoldings(county).length;
  const city = !built ? 0.7 : (county.kind === "city" ? 1.25 : 1) * (1 + 0.15 * (built - 1));
  return state.geo.counties[county.id]!.fertility * (1 + county.development / 15) * capital * city;
}

/** Share of the owner's population living in this county. */
export function countyPopulation(state: GameState, county: County): number {
  const realm = state.realms[state.countyOwner[county.id]!];
  if (!realm || realm.popWeight <= 0) return 0;
  return (realm.troops * popWeight(state, county)) / realm.popWeight;
}

/** Refresh each realm's total popWeight (daily, and after ownership changes). */
export function refreshPopWeights(state: GameState): void {
  for (const r of state.realms) if (r) r.popWeight = 0;
  for (let i = 0; i < state.countyOwner.length; i++) {
    const o = state.countyOwner[i]!;
    if (o) state.realms[o]!.popWeight += popWeight(state, state.counties[i]!);
  }
}

export function levyCap(state: GameState, county: County): number {
  if (county.occupier) return 0;
  const barracks = county.buildings.includes("barracks") ? 1.5 : 1;
  return countyPopulation(state, county) * LEVY_RATE * (county.control / 100) * holdingStats(county).levy * barracks * (1 + county.development / 200);
}

/** Population-cap contribution of the county's development and farms. */
export function countyPopCap(county: County): number {
  return county.development * 25 + (county.buildings.includes("farms") ? 1500 : 0);
}

export function onCountyCaptured(county: County): void {
  county.control = CAPTURED_CONTROL;
  county.development *= 0.85;
  county.levies = 0;
  county.construction = null;
}

export function countiesTick(state: GameState): void {
  refreshPopWeights(state);
  const enemyIn = new Set<number>();
  const ownIn = new Set<number>();
  for (const a of state.armies) {
    const owner = state.countyOwner[a.county]!;
    if (owner && a.owner !== owner) enemyIn.add(a.county);
    if (state.counties[a.county]!.occupier) enemyIn.add(a.county);
    if (a.owner === owner) ownIn.add(a.county);
  }
  holdingsTick(state, enemyIn);
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) {
    const ownerId = o[i]!;
    if (!ownerId) continue;
    const county = state.counties[i]!;
    const holding = holdingStats(county);
    const besieged = enemyIn.has(i);
    if (!besieged) county.control = Math.min(100, county.control + CONTROL_PER_DAY * holding.control * (ownIn.has(i) ? 2 : 1));
    if (!besieged && county.control > 50) {
      const farms = county.buildings.includes("farms") ? 1.3 : 1;
      county.development = Math.min(100, county.development + DEVELOPMENT_PER_DAY * holding.development * farms);
    }
    const cap = levyCap(state, county);
    county.levies = Math.min(cap, county.levies + cap / LEVY_REFILL_DAYS);
    if (county.construction && !besieged) {
      county.construction.daysLeft--;
      if (county.construction.daysLeft <= 0) {
        county.buildings.push(county.construction.id);
        if (ownerId === state.playerId) {
          state.events.push({ tick: state.tick, kind: "info", text: `${BUILDINGS[county.construction.id].label} completed in ${countyName(state, i)}.`, realm: ownerId });
        }
        county.construction = null;
      }
    }
  }
}
