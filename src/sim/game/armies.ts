// Armies on the county graph (D-22..D-27, D-42..D-46, Phase 01.35). Raised
// from county levies plus men-at-arms under a commander at a rally county,
// they gather for a few days, march county to county (A* over the county
// graph, ~20 km/day scaled by terrain), fight typed battles when hostile
// armies share a county, and besiege a county to take it.
import { Terrain } from "../world/terrain";
import { MinHeap } from "./heap";
import { treasuryCombatFactor } from "./economy";
import { countiesOf, countyName, onCountyCaptured } from "./counties";
import { characterById, commanderFate } from "./characters";
import { applyGroupLoss, applyLosses, groupsOf, recountArmy, regimentsOf, type Group } from "./armyUnits";
import { HOLDINGS } from "./units";
import { countiesOfRealm, countyDistance, eliminate, setCountyOwner } from "./territory";
import type { Army, GameState, Realm } from "./types";

const MARCH_KM_PER_DAY = 22;
const MOVE_COST: Record<number, number> = {
  [Terrain.Sand]: 1.2,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.4,
  [Terrain.Hills]: 1.8,
  [Terrain.Mountains]: 2.8,
};
const TERRAIN_ADVANTAGE: Record<number, number> = {
  [Terrain.Forest]: 3,
  [Terrain.Hills]: 5,
  [Terrain.Mountains]: 8,
};
const ADVANTAGE_STEP = 0.03;
const CASUALTY_K = 0.014;
const ROUT_MORALE = 0.25;
const MIN_ARMY = 12;
const SIEGE_BASE_DAYS = 30;
const SIEGE_MAX_DAYS = 240;

export function maxArmies(realm: Realm): number {
  return Math.min(8, 1 + Math.floor(realm.counties / 8));
}

/** Terrain of a county's seat (its defining ground). */
export function countyTerrain(state: GameState, county: number): number {
  return state.world.terrain[state.geo.counties[county]!.seat]!;
}

/** Days to march from county a into neighbouring county b. */
export function marchDays(state: GameState, a: number, b: number): number {
  const km = countyDistance(state, a, b) * state.world.kmPerTile;
  return (km / MARCH_KM_PER_DAY) * (MOVE_COST[countyTerrain(state, b)] ?? 1);
}

