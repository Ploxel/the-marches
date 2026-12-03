// Realm actions shared by player commands and AI (D-38, D-39, D-43):
// building, converting holdings, buying men-at-arms.
import { CONVERT_COST, UNITS } from "./units";
import { HOLDING_UPGRADE, LEVEL_TIER, MAX_LEVEL, districtCost, districtSlots, districtsOf, hasDistrict, holdingTier, levelOf } from "./districts";
import { tierName } from "./towns";
import { CASTLE_COST, isTownHolding } from "./castles";
import { casillasOf } from "./ownership";
import { urbanSeat } from "./sprawl";
import { foundCounty } from "./titles";
import { addCountyPop } from "./counties";
import type { Army, BuildingId, GameState, Holding, HoldingKind, Realm, RegimentType, Regiment } from "./types";
import { recountArmy } from "./armyUnits";
import { titlesOf } from "./duchies";

const REGIMENT_REFILL_PER_DAY = 1;
/** Replacing a man costs this share of what recruiting him did (v0.4, EU5's reinforcement cost). */
const REINFORCE_COST_SHARE = 0.5;

/** v0.4: men-at-arms cap, expandable as in CK3 — land, barracks and titles each add regiments. */
export function regimentCapParts(state: GameState, realm: Realm): { label: string; value: number }[] {
  let barracks = 0;
  for (let c = 0; c < state.countyOwner.length; c++) if (state.countyOwner[c] === realm.id && hasDistrict(state.counties[c]!, "barracks")) barracks++;
  return [
    { label: "Crown", value: 2 },
    { label: `Cells (${realm.counties}, one per 12)`, value: Math.ceil(realm.counties / 12) },
    { label: `Barracks (${barracks})`, value: barracks },
    { label: "Duchy titles", value: titlesOf(state, realm.id).length },
  ];
}
export function regimentCap(state: GameState, realm: Realm): number {
  return regimentCapParts(state, realm).reduce((s, p) => s + p.value, 0);
}

/**
 * v0.5 manpower (user 2026-12-02): almost a third of the people can serve. Manpower is that reserve less the men
 * already in your regiments — it grows with the population, not on a timer. New and upgraded regiments,
 * and those that lost men, fill from it over the following weeks; buying a regiment needs gold, not manpower.
 */
export const MANPOWER_SHARE = 0.3;
export const MAX_REGIMENT_LEVEL = 5;
export function maxManpower(_state: GameState, realm: Realm): number {
  return Math.round(realm.population * MANPOWER_SHARE);
}
/** Men a regiment holds when full: its type's size × its level. */
export const regimentFull = (r: Regiment) => UNITS[r.type].size * (r.level ?? 1);
export function manpowerOf(state: GameState, realm: Realm): number {
  let serving = 0;
  for (const r of state.regiments) if (r.owner === realm.id && !r.merc) serving += r.size; // sellswords are not our people
  return Math.max(0, maxManpower(state, realm) - serving);
}
export const upgradeRegimentCost = (r: Regiment) => Math.round(UNITS[r.type].cost * 0.5 * (r.level ?? 1));
export function upgradeRegimentBlocker(_state: GameState, realm: Realm, r: Regiment | undefined): string | null {
  if (!r || r.owner !== realm.id) return "No such regiment.";
  if (r.merc) return "Sellswords are not yours to train.";
  if ((r.level ?? 1) >= MAX_REGIMENT_LEVEL) return `Already at level ${MAX_REGIMENT_LEVEL}.`;
  if (realm.gold < upgradeRegimentCost(r)) return `Not enough gold — need ${upgradeRegimentCost(r)}.`;
  return null;
}
/** Raise a regiment's level: it can hold one more company of men, who come from manpower. */
export function upgradeRegiment(state: GameState, realm: Realm, r: Regiment | undefined): boolean {
  if (upgradeRegimentBlocker(state, realm, r)) return false;
  realm.gold -= upgradeRegimentCost(r!);
  r!.level = (r!.level ?? 1) + 1;
  r!.recruits = (r!.recruits ?? 0) + UNITS[r!.type].size;
  return true;
}

export function regimentsOfRealm(state: GameState, realmId: number) {
  return state.regiments.filter((r) => r.owner === realmId);
}
/** v0.6 R5: the crown's own regiments (free companies don't count against the cap). */
export function ownRegiments(state: GameState, realmId: number) {
  return state.regiments.filter((r) => r.owner === realmId && !r.merc);
}

/** v0.4: one lance of knights per castle you hold (CK3-style expandable cap). */
export function knightCap(state: GameState, realm: Realm): number {
  let n = 0;
  for (let c = 0; c < state.countyOwner.length; c++) {
    if (state.countyOwner[c] !== realm.id) continue;
    for (const h of state.counties[c]!.holdings) if (h.daysLeft <= 0 && h.kind === "castle") n++;
  }
  return n;
}

