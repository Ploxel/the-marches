// Armies on the county graph (D-22..D-27, D-42..D-46, Phase 1.4 D-51..D-53).
// Raised from county levies plus men-at-arms under a commander at a rally
// county, they gather, march county to county (A*, ~22 km/day × terrain),
// fight phased battles (battles.ts) when hostile armies share a county,
// suffer attrition above a county's supply limit, and besiege counties —
// slowly, or by costly assault. Armies in one county can merge or split.
import { castleCover, holdingZone } from "./castles";
import { districtWeight } from "./districts";
import { fortLevel } from "./expenses";
import { Terrain } from "../world/terrain";
import { MinHeap } from "./heap";
import { addCountyPop, countiesOf, countyName, holdingStats } from "./counties";
import { characterById } from "./characters";
import { supplyTick } from "./supply";
import { applyLosses, groupsOf, recountArmy, regimentsOf } from "./armyUnits";

import { countiesOfRealm, countyDistance, sameRealm, vassalsOf } from "./territory";
import { LEVY_SHARE } from "./economy";
import { UNITS } from "./units";
import { atWar, canEnter, hostileHeld, liegeOpinion, loyaltyLevyShare, setMarchHome } from "./diplomacy";
import { setRouter } from "./battles";
import type { Army, County, GameState, Realm } from "./types";
import { EMBARK_DAYS, SAIL_KM_PER_DAY, linkBetween, wadeFactor, type Link } from "./routes";
import { ROAD_SPEED, roadLevel } from "./roads";
import { crossingClosed, exposureLoss, marchWeather, siegeWeather, supplyWeather } from "./climate";
export { atSea } from "./routes";

/** Share of an occupied county's people lost to flight and plunder (v0.2). */
const OCCUPATION_LOSS = 0.2;

export { advantage } from "./battles";

const MARCH_KM_PER_DAY = 22;
const MOVE_COST: Record<number, number> = {
  [Terrain.Sand]: 1.2,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.4,
  [Terrain.Hills]: 1.8,
  [Terrain.Mountains]: 2.8,
};
const MIN_ARMY = 12;
const SIEGE_BASE_DAYS = 30;
const SIEGE_MAX_DAYS = 240;
const ATTRITION_PER_DAY = 0.004; // of men above the supply limit

export function maxArmies(realm: Realm): number {
  return Math.min(8, 1 + Math.floor(realm.counties / 40));
}

export function countyTerrain(state: GameState, county: number): number {
  return state.world.terrain[state.geo.counties[county]!.seat]!;
}

/** Days to cross from county a to b: on foot (terrain, fords) or by ship (embark, sail, land). Infinity if impassable. */
export function marchDays(state: GameState, a: number, b: number): number {
  const link = linkBetween(state.links, a, b);
  return link ? linkDays(state, link, a) : Infinity;
}

export function linkDays(state: GameState, link: Link, from?: number): number {
  if (link.sea) return EMBARK_DAYS + link.km / SAIL_KM_PER_DAY;
  const base = (link.km / MARCH_KM_PER_DAY) * (MOVE_COST[countyTerrain(state, link.to)] ?? 1);
  // A road brings its bridges (no wading, great rivers crossable) and speeds the march.
  const level = from === undefined ? 0 : roadLevel(state, from, link.to);
  return level ? base / ROAD_SPEED[level]! : base * wadeFactor(link);
}

/** A* over the county graph. With a realm id, only counties it may enter are used (D-55). */
export function findPath(state: GameState, from: number, to: number, realm = 0, greed = 1, maxNodes = Infinity): number[] | null {
  if (from === to) return [];
  if (realm && !canEnter(state, realm, to)) return null;
  const n = state.geo.count;
  const g = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const open = new MinHeap();
  const target = state.geo.counties[to]!;
  const h = (c: number) => {
    const g2 = state.geo.counties[c]!;
    return (Math.hypot(g2.x - target.x, g2.y - target.y) * state.world.kmPerTile) / SAIL_KM_PER_DAY; // admissible: ships are fastest
  };
  g[from] = 0;
  open.push(h(from) * greed, from);
  let expanded = 0;
  while (open.size) {
    const cur = open.pop()!;
    if (cur === to) break;
    if (++expanded > maxNodes) return null; // the AI gives up on far or unreachable targets
    for (const link of state.links[cur]!) {
      const nb = link.to;
      if (realm && !canEnter(state, realm, nb)) continue;
      const days = linkDays(state, link, cur);
      if (!Number.isFinite(days)) continue; // a great river without a bridge
      const cost = g[cur]! + days;
      if (cost < g[nb]!) {
        g[nb] = cost;
        came[nb] = cur;
        open.push(cost + h(nb) * greed, nb);
      }
    }
  }
  if (came[to] === -1) return null;
  const path: number[] = [];
  for (let c = to; c !== from; c = came[c]!) path.push(c);
  return path.reverse();
}