/** A* over the county graph (land only; no fleets yet). */
export function findPath(state: GameState, from: number, to: number): number[] | null {
  if (from === to) return [];
  const n = state.geo.count;
  const g = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const open = new MinHeap();
  const target = state.geo.counties[to]!;
  const h = (c: number) => {
    const g2 = state.geo.counties[c]!;
    return (Math.hypot(g2.x - target.x, g2.y - target.y) * state.world.kmPerTile) / MARCH_KM_PER_DAY;
  };
  g[from] = 0;
  open.push(h(from), from);
  while (open.size) {
    const cur = open.pop()!;
    if (cur === to) break;
    for (const nb of state.geo.counties[cur]!.neighbors) {
      const cost = g[cur]! + marchDays(state, cur, nb);
      if (cost < g[nb]!) {
        g[nb] = cost;
        came[nb] = cur;
        open.push(cost + h(nb), nb);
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

export function availableLevies(state: GameState, realmId: number): number {
  let n = 0;
  for (const c of countiesOf(state, realmId)) n += c.levies;
  return n;
}

export interface RaiseOptions {
  levyShare: number;
  regiments: number[];
  commander: number;
  emergency?: boolean;
}

/** D-42, D-46: gather levies from every county and chosen regiments at a rally county. */
export function raiseArmy(state: GameState, realmId: number, rally: number, opts: RaiseOptions): Army | null {
  const realm = state.realms[realmId]!;
  if (!realm.alive || state.countyOwner[rally] !== realmId) return null;
  if (armiesOf(state, realmId).length >= maxArmies(realm) + (opts.emergency ? 1 : 0)) return null;
  const share = Math.min(1, Math.max(0, opts.levyShare));
  const regs = state.regiments.filter((r) => r.owner === realmId && !r.army && r.size >= 1 && opts.regiments.includes(r.id));
  let levies = 0;
  const levyFrom: Record<number, number> = {};
  let farthest = 0;
  for (const c of countiesOf(state, realmId)) {
    const n = Math.floor(c.levies * share);
    if (n <= 0) continue;
    levyFrom[c.id] = n;
    levies += n;
    farthest = Math.max(farthest, countyDistance(state, c.id, rally));
  }
  const men = levies + regs.reduce((s, r) => s + r.size, 0);
  if (men < MIN_ARMY * 2) return null;
  for (const [id, n] of Object.entries(levyFrom)) state.counties[+id]!.levies -= n;
  const commander = characterById(state, opts.commander);
  const gatherDays = Math.min(20, 3 + Math.ceil((farthest * state.world.kmPerTile) / (MARCH_KM_PER_DAY * 2)));
  const army: Army = {
    id: state.nextArmyId++,
    owner: realmId,
    county: rally,
    progress: 0,
    path: [],
    size: men,
    levies,
    levyFrom,
    regiments: regs.map((r) => r.id),
    commander: commander && commander.alive && commander.realm === realmId && !commander.army ? commander.id : 0,
    morale: 1,
    state: "gathering",
    readyTick: state.tick + gatherDays,
    siege: 0,
    foe: 0,
  };
  for (const r of regs) r.army = army.id;
  if (army.commander) characterById(state, army.commander)!.army = army.id;
  state.armies.push(army);
  return army;
}

export function orderMove(state: GameState, army: Army, county: number): boolean {
  if (army.state === "routed") return false;
  const path = findPath(state, army.county, county);
  if (!path) return false;
  army.path = path;
  army.progress = 0;
  army.siege = 0;
  if (army.state !== "battle" && army.state !== "gathering") army.state = path.length ? "moving" : "idle";
  return true;
}

function releaseArmy(state: GameState, army: Army): void {
  for (const r of regimentsOf(state, army)) r.army = 0;
  const c = characterById(state, army.commander);
  if (c && c.army === army.id) c.army = 0;
}

export function disbandArmy(state: GameState, army: Army): boolean {
  if (state.countyOwner[army.county] !== army.owner || army.state === "battle") return false;
  for (const [id, n] of Object.entries(army.levyFrom)) {
    if (state.countyOwner[+id] === army.owner) state.counties[+id]!.levies += n;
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

function rout(state: GameState, army: Army): void {
  army.state = "routed";
  army.foe = 0;
  army.siege = 0;
  const home = nearestOwnCounty(state, army);
  army.path = home >= 0 ? findPath(state, army.county, home) ?? [] : [];
  army.progress = 0;
  if (!army.path.length && state.countyOwner[army.county] !== army.owner) applyLosses(state, army, army.size);
}

function traitOf(state: GameState, a: Army): string | undefined {
  const c = characterById(state, a.commander);
  return c?.alive ? c.trait : undefined;
}

/** D-45: advantage points from terrain, commander and traits. */
export function advantage(state: GameState, a: Army): number {
  const t = countyTerrain(state, a.county);
  let adv = TERRAIN_ADVANTAGE[t] ?? 0;
  const c = characterById(state, a.commander);
  if (c?.alive) {
    adv += c.martial;
    if (c.trait === "Hill Fighter" && (t === Terrain.Hills || t === Terrain.Mountains)) adv += 6;
    if (c.trait === "Forest Fighter" && t === Terrain.Forest) adv += 6;
  }
  return adv;
}

function counterMod(group: Group, enemy: Group[]): number {
  let countering = 0;
  for (const g of enemy) if (g.stats.counters.includes(group.type as never)) countering += g.men;
  if (!countering) return 1;
  return 1 - 0.5 * Math.min(1, countering / Math.max(group.men, 1));
}

function damageOf(state: GameState, a: Army, groups: Group[], enemy: Group[], advDiff: number): number {
  let dmg = 0;
  for (const g of groups) dmg += g.men * g.stats.damage * counterMod(g, enemy);
  const trait = traitOf(state, a);
  const traitMul = trait === "Aggressive" ? 1.15 : trait === "Cautious" ? 0.9 : 1;
  return dmg * (1 + ADVANTAGE_STEP * Math.max(0, advDiff)) * traitMul * treasuryCombatFactor(state.realms[a.owner]!) *
    (0.5 + a.morale * 0.5) * (0.85 + state.rng() * 0.3);
}

function absorb(state: GameState, target: Army, groups: Group[], damage: number): number {
  const total = groups.reduce((s, g) => s + g.men, 0);
  if (!total) return 0;
  const trait = traitOf(state, target);
  const lossMul = trait === "Aggressive" ? 1.15 : trait === "Cautious" ? 0.8 : 1;
  let lost = 0;
  for (const g of groups) {
    const men = Math.min(g.men, ((damage * (g.men / total) * CASUALTY_K) / g.stats.toughness) * lossMul);
    applyGroupLoss(state, target, g, men);
    lost += men;
  }
  recountArmy(state, target);
  return lost;
}

function pursuitLosses(state: GameState, winner: Army, loser: Army): void {
  let pursuit = 0;
  for (const g of groupsOf(state, winner)) pursuit += g.men * g.stats.pursuit;
  applyLosses(state, loser, Math.min(loser.size * 0.4, loser.size * 0.08 + pursuit * 0.01));
}

function fightBattles(state: GameState): void {
  const fighters = state.armies.filter((a) => a.state !== "routed" && a.size > 0);
  for (const a of fighters) {
    if (a.state === "battle") continue;
    for (const b of fighters) {
      if (a === b || a.owner === b.owner || a.county !== b.county) continue;
      a.state = "battle";
      a.foe = b.id;
      if (b.state !== "battle") {
        b.state = "battle";
        b.foe = a.id;
      }
      break;
    }
  }
  const done = new Set<number>();
  for (const a of fighters) {
    if (a.state !== "battle" || done.has(a.id)) continue;
    const b = state.armies.find((x) => x.id === a.foe);
    if (!b || b.size <= 0 || b.state === "routed" || b.county !== a.county) {
      a.state = a.path.length ? "moving" : "idle";
      a.foe = 0;
      continue;
    }
    done.add(a.id);
    done.add(b.id);
    const ga = groupsOf(state, a);
    const gb = groupsOf(state, b);
    const diff = advantage(state, a) - advantage(state, b);
    const dmgA = damageOf(state, a, ga, gb, diff);
    const dmgB = damageOf(state, b, gb, ga, -diff);
    const sizeA = a.size;
    const sizeB = b.size;
    const lostA = absorb(state, a, ga, dmgB);
    const lostB = absorb(state, b, gb, dmgA);
    a.morale = Math.max(0, a.morale - (lostA / Math.max(sizeA, 1)) * 2.2);
    b.morale = Math.max(0, b.morale - (lostB / Math.max(sizeB, 1)) * 2.2);
    for (const [loser, winner] of [[a, b], [b, a]] as const) {
      if (loser.size < MIN_ARMY || loser.morale < ROUT_MORALE) {
        pursuitLosses(state, winner, loser);
        const destroyed = loser.size < MIN_ARMY;
        const fate = commanderFate(state, loser.commander, destroyed);
        if (fate) loser.commander = 0;
        if (destroyed) applyLosses(state, loser, loser.size);
        else rout(state, loser);
        winner.state = winner.path.length ? "moving" : "idle";
        winner.foe = 0;
        winner.morale = Math.min(1, winner.morale + 0.1);
        const victim = state.realms[loser.owner]!;
        victim.grudges[winner.owner] = (victim.grudges[winner.owner] ?? 0) + 50;
        if (loser.owner === state.playerId || winner.owner === state.playerId) {
          const won = winner.owner === state.playerId;
          const other = state.realms[won ? loser.owner : winner.owner]!;
          state.events.push({
            tick: state.tick,
            kind: won ? "conquest" : "attacked",
            text: (won
              ? `Victory at ${countyName(state, winner.county)}! ${other.name}'s army ${destroyed ? "is destroyed" : "flees"}.`
              : `Defeat at ${countyName(state, loser.county)} — our army ${destroyed ? "is destroyed" : "flees"} before ${other.name}.`) + (fate ? ` ${fate}` : ""),
            realm: other.id,
          });
        }
        break;
      }
    }
  }
}

export function siegeDaysNeeded(state: GameState, county: number): number {
  const defender = state.realms[state.countyOwner[county]!];
  if (!defender) return SIEGE_BASE_DAYS;
  const data = state.counties[county]!;
  const capital = defender.capital === county ? 1.5 : 1;
  const walls = data.buildings.includes("walls") ? 1.6 : 1;
  const garrison = 1 + data.development / 50;
  return Math.min(SIEGE_MAX_DAYS, SIEGE_BASE_DAYS * garrison * capital * HOLDINGS[data.kind].defence * walls);
}

export function siegeProgress(state: GameState, army: Army): number {
  if (army.state !== "siege") return 0;
  return army.siege / siegeDaysNeeded(state, army.county);
}

/** D-27: a finished siege takes the county. */
function captureCounty(state: GameState, army: Army): void {
  const county = army.county;
  const defenderId = state.countyOwner[county]!;
  const defender = state.realms[defenderId]!;
  const attacker = state.realms[army.owner]!;
  setCountyOwner(state, county, army.owner);
  onCountyCaptured(state.counties[county]!);
  defender.troops *= 0.92;
  defender.grudges[army.owner] = (defender.grudges[army.owner] ?? 0) + 80;
  if (defender.kind === "kingdom" && army.owner === state.playerId) defender.attitude = Math.max(-100, defender.attitude - 25);
  state.events.push({
    tick: state.tick,
    kind: army.owner === state.playerId ? "conquest" : defenderId === state.playerId ? "attacked" : "info",
    text: `${attacker.name} takes ${countyName(state, county)} from ${defender.name}.`,
    realm: army.owner,
  });
  if (defender.counties === 0 && defender.alive) eliminate(state, defender, army.owner);
}

function speedOf(state: GameState, army: Army): number {
  return traitOf(state, army) === "Organizer" ? 1.25 : 1;
}

export function armiesTick(state: GameState): void {
  fightBattles(state);

  for (const army of state.armies) {
    if (army.size <= 0 || army.state === "battle") continue;
    if (army.state === "gathering") {
      if (state.tick < army.readyTick) continue;
      army.state = army.path.length ? "moving" : "idle";
    }

    if (army.path.length) {
      const next = army.path[0]!;
      army.progress += speedOf(state, army) / Math.max(0.5, marchDays(state, army.county, next));
      if (army.progress >= 1) {
        army.progress = 0;
        army.county = next;
        army.path.shift();
      }
      if (!army.path.length) {
        if (army.state === "routed") army.morale = Math.max(army.morale, 0.3);
        army.state = "idle";
      }
    }
    if (army.state === "routed") continue;

    const owner = state.countyOwner[army.county]!;
    if (army.state === "idle" && owner === army.owner) army.morale = Math.min(1, army.morale + 0.01);

    // Siege a hostile county we stand in (unclaimed land must be settled, not sieged).
    if (owner && owner !== army.owner && !army.path.length) {
      army.state = "siege";
      army.siege++;
      if (army.siege >= siegeDaysNeeded(state, army.county)) {
        captureCounty(state, army);
        army.siege = 0;
        army.state = "idle";
      }
    } else if (army.state === "siege") {
      army.state = "idle";
      army.siege = 0;
    }
  }

  const gone = state.armies.filter((a) => a.size < 1 || !state.realms[a.owner]!.alive);
  for (const a of gone) releaseArmy(state, a);
  if (gone.length) state.armies = state.armies.filter((a) => !gone.includes(a));
  state.regiments = state.regiments.filter((r) => r.size >= 5 && state.realms[r.owner]!.alive);
}