export function buyBlocker(state: GameState, realm: Realm, type: RegimentType): string | null {
  if (ownRegiments(state, realm.id).length >= regimentCap(state, realm)) return "Regiment limit reached — more counties raise it.";
  if (type === "knights" && regimentsOfRealm(state, realm.id).filter((r) => r.type === "knights").length >= knightCap(state, realm)) return "One lance of knights per castle you hold.";
  if (realm.gold < UNITS[type].cost) return `Not enough gold — need ${UNITS[type].cost}.`;
  return null;
}

export function buyRegiment(state: GameState, realm: Realm, type: RegimentType): boolean {
  if (buyBlocker(state, realm, type)) return false;
  realm.gold -= UNITS[type].cost;
  // The regiment is formed now and fills from manpower over the next weeks (the men are paid for).
  const size = Math.min(UNITS[type].size, manpowerOf(state, realm) * 0.5);
  state.regiments.push({ id: state.nextRegimentId++, owner: realm.id, type, size, army: 0, experience: 0, level: 1, recruits: UNITS[type].size - size });
  return true;
}

/** The settlement a build order goes to: the one named, else the county's principal. */
export function holdingFor(state: GameState, county: number, holding?: number): Holding | undefined {
  const data = state.counties[county];
  return holding !== undefined ? data?.holdings.find((h) => h.id === holding) : data?.holdings.find((h) => h.daysLeft <= 0);
}

/** v0.4 CK3 districts: a new district needs a free slot, a higher level needs the holding at that level. */
export function buildBlocker(state: GameState, realm: Realm, county: number, building: BuildingId, holding?: number): string | null {
  const data = state.counties[county];
  if (!data || state.countyOwner[county] !== realm.id) return "Not your county.";
  const h = holdingFor(state, county, holding);
  if (!h || h.daysLeft > 0) return "Found a settlement here first.";
  if (h.works) return "Already building something in this settlement.";
  const d = districtsOf(h).find((x) => x.id === building);
  const level = (d?.level ?? 0) + 1;
  if (level > MAX_LEVEL) return "At its highest level.";
  if (d && level > levelOf(h)) return `Raise ${h.name} to level ${level} first.`;
  if (!d && districtsOf(h).length >= districtSlots(state, data, h)) return "No free district slots — the settlement must grow.";
  const { cost } = districtCost(building, level);
  if (realm.gold < cost) return `Not enough gold — need ${cost}.`;
  return null;
}

export function startBuilding(state: GameState, realm: Realm, county: number, building: BuildingId, holding?: number): boolean {
  if (buildBlocker(state, realm, county, building, holding)) return false;
  const h = holdingFor(state, county, holding)!;
  const level = (districtsOf(h).find((x) => x.id === building)?.level ?? 0) + 1;
  const { cost, days } = districtCost(building, level);
  realm.gold -= cost;
  h.works = { what: building, level, daysLeft: days, days };
  return true;
}

/** Raising the settlement itself: more tax and levies, more fort for castles, and room for higher districts. */
export function upgradeBlocker(state: GameState, realm: Realm, county: number, holding: number): string | null {
  const data = state.counties[county];
  if (!data || state.countyOwner[county] !== realm.id) return "Not your county.";
  const h = holdingFor(state, county, holding);
  if (!h || h.daysLeft > 0) return "Still being founded.";
  if (h.works) return "Already building something in this settlement.";
  const level = levelOf(h) + 1;
  if (level > MAX_LEVEL) return "At its highest level.";
  if (holdingTier(data, h) < LEVEL_TIER[level]!) return `Needs a bigger settlement (${tierName(LEVEL_TIER[level]!)}).`;
  if (realm.gold < HOLDING_UPGRADE[level]!.cost) return `Not enough gold — need ${HOLDING_UPGRADE[level]!.cost}.`;
  return null;
}

export function upgradeHolding(state: GameState, realm: Realm, county: number, holding: number): boolean {
  if (upgradeBlocker(state, realm, county, holding)) return false;
  const h = holdingFor(state, county, holding)!;
  const level = levelOf(h) + 1;
  realm.gold -= HOLDING_UPGRADE[level]!.cost;
  h.works = { what: "holding", level, daysLeft: HOLDING_UPGRADE[level]!.days, days: HOLDING_UPGRADE[level]!.days };
  return true;
}

export function convertHolding(state: GameState, realm: Realm, county: number, holding: HoldingKind): boolean {
  const data = state.counties[county];
  const principal = data?.holdings.find((h) => h.daysLeft <= 0);
  if (!data || !principal || state.countyOwner[county] !== realm.id || principal.kind === holding || realm.gold < CONVERT_COST) return false;
  realm.gold -= CONVERT_COST;
  principal.kind = holding;
  data.kind = holding;
  if (holding !== "castle") foundCounty(state, county);
  return true;
}