export function armiesOf(state: GameState, realmId: number): Army[] {
  return state.armies.filter((a) => a.owner === realmId);
}

/** Counties a realm can levy from, with the share it may take (own 1, vassals by obligation, D-65). */
export function levySources(state: GameState, realmId: number): { county: County; share: number }[] {
  const out = countiesOf(state, realmId).map((county) => ({ county, share: 1 }));
  for (const v of vassalsOf(state, realmId)) {
    if (atWar(state, v, realmId)) continue;
    const vr = state.realms[v]!;
    const share = LEVY_SHARE[vr.obligation] * loyaltyLevyShare(liegeOpinion(state, vr)); // v0.6: loyal vassals send more
    for (const county of countiesOf(state, v)) out.push({ county, share });
  }
  return out;
}

export function availableLevies(state: GameState, realmId: number): number {
  let n = 0;
  for (const s of levySources(state, realmId)) n += s.county.levies * s.share;
  return n;
}

export interface RaiseOptions {
  levyShare: number;
  regiments: number[];
  commander: number;
  emergency?: boolean;
}

function newArmy(state: GameState, owner: number, county: number): Army {
  return {
    id: state.nextArmyId++,
    owner,
    county,
    progress: 0,
    path: [],
    size: 0,
    levies: 0,
    levyFrom: {},
    regiments: [],
    commander: 0,
    morale: 1,
    state: "idle",
    readyTick: 0,
    siege: 0,
    battle: 0,
  };
}

export function raiseArmy(state: GameState, realmId: number, rally: number, opts: RaiseOptions): Army | null {
  const realm = state.realms[realmId]!;
  if (!realm.alive || state.countyOwner[rally] !== realmId) return null;
  if (armiesOf(state, realmId).length >= maxArmies(realm) + (opts.emergency ? 1 : 0)) return null;
  const share = Math.min(1, Math.max(0, opts.levyShare));
  const regs = state.regiments.filter((r) => r.owner === realmId && !r.army && r.size >= 1 && opts.regiments.includes(r.id));
  let levies = 0;
  const levyFrom: Record<number, number> = {};
  let farthest = 0;
  for (const { county: c, share: owed } of levySources(state, realmId)) {
    const n = Math.floor(c.levies * share * owed);
    if (n <= 0) continue;
    levyFrom[c.id] = n;
    levies += n;
    farthest = Math.max(farthest, countyDistance(state, c.id, rally));
  }
  const men = levies + regs.reduce((s, r) => s + r.size, 0);
  if (men < MIN_ARMY * 2) return null;
  // v0.4 (EU5): the men leave their fields — the county's population drops until they come home.
  for (const [id, n] of Object.entries(levyFrom)) {
    state.counties[+id]!.levies -= n;
    addCountyPop(state, +id, -n);
  }
  const commander = characterById(state, opts.commander);
  const army = newArmy(state, realmId, rally);
  army.size = men;
  army.levies = levies;
  army.levyFrom = levyFrom;
  army.regiments = regs.map((r) => r.id);
  army.commander = commander && commander.alive && commander.realm === realmId && !commander.army ? commander.id : 0;
  army.state = "gathering";
  army.readyTick = state.tick + Math.min(20, 3 + Math.ceil((farthest * state.world.kmPerTile) / (MARCH_KM_PER_DAY * 2)));
  for (const r of regs) r.army = army.id;
  if (army.commander) characterById(state, army.commander)!.army = army.id;
  state.armies.push(army);
  return army;
}

/** `greed` > 1 trades a little path quality for a much faster search (the AI uses it; v0.4.1). */
export function orderMove(state: GameState, army: Army, county: number, greed = 1, maxNodes = Infinity): boolean {
  if (army.state === "routed" || army.battle) return false;
  const path = findPath(state, army.county, county, army.owner, greed, maxNodes);
  if (!path) return false;
  army.path = path;
  army.progress = 0;
  army.siege = 0;
  if (army.state !== "gathering") army.state = path.length ? "moving" : "idle";
  return true;
}

