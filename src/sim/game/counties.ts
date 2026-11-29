// Counties (D-37..D-42): every settlement governs the land nearest to it.
// Development, control, holding kind and buildings scale its tax and levies.
import { BUILDINGS, HOLDINGS } from "./units";
import type { County, GameState, HoldingKind, Realm } from "./types";

const REBUILD_EVERY_DAYS = 10;
const CONTROL_PER_DAY = 0.2;
const DEVELOPMENT_PER_DAY = 0.02;
const LEVY_RATE = 0.22;
const LEVY_REFILL_DAYS = 120;
const CAPTURED_CONTROL = 30;

const SYL_A = ["Ash", "Brom", "Cal", "Dun", "Eld", "Fen", "Gar", "Hol", "Ive", "Kel", "Lor", "Mar", "Nor", "Oak", "Pen", "Ros", "Stan", "Thorn", "Ul", "Wen", "Yar"];
const SYL_B = ["ford", "wick", "ham", "dale", "mere", "by", "ton", "holt", "stead", "bury", "moor", "wood", "field", "combe", "lea"];

function countyName(state: GameState): string {
  return `${SYL_A[Math.floor(state.rng() * SYL_A.length)]}${SYL_B[Math.floor(state.rng() * SYL_B.length)]}`;
}

export function createCounty(state: GameState, tile: number, kind: HoldingKind, opts: { capital?: boolean; name?: string; control?: number } = {}): County {
  const county: County = {
    tile,
    name: opts.name ?? countyName(state),
    kind,
    development: opts.capital ? 12 : 5,
    control: opts.control ?? 100,
    buildings: [],
    construction: null,
    levies: 0,
    tiles: 0,
    fertility: 0,
  };
  state.counties[tile] = county;
  return county;
}

export function countiesOf(state: GameState, realmId: number): County[] {
  const realm = state.realms[realmId];
  if (!realm) return [];
  return realm.settlements.map((s) => state.counties[s]).filter((c): c is County => !!c);
}

/** Assign every owned tile to its owner's nearest settlement. */
export function rebuildCountyMap(state: GameState): void {
  const w = state.map.width;
  const { owner, countyOf } = state;
  for (const c of Object.values(state.counties)) {
    c.tiles = 0;
    c.fertility = 0;
  }
  const sx: Record<number, number[]> = {};
  for (const realm of state.realms) {
    if (realm?.alive) sx[realm.id] = realm.settlements;
  }
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i]!;
    const list = o ? sx[o] : undefined;
    if (!list || !list.length) {
      countyOf[i] = -1;
      continue;
    }
    const x = i % w;
    const y = (i / w) | 0;
    let best = list[0]!;
    let bestD = Infinity;
    for (const s of list) {
      const d = ((s % w) - x) ** 2 + (((s / w) | 0) - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    countyOf[i] = best;
    const c = state.counties[best];
    if (c) {
      c.tiles++;
      c.fertility += state.map.fertility[i]!;
    }
  }
  state.countySignature = settlementSignature(state);
}

function settlementSignature(state: GameState): string {
  return state.realms.map((r) => (r?.alive ? r.settlements.join(".") : "")).join("|");
}

/** Share of the realm's population living in this county. */
export function countyPopulation(state: GameState, county: County): number {
  const realm = state.realms[state.owner[county.tile]!];
  if (!realm || realm.fertility <= 0) return 0;
  return (realm.troops * county.fertility) / realm.fertility;
}

export function levyCap(state: GameState, county: County): number {
  const barracks = county.buildings.includes("barracks") ? 1.5 : 1;
  return countyPopulation(state, county) * LEVY_RATE * (county.control / 100) * HOLDINGS[county.kind].levy * barracks * (1 + county.development / 200);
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

function enemyArmyIn(state: GameState, county: County, ownerId: number): boolean {
  return state.armies.some((a) => a.owner !== ownerId && state.countyOf[a.tile] === county.tile);
}

function ownArmyIn(state: GameState, county: County, ownerId: number): boolean {
  return state.armies.some((a) => a.owner === ownerId && state.countyOf[a.tile] === county.tile);
}

export function countiesTick(state: GameState): void {
  if (state.tick % REBUILD_EVERY_DAYS === 0 || settlementSignature(state) !== state.countySignature) rebuildCountyMap(state);

  for (const key of Object.keys(state.counties)) {
    const county = state.counties[+key]!;
    const ownerId = state.owner[county.tile]!;
    const realm: Realm | undefined = state.realms[ownerId];
    if (!realm?.alive || !realm.settlements.includes(county.tile)) {
      delete state.counties[+key];
      continue;
    }
    const holding = HOLDINGS[county.kind];
    const besieged = enemyArmyIn(state, county, ownerId);
    const controlRate = CONTROL_PER_DAY * holding.control * (ownArmyIn(state, county, ownerId) ? 2 : 1);
    if (!besieged) county.control = Math.min(100, county.control + controlRate);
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
          state.events.push({ tick: state.tick, kind: "info", text: `${BUILDINGS[county.construction.id].label} completed in ${county.name}.`, realm: ownerId });
        }
        county.construction = null;
      }
    }
  }
}