/** Daily: regiments at home slowly refill to full strength; new recruits dilute their experience (v0.4). */
export function militaryTick(state: GameState): void {
  // v0.5: manpower is derived (a fifth of the people less the men serving); each realm's is worked out once.
  const reserve = new Map<number, number>();
  const grown = new Set<Army>();
  for (const r of state.regiments) {
    const full = regimentFull(r);
    if (r.size >= full || r.merc) continue; // free companies replace their own losses between contracts
    // CK3: regiments in the field reinforce too while on their own land, at half the pace; never in battle.
    const army = r.army ? state.armies.find((a) => a.id === r.army) : undefined;
    if (army && (army.battle || state.countyOwner[army.county] !== r.owner)) continue;
    const realm = state.realms[r.owner];
    if (realm && !reserve.has(realm.id)) reserve.set(realm.id, manpowerOf(state, realm));
    const pool = realm ? reserve.get(realm.id)! : 0;
    // New recruits (already paid for) come fast; losses are replaced more slowly and cost gold.
    const base = UNITS[r.type].size;
    const paid = r.recruits ?? 0;
    const perMan = (UNITS[r.type].cost / base) * REINFORCE_COST_SHARE;
    const affordable = paid > 0 ? Infinity : realm ? Math.max(0, realm.gold) / Math.max(0.01, perMan) : 0;
    const rate = paid > 0 ? base * 0.05 : REGIMENT_REFILL_PER_DAY * (base / 100);
    const add = Math.min(full - r.size, rate * (army ? 0.5 : 1), pool, affordable);
    if (add <= 0) continue;
    if (realm) {
      reserve.set(realm.id, pool - add);
      const fromPaid = Math.min(paid, add);
      r.recruits = paid - fromPaid;
      realm.gold -= (add - fromPaid) * perMan;
    }
    r.experience = ((r.experience ?? 0) * r.size) / (r.size + add);
    r.size += add;
    if (army) grown.add(army);
  }
  // B1 (v0.4.1): an army whose regiments grew in the field counts its new men.
  for (const a of grown) recountArmy(state, a);
}

// ---------- holdings: settlements founded at a chosen spot ----------

/** v0.5 casillas: one settlement per casilla, none in a neighbouring casilla; this radius only draws the ghost. */
export const HOLDING_MIN_SPACING = 6; // tiles (~24 km)
export const MAX_HOLDINGS_PER_COUNTY = 1;
/** v0.5: towns and temples keep this many casillas between them (castles are exempt). */
export const TOWN_SPACING = 2;

/** A settlement stands (or is being founded) in this casilla or one next to it (v0.7: a town's outer cells count). */
export function settlementNearby(state: GameState, county: number): boolean {
  const taken = (c: number) => state.counties[c]!.holdings.length > 0 || (!!state.sprawl && urbanSeat(state, c) >= 0);
  if (taken(county)) return true;
  return state.geo.counties[county]!.neighbors.some(taken);
}
export const HOLDING_DAYS = 150;
const HOLDING_BASE_COST = 180;
const HOLDING_COST_GROWTH = 1.12;

const H_PRE = ["Ash", "Brook", "Cold", "Deep", "East", "Fair", "Green", "High", "Iron", "Kings", "Long", "Mill", "North", "Oak", "Red", "Salt", "Stone", "West", "White", "Wolf"];
const H_SUF = ["ton", "bridge", "ford", "wick", "stead", "burgh", "field", "minster", "cross", "haven", "moor", "dale", "holm", "port", "gate"];

/** Towns and temples the realm holds (v0.5: castles don't count — they are a cost, not a domain). */
export function holdingsOfRealm(state: GameState, realmId: number): number {
  let n = 0;
  for (const c of casillasOf(state, realmId)) for (const h of state.counties[c]!.holdings) if (isTownHolding(h)) n++;
  return n;
}

export function holdingCost(state: GameState, realm: Realm, kind: HoldingKind = "city"): number {
  if (kind === "castle") return CASTLE_COST;
  return Math.round(HOLDING_BASE_COST * Math.pow(HOLDING_COST_GROWTH, holdingsOfRealm(state, realm.id)));
}

/** Steps by land to the nearest town or temple (up to `max`), or Infinity. */
function townWithin(state: GameState, county: number, max: number): boolean {
  let frontier = [county];
  const seen = new Set(frontier);
  for (let d = 0; d <= max; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      if (state.counties[c]!.holdings.some(isTownHolding)) return true;
      if (state.sprawl && urbanSeat(state, c) >= 0) return true; // v0.7: a town's outer cells are town too
      for (const nb of state.geo.counties[c]!.neighbors) if (!seen.has(nb)) {
        seen.add(nb);
        next.push(nb);
      }
    }
    frontier = next;
  }
  return false;
}