function releaseArmy(state: GameState, army: Army): void {
  for (const r of regimentsOf(state, army)) r.army = 0;
  const c = characterById(state, army.commander);
  if (c && c.army === army.id) c.army = 0;
}

export function disbandArmy(state: GameState, army: Army): boolean {
  if (state.countyOwner[army.county] !== army.owner || army.battle) return false;
  // Survivors go home: back to the levy pool and the population of the county that sent them
  // (or, if that county was lost, they settle where the army disbands).
  for (const [id, n] of Object.entries(army.levyFrom)) {
    const home = state.countyOwner[+id] === army.owner ? +id : army.county;
    if (home === +id) state.counties[home]!.levies += n;
    addCountyPop(state, home, n);
  }
  releaseArmy(state, army);
  state.armies = state.armies.filter((a) => a !== army);
  return true;
}

export function assignCommander(state: GameState, army: Army, characterId: number): boolean {
  const c = characterById(state, characterId);
  if (!c || !c.alive || c.realm !== army.owner) return false;
  if (c.army && c.army !== army.id) {
    const other = state.armies.find((a) => a.id === c.army);
    if (other) other.commander = 0;
  }
  const prev = characterById(state, army.commander);
  if (prev) prev.army = 0;
  army.commander = c.id;
  c.army = army.id;
  return true;
}

/** D-53: fold `army` into `into` (same owner, same county, not fighting). */
export function mergeArmies(state: GameState, army: Army, into: Army): boolean {
  if (army === into || army.owner !== into.owner || army.county !== into.county) return false;
  if (army.battle || into.battle || army.state === "routed" || into.state === "routed") return false;
  into.levies += army.levies;
  for (const [k, v] of Object.entries(army.levyFrom)) into.levyFrom[+k] = (into.levyFrom[+k] ?? 0) + v;
  for (const id of army.regiments) {
    into.regiments.push(id);
    const r = state.regiments.find((x) => x.id === id);
    if (r) r.army = into.id;
  }
  into.morale = (into.morale * into.size + army.morale * army.size) / Math.max(1, into.size + army.size);
  // Keep the better commander.
  const a = characterById(state, army.commander);
  const b = characterById(state, into.commander);
  if (a?.alive && (!b?.alive || a.martial > b.martial)) {
    if (b) b.army = 0;
    into.commander = a.id;
    a.army = into.id;
  } else if (a) a.army = 0;
  recountArmy(state, into);
  state.armies = state.armies.filter((x) => x !== army);
  return true;
}

/** D-53: split off half the levies and every other regiment into a new army. */
export function splitArmy(state: GameState, army: Army): Army | null {
  if (army.battle || army.state === "routed" || army.size < MIN_ARMY * 4) return null;
  const half = newArmy(state, army.owner, army.county);
  half.levies = Math.floor(army.levies / 2);
  army.levies -= half.levies;
  for (const [k, v] of Object.entries(army.levyFrom)) {
    const moved = Math.floor(v / 2);
    half.levyFrom[+k] = moved;
    army.levyFrom[+k] = v - moved;
  }
  half.regiments = army.regiments.filter((_, i) => i % 2 === 1);
  army.regiments = army.regiments.filter((_, i) => i % 2 === 0);
  for (const id of half.regiments) {
    const r = state.regiments.find((x) => x.id === id);
    if (r) r.army = half.id;
  }
  half.morale = army.morale;
  half.state = "idle";
  recountArmy(state, army);
  recountArmy(state, half);
  state.armies.push(half);
  return half;
}

