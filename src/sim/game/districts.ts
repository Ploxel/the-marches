// v0.4 settlements after CK3: every holding has a level (1–4) and district slots
// that grow with its size; each district has levels too, never above its holding's.
import { BUILDINGS } from "./units";
import { settlementTier, townPopulations } from "./towns";
import type { BuildingId, County, GameState, Holding, HoldingKind } from "./types";

export const MAX_LEVEL = 4;
/** Raising a holding to level 2/3/4: gold and days (CK3: 150/200/250 over years). */
export const HOLDING_UPGRADE = [
  { cost: 0, days: 0 },
  { cost: 0, days: 0 },
  { cost: 300, days: 365 },
  { cost: 450, days: 540 },
  { cost: 650, days: 730 },
];
/** Settlement size (tier) a holding needs before it can reach a level. */
export const LEVEL_TIER = [0, 0, 2, 4, 6];
const DISTRICT_COST_MUL = [0, 1, 1.5, 2.2, 3];

export const HOLDING_LEVEL_NAMES: Record<HoldingKind, string[]> = {
  castle: ["", "Motte and bailey", "Stone keep", "Curtain-walled castle", "Great fortress"],
  city: ["", "Market village", "Chartered town", "Walled city", "Great city"],
  temple: ["", "Chapel", "Priory", "Abbey", "Cathedral precinct"],
};

/** Districts still to come with the economy rework (shown as locked slots). */
export const FUTURE_DISTRICTS = [
  { label: "Harbour", note: "Ports and trade fleets — with the economy rework." },
  { label: "Guild quarter", note: "Crafts and goods — with the economy rework." },
  { label: "Religious community", note: "Faith and learning — with the faith system." },
  { label: "Manor houses", note: "Estates and nobles — with the laws and estates." },
  { label: "Mines and quarries", note: "Resource districts — with resources per casilla." },
];

export const levelOf = (h: Holding) => h.level ?? 1;
export const districtsOf = (h: Holding) => (h.districts ??= []);

/** Weight of a district level: 1 at level 1, +0.5 for each level above. */
export const levelWeight = (level: number) => (level <= 0 ? 0 : 1 + 0.5 * (level - 1));

/** Summed level of a district type over the county's standing settlements. */
export function districtLevel(county: County, id: BuildingId): number {
  let sum = 0;
  for (const h of county.holdings) if (h.daysLeft <= 0) for (const d of h.districts ?? []) if (d.id === id) sum += d.level;
  return sum;
}
export const hasDistrict = (county: County, id: BuildingId) => districtLevel(county, id) > 0;
/** Effect weight of a district type in the county (levels summed over settlements). */
/** Levels of one district type count up to 6 per county (two settlements at 3, or one at 4 and one at 2). */
export const MAX_COUNTY_LEVELS = 6;
export const districtWeight = (county: County, id: BuildingId) => levelWeight(Math.min(MAX_COUNTY_LEVELS, districtLevel(county, id)));

/** People living in this settlement (share of the county's population). */
export function holdingPopulation(county: County, h: Holding): number {
  const built = county.holdings.filter((x) => x.daysLeft <= 0);
  const k = built.indexOf(h);
  return k < 0 ? 0 : townPopulations(county)[k] ?? 0;
}

export const holdingTier = (county: County, h: Holding) => settlementTier(holdingPopulation(county, h));

/** District slots (CK3): 1 + half the settlement size, +1 at the realm's capital seat. */
export function districtSlots(state: GameState, county: County, h: Holding): number {
  const capital = state.realms[state.countyOwner[county.id]!]?.capital === county.id && county.holdings.find((x) => x.daysLeft <= 0) === h;
  return Math.min(6, 1 + Math.ceil(holdingTier(county, h) / 2)) + (capital ? 1 : 0);
}

export function districtCost(id: BuildingId, level: number) {
  return { cost: Math.round(BUILDINGS[id].cost * DISTRICT_COST_MUL[level]!), days: Math.round(BUILDINGS[id].days * (1 + 0.5 * (level - 1))) };
}

/** Sum of (level − 1) over standing settlements: each level above the first adds tax and levies. */
export function holdingLevelBonus(county: County): number {
  let s = 0;
  for (const h of county.holdings) if (h.daysLeft <= 0) s += levelOf(h) - 1;
  return s;
}

/** Old saves kept buildings on the county: move them onto its principal settlement. */
export function migrateCounty(county: County): void {
  const old = county as County & { buildings?: BuildingId[]; construction?: { id: BuildingId; daysLeft: number } | null };
  const principal = county.holdings.find((h) => h.daysLeft <= 0);
  if (principal && old.buildings?.length) for (const id of old.buildings) if (!districtsOf(principal).some((d) => d.id === id)) principal.districts!.push({ id, level: 1 });
  if (principal && old.construction && !principal.works) principal.works = { what: old.construction.id, level: 1, daysLeft: old.construction.daysLeft, days: BUILDINGS[old.construction.id].days };
  delete old.buildings;
  delete old.construction;
}

/** Works under way anywhere in the county (for the outliner and the map). */
export const worksOf = (county: County) => county.holdings.filter((h) => h.works);

export function worksLabel(h: Holding): string {
  const w = h.works!;
  return w.what === "holding" ? `${h.name} → level ${w.level}` : `${BUILDINGS[w.what].label} ${w.level > 1 ? `L${w.level} ` : ""}· ${h.name}`;
}

/** Test and save helper: put a district straight onto the county's principal settlement. */
export function addDistrict(county: County, id: BuildingId, level = 1): void {
  let h = county.holdings.find((x) => x.daysLeft <= 0);
  if (!h) {
    // Rural land: raise a plain village to carry it (tests and old saves only).
    h = { id: 1_000_000 + county.id, cell: -1, kind: "city", name: "Village", daysLeft: 0 };
    county.holdings.unshift(h);
    county.kind = "city";
  }
  const d = districtsOf(h).find((x) => x.id === id);
  if (d) d.level = Math.max(d.level, level);
  else h.districts!.push({ id, level });
  if (levelOf(h) < level) h.level = level;
}