/** Distance in tiles from `cell` to the nearest settlement of any realm. */
export function nearestHoldingDistance(state: GameState, cell: number): number {
  const x = state.world.cx[cell]!;
  const y = state.world.cy[cell]!;
  let best = Infinity;
  for (const c of state.counties) {
    for (const h of c.holdings) {
      const d = Math.hypot(state.world.cx[h.cell]! - x, state.world.cy[h.cell]! - y);
      if (d < best) best = d;
    }
  }
  return best;
}

export function holdingBlocker(state: GameState, realm: Realm, county: number, cell: number, kind: HoldingKind = "city"): string | null {
  if (state.countyOwner[county] !== realm.id) return "You can only found settlements in your own cells.";
  if (state.geo.cellCounty[cell] !== county || state.world.water[cell]) return "Pick a spot on land inside this cell.";
  if (state.counties[county]!.holdings.length >= MAX_HOLDINGS_PER_COUNTY) return "This cell already has its settlement.";
  if (state.sprawl && urbanSeat(state, county) >= 0) return "This cell is part of a town.";
  if (kind === "castle") {
    // v0.5: castles go anywhere, even beside a town — just not next to another castle.
    if (state.geo.counties[county]!.neighbors.some((nb) => state.counties[nb]!.holdings.some((h) => h.kind === "castle"))) return "Another castle stands next to it.";
  } else if (townWithin(state, county, TOWN_SPACING)) {
    return `Too close to another town or temple — keep ${TOWN_SPACING} cells between them.`;
  }
  const cost = holdingCost(state, realm, kind);
  if (realm.gold < cost) return `Not enough gold — need ${cost}.`;
  return null;
}

export function foundHolding(state: GameState, realm: Realm, county: number, cell: number, kind: HoldingKind): boolean {
  if (holdingBlocker(state, realm, county, cell, kind)) return false;
  realm.gold -= holdingCost(state, realm, kind);
  const data = state.counties[county]!;
  const name = data.holdings.length === 0
    ? state.geo.counties[county]!.name
    : H_PRE[Math.floor(state.rng() * H_PRE.length)]! + H_SUF[Math.floor(state.rng() * H_SUF.length)]!;
  data.holdings.push({ id: state.nextHoldingId++, cell, kind, name, daysLeft: HOLDING_DAYS });
  return true;
}

/** Daily: construction advances on held, unbesieged counties. */
export function holdingsTick(state: GameState, besieged: Set<number>): void {
  for (let c = 0; c < state.countyOwner.length; c++) {
    const owner = state.countyOwner[c]!;
    if (!owner || besieged.has(c)) continue;
    const data = state.counties[c]!;
    for (const h of data.holdings) {
      if (h.daysLeft <= 0) continue;
      if (--h.daysLeft === 0) {
        if (data.holdings.filter((x) => x.daysLeft <= 0).length === 1) data.kind = h.kind;
        if (h.kind !== "castle") {
          foundCounty(state, c); // v0.5: a town founds its county
          settleTown(state, c, owner); // and its first settlers come from the realm's other towns
        }
        if (owner === state.playerId) {
          state.events.push({ tick: state.tick, kind: "settled", text: `${h.name} is founded.`, realm: owner });
        }
      }
    }
  }
}

/** v0.5: a new town's first families: up to 150 people from the realm's other towns, by size. */
const TOWN_SETTLERS = 150;
function settleTown(state: GameState, casilla: number, owner: number): void {
  const others = casillasOf(state, owner).filter((c) => c !== casilla && state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle") && !state.counties[c]!.occupier);
  const pool = others.reduce((s, c) => s + state.counties[c]!.population, 0);
  if (pool <= TOWN_SETTLERS * 4) return;
  for (const c of others) addCountyPop(state, c, (-TOWN_SETTLERS * state.counties[c]!.population) / pool);
  addCountyPop(state, casilla, TOWN_SETTLERS);
}

/** Best spot for a new settlement in a county (AI): fertile, by a river or the coast, well spaced. */
export function bestHoldingCell(state: GameState, county: number): number {
  const w = state.world;
  let best = -1;
  let bestScore = -Infinity;
  for (const cell of state.geo.counties[county]!.cells) {
    if (w.water[cell] || w.terrain[cell] === 7) continue;
    if (townWithin(state, county, TOWN_SPACING)) continue;
    const score = w.fertility[cell]! * 3 + (w.river[cell] ? 4 : 0) + (w.coast[cell] ? 2.5 : 0) + w.pop[cell]! * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}