function nearestOwnCounty(state: GameState, army: Army): number {
  let best = -1;
  let bestD = Infinity;
  for (const c of countiesOfRealm(state, army.owner)) {
    const d = countyDistance(state, c, army.county);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Retreat after defeat: to the nearest own county; if beaten at home, fall back one county away from the enemy. */
function rout(state: GameState, army: Army): void {
  army.state = "routed";
  army.battle = 0;
  army.siege = 0;
  army.progress = 0;
  let home = nearestOwnCounty(state, army);
  if (home === army.county) {
    const enemyHere = (c: number) => state.armies.some((e) => e.county === c && e.owner !== army.owner && e.size > 0);
    home = state.geo.counties[army.county]!.neighbors.find((nb) => state.countyOwner[nb] === army.owner && !enemyHere(nb))
      ?? (state.realms[army.owner]!.capital !== army.county ? state.realms[army.owner]!.capital : -1);
  }
  army.path = home >= 0 ? findPath(state, army.county, home) ?? [] : [];
  if (!army.path.length) {
    // Nowhere to run: on own land the survivors regroup; abroad they scatter.
    if (state.countyOwner[army.county] === army.owner) {
      army.state = "idle";
      army.morale = Math.max(army.morale, 0.3);
    } else applyLosses(state, army, army.size);
  }
}
setRouter(rout);

// After a peace, armies left in former enemy land walk home (passage is allowed for that).
setMarchHome((state, owner, id) => {
  const army = state.armies.find((a) => a.id === id && a.owner === owner);
  if (!army || army.battle) return;
  const home = nearestOwnCounty(state, army);
  army.path = home >= 0 ? findPath(state, army.county, home) ?? [] : [];
  army.progress = 0;
  army.siege = 0;
  army.state = army.path.length ? "moving" : "idle";
});

// ---------- supply (D-51) ----------

export function supplyLimit(state: GameState, county: number, owner: number): number {
  const geo = state.geo.counties[county]!;
  const data = state.counties[county]!;
  let limit = 1000 + geo.fertility * 60 + data.development * 30;
  if (state.countyOwner[county] === owner) limit *= 1.5;
  const t = countyTerrain(state, county);
  if (t === Terrain.Mountains || t === Terrain.Sand) limit *= 0.7;
  limit *= supplyWeather(state, county); // v0.3: little to forage in snow and heat
  return Math.round(limit);
}

/** Men of `owner` standing in `county` (all its armies). */
export function menIn(state: GameState, county: number, owner: number): number {
  let n = 0;
  for (const a of state.armies) if (a.owner === owner && a.county === county) n += a.size;
  return n;
}

function attritionTick(state: GameState): void {
  const groups = new Map<string, Army[]>();
  for (const a of state.armies) {
    if (a.battle || a.state === "gathering") continue;
    const k = `${a.county}:${a.owner}`;
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }
  // v0.3: exposure — blizzards, deep cold and heat kill men, less so those used to it.
  for (const a of state.armies) {
    if (a.battle || a.size <= 0) continue;
    const loss = exposureLoss(state, a);
    if (loss) applyLosses(state, a, a.size * loss);
  }
  for (const list of groups.values()) {
    const men = list.reduce((s, a) => s + a.size, 0);
    const limit = supplyLimit(state, list[0]!.county, list[0]!.owner);
    if (men <= limit) continue;
    const lost = (men - limit) * ATTRITION_PER_DAY;
    for (const a of list) applyLosses(state, a, (lost * a.size) / men);
  }
}

// ---------- sieges (D-52) ----------

export function garrison(state: GameState, county: number): number {
  const data = state.counties[county]!;
  const owner = state.realms[state.countyOwner[county]!];
  const walls = 1 + 0.8 * districtWeight(data, "walls");
  const capital = owner?.capital === county ? 1.5 : 1;
  return Math.round((80 + data.development * 10) * holdingStats(data, state).defence * walls * capital);
}

// ---------- sieges (v0.4, after CK3): fort levels, siege engines, events, breaches ----------

export { fortLevel };

/** Siege progress needed (in days at the base rate of 1/day): 30 + 25 per fort level, more with development. */
/** v0.5 casillas: open country without a settlement is taken in a few days, not besieged. */
export const RURAL_OCCUPY_DAYS = 3;
export const isRural = (state: GameState, county: number) => !state.counties[county]!.holdings.some((h) => h.daysLeft <= 0);

export function siegeDaysNeeded(state: GameState, county: number): number {
  const data = state.counties[county]!;
  if (isRural(state, county)) return RURAL_OCCUPY_DAYS;
  return Math.min(SIEGE_MAX_DAYS, (SIEGE_BASE_DAYS + 25 * fortLevel(state, county)) * (1 + data.development / 120));
}

/** Engine crews in the besieging armies of `owner` here (25 men each). */
function engineCrews(state: GameState, county: number, owner: number): number {
  let crews = 0;
  for (const a of state.armies) {
    if (a.owner !== owner || a.county !== county) continue;
    for (const r of regimentsOf(state, a)) if (UNITS[r.type].siege && r.size >= 5) crews += r.size / UNITS[r.type].size;
  }
  return crews;
}

/** Daily siege progress (before dividing by the days needed), CK3's formula on our scale. */
export function dailySiege(state: GameState, army: Army): { rate: number; parts: { label: string; value: number }[] } {
  const county = army.county;
  // v0.5: a standing castle within two casillas shields the land — it must fall first.
  const cover = castleCover(state, county);
  if (cover >= 0) return { rate: 0, parts: [{ label: `Shielded by the castle at ${countyName(state, cover)} — take it first`, value: 0 }] };
  const besiegers = menIn(state, county, army.owner);
  const over = Math.max(0, besiegers - garrison(state, county));
  const crews = engineCrews(state, county, army.owner);
  const fort = fortLevel(state, county);
  const parts = [
    { label: "Base", value: 1 },
    { label: `Men above the garrison (${formatMen(over)})`, value: 0.05 * (over / 200) },
    { label: `Siege engines (${crews.toFixed(1)} crews)`, value: Math.min(4, crews) * (UNITS.siegeEngines.siege ?? 0) },
  ];
  let rate = parts.reduce((s, p) => s + p.value, 0);
  // Strong forts barely notice a siege without engines (CK3's fort-level table).
  const noEngines = crews < 0.5 ? (fort >= 5 ? 0.5 : fort >= 3 ? 0.7 : 1) : 1;
  const sick = 1 + 0.1 * (army.siegeSickness ?? 0) + 0.1 * (army.siegeSupplies ?? 0);
  rate = Math.max(0.5, rate) * noEngines * sick * siegeWeather(state, county);
  if (noEngines < 1) parts.push({ label: "Fort without engines", value: noEngines - 1 });
  return { rate, parts };
}
const formatMen = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(Math.round(n)));

export function siegeProgress(_state: GameState, army: Army): number {
  return army.state === "siege" ? army.siege : 0;
}

const SIEGE_EVENT_DAYS = 20;
/** Every 20 days something happens at the walls (CK3's siege events). */
function siegeEvent(state: GameState, army: Army): void {
  const fort = fortLevel(state, army.county);
  const crews = engineCrews(state, army.county, army.owner);
  const breach = crews >= 0.5 && (army.siegeWalls ?? 0) < 2 ? Math.max(5, 30 - 2 * fort) : 0;
  const table: [string, number][] = [["stalemate", 20], ["desertion", 20], ["starvation", (army.siegeSupplies ?? 0) < 2 ? 15 : 0], ["disease", (army.siegeSickness ?? 0) < 2 ? 15 : 0], ["breach", breach]];
  const total = table.reduce((s, [, w]) => s + w, 0);
  let roll = state.rng() * total;
  let event = "stalemate";
  for (const [name, w] of table) {
    if ((roll -= w) <= 0) {
      event = name;
      break;
    }
  }
  const need = siegeDaysNeeded(state, army.county);
  const text: Record<string, string> = {
    desertion: "Defenders slip away over the walls",
    starvation: "Hunger grips the defenders",
    disease: "Sickness spreads behind the walls",
    breach: "The walls are breached",
  };
  if (event === "desertion") army.siege += 5 / need;
  if (event === "starvation") army.siegeSupplies = (army.siegeSupplies ?? 0) + 1;
  if (event === "disease") army.siegeSickness = (army.siegeSickness ?? 0) + 1;
  if (event === "breach") army.siegeWalls = (army.siegeWalls ?? 0) + 1;
  if (event !== "stalemate" && army.owner === state.playerId) {
    state.events.push({ tick: state.tick, kind: "info", text: `Siege of ${countyName(state, army.county)}: ${text[event]}.`, realm: army.owner });
  }
}

export function assaultBlocker(state: GameState, army: Army): string | null {
  if (army.state !== "siege") return "Only a besieging army can assault.";
  if (fortLevel(state, army.county) >= 2 && !(army.siegeWalls ?? 0)) return "The walls hold: bring siege engines to breach them, or starve the defenders out.";
  return null;
}

/** Men an assault would cost now: less the wider the breach and the further the siege. */
export function assaultCost(state: GameState, army: Army): number {
  const breach = (army.siegeWalls ?? 0) >= 2 ? 0.6 : 1;
  return Math.round(Math.max(garrison(state, army.county) * 4, army.size * 0.15) * (1 - army.siege * 0.5) * breach);
}

/** D-52: storm the county now at a heavy price. */
export function assault(state: GameState, army: Army): boolean {
  if (assaultBlocker(state, army)) return false;
  const cost = assaultCost(state, army);
  const before = army.size;
  applyLosses(state, army, Math.min(army.size - 1, cost));
  army.morale = Math.max(0.2, army.morale - 0.35);
  if (army.owner === state.playerId) {
    state.events.push({ tick: state.tick, kind: "attacked", text: `Assault on ${countyName(state, army.county)}: ${Math.round(before - army.size)} of our men fell on the walls.`, realm: army.owner });
  }
  if (army.size < MIN_ARMY) return false;
  captureCounty(state, army, "storms");
  resetSiege(army);
  army.state = "idle";
  return true;
}

function resetSiege(army: Army): void {
  army.siege = 0;
  army.siegeWalls = 0;
  army.siegeSupplies = 0;
  army.siegeSickness = 0;
  army.siegeNext = 0;
}

/** Half of `lost` people die, the rest reach the nearest unoccupied town of the same lord within 6 steps (or are lost too). */
function flee(state: GameState, from: number, lost: number): void {
  if (lost <= 0) return;
  addCountyPop(state, from, -lost);
  const owner = state.countyOwner[from]!;
  let frontier = [from];
  const seen = new Set(frontier);
  for (let d = 0; d < 6; d++) {
    const next: number[] = [];
    for (const c of frontier) for (const l of state.links[c]!) {
      if (l.sea || seen.has(l.to)) continue;
      seen.add(l.to);
      next.push(l.to);
      const k = state.counties[l.to]!;
      if (state.countyOwner[l.to] === owner && !k.occupier && k.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) {
        addCountyPop(state, l.to, lost / 2);
        k.moved = (k.moved ?? 0) + lost / 2;
        return;
      }
    }
    frontier = next;
  }
}

/** D-57: a finished siege occupies the county (or liberates our own); land changes hands only at peace. */
function captureCounty(state: GameState, army: Army, verb = "occupies"): void {
  const county = army.county;
  const data = state.counties[county]!;
  const attacker = state.realms[army.owner]!;
  if (sameRealm(state, state.countyOwner[county]!, army.owner) && !atWar(state, state.countyOwner[county]!, army.owner)) {
    const was = data.occupier ? state.realms[data.occupier]!.name : "the enemy";
    const by = data.occupier;
    data.occupier = 0;
    // v0.5: the holding's land comes back with it.
    let freed = 0;
    for (const c of holdingZone(state, county)) if (state.counties[c]!.occupier === by && by) {
      state.counties[c]!.occupier = 0;
      freed++;
    }
    if (army.owner === state.playerId) state.events.push({ tick: state.tick, kind: "conquest", text: `${countyName(state, county)} is liberated from ${was}${freed ? ` with ${freed} cells around it` : ""}.`, realm: army.owner });
    return;
  }
  const defenderId = state.countyOwner[county]!;
  const defender = state.realms[defenderId]!;
  data.occupier = army.owner;
  data.levies = 0;
  // v0.5: plunder burns the stores (devastation); of the people lost, half die and half flee to a free town of theirs.
  flee(state, county, data.population * OCCUPATION_LOSS);
  data.devastation = Math.max(data.devastation ?? 0, data.worked ? 0.8 : 0.5);
  // v0.5 (user): the land a town or castle holds falls with it — unless another castle still shields it.
  let around = 0;
  for (const c of holdingZone(state, county)) {
    const z = state.counties[c]!;
    if (z.occupier || castleCover(state, c) >= 0) continue;
    z.occupier = army.owner;
    z.levies = 0;
    flee(state, c, z.population * OCCUPATION_LOSS);
    z.devastation = Math.max(z.devastation ?? 0, z.worked ? 0.8 : 0.3); // burned fields
    around++;
  }
  defender.grudges[army.owner] = (defender.grudges[army.owner] ?? 0) + 80;
  if (defender.kind === "kingdom" && army.owner === state.playerId) defender.attitude = Math.max(-100, defender.attitude - 25);
  // Only the player's own fronts reach the feed; the war panels show the rest.
  if (army.owner === state.playerId || defenderId === state.playerId) state.events.push({
    tick: state.tick,
    kind: army.owner === state.playerId ? "conquest" : defenderId === state.playerId ? "attacked" : "info",
    text: `${attacker.name} ${verb} ${countyName(state, county)} from ${defender.name}${around ? `, and ${around} cells around it` : ""}.`,
    realm: army.owner,
    about: [defenderId],
  });
}

/** Share of the current leg an army covers today: its speed, the way, and the weather where it is heading (v0.3). */
export function dailyMarch(state: GameState, army: Army): number {
  const next = army.path[0];
  if (next === undefined) return 0;
  const link = linkBetween(state.links, army.county, next);
  const road = roadLevel(state, army.county, next);
  // v0.5.0: a pass shut by snow or a river in flood holds the army where it stands.
  const shut = crossingClosed(state, army.county, next, link, road);
  if (shut) {
    if (army.blocked !== shut && army.owner === state.playerId) {
      state.events.push({ tick: state.tick, kind: "info", text: shut === "pass" ? `Snow has closed the pass to ${countyName(state, next)}: your army waits for it to clear.` : `The river to ${countyName(state, next)} is in flood: your army waits on the bank.`, realm: army.owner });
    }
    army.blocked = shut;
    return 0;
  }
  army.blocked = undefined;
  const weather = marchWeather(state, next, road, !!link?.sea);
  return speedOf(state, army) / Math.max(0.5, marchDays(state, army.county, next)) / weather;
}

/** March speed relative to the 22 km/day baseline of linkDays: the slowest troop sets the pace (v0.4). */
export function speedOf(state: GameState, army: Army): number {
  const c = characterById(state, army.commander);
  let slowest = Infinity;
  for (const g of groupsOf(state, army)) slowest = Math.min(slowest, g.stats.speed);
  const pace = Number.isFinite(slowest) ? slowest / MARCH_KM_PER_DAY : 1;
  return pace * (c?.alive && c.trait === "Organizer" ? 1.25 : 1);
}

export function armiesTick(state: GameState): void {
  // Battles are fought hour by hour (step.ts → battlesTick), not here.

  for (const army of state.armies) {
    if (army.size <= 0 || army.battle || army.fleet) continue; // aboard a fleet: carried by navy.ts
    if (army.state === "gathering") {
      if (state.tick < army.readyTick) continue;
      army.state = army.path.length ? "moving" : "idle";
    }
    if (army.path.length) {
      const next = army.path[0]!;
      army.progress += dailyMarch(state, army);
      if (army.progress >= 1) {
        army.progress = 0;
        army.county = next;
        army.path.shift();
        army.siege = 0;
      }
      if (!army.path.length) {
        if (army.state === "routed") army.morale = Math.max(army.morale, 0.3);
        army.state = "idle";
      }
    }
    if (army.state === "routed") {
      if (!army.path.length) army.state = "idle"; // regrouped
      continue;
    }
    const owner = state.countyOwner[army.county]!;
    if (army.state === "idle" && owner === army.owner) army.morale = Math.min(1, army.morale + 0.01);

    // v0.4 siege (CK3): daily progress from men above the garrison and engines; events every 20 days.
    if (hostileHeld(state, army.owner, army.county) && !army.path.length) {
      if (army.state !== "siege") {
        resetSiege(army);
        army.siegeNext = state.tick + SIEGE_EVENT_DAYS;
      }
      army.state = "siege";
      army.siege += dailySiege(state, army).rate / siegeDaysNeeded(state, army.county);
      if (state.tick >= (army.siegeNext ?? 0) && !isRural(state, army.county) && castleCover(state, army.county) < 0) {
        army.siegeNext = state.tick + SIEGE_EVENT_DAYS;
        siegeEvent(state, army);
      }
      if (army.siege >= 1) {
        captureCounty(state, army);
        for (const a of state.armies) if (a.county === army.county && a.owner === army.owner) resetSiege(a);
        army.state = "idle";
      }
    } else if (army.state === "siege") {
      army.state = "idle";
      resetSiege(army);
    }
  }

  attritionTick(state);
  supplyTick(state);

  const gone = state.armies.filter((a) => a.size < 1 || !state.realms[a.owner]!.alive);
  for (const a of gone) releaseArmy(state, a);
  if (gone.length) state.armies = state.armies.filter((a) => !gone.includes(a));
  state.regiments = state.regiments.filter((r) => (r.size >= 5 || (r.recruits ?? 0) > 0) && state.realms[r.owner]!.alive);
}
