// AI (D-20, D-30, D-47, Phase 01.35): kingdoms colonise unclaimed counties,
// invest (regiments, buildings), and wage war with armies on the county
// graph — defend first, then march on the nearest county of a grudge target
// or the weakest neighbour. Minor polities only defend.
import { UPKEEP_PER_MAN, maxTroops } from "./economy";
import { armiesOf, assault, assaultBlocker, availableLevies, disbandArmy, garrison, maxArmies, mergeArmies, orderMove, raiseArmy } from "./armies";
import { bestHoldingCell, buildBlocker, buyBlocker, buyRegiment, foundHolding, holdingBlocker, holdingCost, regimentsOfRealm, startBuilding } from "./actions";
import { countiesOf, levyCap } from "./counties";
import { bestFreeCommander } from "./characters";
import { borderingRealms, claimBlocker, claimCost, countiesOfRealm, countyDistance, startClaim } from "./territory";
import { BUILDINGS, UNITS } from "./units";
import type { Army, BuildingId, GameState, Realm, RegimentType } from "./types";

export const BOT_THINK_INTERVAL = 6; // days
const WAR_LEVY_READY = 0.5;
const WAR_LEVY_SHARE = 0.8;
const STANDING_LEVY_SHARE = 0.3;
const EMERGENCY_LEVY_SHARE = 1;
const MAX_UPKEEP_SHARE = 0.85;
const THREAT_RANGE = 90; // px (~360 km)
const PLAYER_GRACE_DAYS = 730;

const AI_BUY_ORDER: RegimentType[] = ["spearmen", "archers", "heavyInfantry", "lightCavalry", "heavyCavalry", "spearmen", "archers"];
const AI_BUILD_ORDER: BuildingId[] = ["market", "barracks", "farms", "walls", "stables"];

function homeRegimentIds(state: GameState, realmId: number): number[] {
  return state.regiments.filter((r) => r.owner === realmId && !r.army).map((r) => r.id);
}

/** Settle the most fertile unclaimed county next to us. */
function tryClaim(state: GameState, realm: Realm): boolean {
  if (realm.gold < claimCost(realm)) return false;
  let best = -1;
  let bestScore = -Infinity;
  for (const own of countiesOfRealm(state, realm.id)) {
    for (const nb of state.geo.counties[own]!.neighbors) {
      if (claimBlocker(state, realm, nb)) continue;
      const g = state.geo.counties[nb]!;
      const score = g.fertility + state.counties[nb]!.development * 2 + state.rng() * 5;
      if (score > bestScore) {
        bestScore = score;
        best = nb;
      }
    }
  }
  return best >= 0 && startClaim(state, realm, best);
}

/** Found a settlement in the most developed rural county, at its best spot. */
function tryFoundHolding(state: GameState, realm: Realm, reserve: number): boolean {
  if (realm.gold < holdingCost(state, realm) + reserve) return false;
  const rural = countiesOf(state, realm.id)
    .filter((c) => c.holdings.length === 0)
    .sort((a, b) => b.development - a.development);
  for (const c of rural.slice(0, 4)) {
    const cell = bestHoldingCell(state, c.id);
    if (cell >= 0 && !holdingBlocker(state, realm, c.id, cell)) {
      return foundHolding(state, realm, c.id, cell, state.rng() < 0.55 ? "castle" : state.rng() < 0.7 ? "city" : "temple");
    }
  }
  return false;
}

/** D-47: spend gold — new counties first, then men-at-arms, then buildings. */
function invest(state: GameState, realm: Realm): void {
  const reserve = 120;
  if (tryClaim(state, realm)) return;
  if (tryFoundHolding(state, realm, reserve)) return;
  const owned = regimentsOfRealm(state, realm.id).length;
  const next = AI_BUY_ORDER[owned % AI_BUY_ORDER.length]!;
  const affordableUpkeep = realm.upkeep + UNITS[next].upkeep <= realm.income * MAX_UPKEEP_SHARE;
  if (affordableUpkeep && realm.gold > UNITS[next].cost + reserve + claimCost(realm) && !buyBlocker(state, realm, next)) {
    buyRegiment(state, realm, next);
    return;
  }
  for (const county of countiesOf(state, realm.id)) {
    for (const b of AI_BUILD_ORDER) {
      if (realm.gold > BUILDINGS[b].cost + reserve + claimCost(realm) && !buildBlocker(state, realm, county.id, b)) {
        startBuilding(state, realm, county.id, b);
        return;
      }
    }
  }
}

/** Minor polities: call up every levy when invaded, chase the invader, stand down after. */
function minorDefend(state: GameState, realm: Realm): void {
  const invader = state.armies.find((e) => e.owner !== realm.id && e.state !== "routed" && state.countyOwner[e.county] === realm.id);
  const mine = armiesOf(state, realm.id);
  if (invader && !mine.length && realm.capital >= 0) {
    raiseArmy(state, realm.id, realm.capital, { levyShare: 1, regiments: [], commander: bestFreeCommander(state, realm.id), emergency: true });
    return;
  }
  for (const army of mine) {
    if (army.state !== "idle") continue;
    if (invader) orderMove(state, army, invader.county);
    else if (!disbandArmy(state, army) && realm.capital >= 0) orderMove(state, army, realm.capital);
  }
}

function pickWarTarget(state: GameState, realm: Realm, borders: Map<number, number>): number {
  let worst = 0;
  let worstGrudge = 20;
  for (const [k, v] of Object.entries(realm.grudges)) {
    const id = +k;
    if (v > worstGrudge && borders.has(id) && state.realms[id]?.alive && !(id === state.playerId && state.tick < PLAYER_GRACE_DAYS)) {
      worst = id;
      worstGrudge = v;
    }
  }
  if (worst) return worst;
  const myStrength = realm.troops + availableLevies(state, realm.id);
  let best = 0;
  let bestScore = 1.1;
  for (const [id] of borders) {
    if (id === 0) continue;
    // A newly founded player realm gets two years of grace.
    if (id === state.playerId && state.tick < PLAYER_GRACE_DAYS) continue;
    const other = state.realms[id]!;
    if (!other.alive) continue;
    let score = myStrength / Math.max(other.troops * 0.3 + availableLevies(state, id), 100);
    if (other.kind === "minor") score *= 1.4;
    if (id === state.playerId) score *= 1 + Math.max(0, -realm.attitude) / 100 - Math.max(0, realm.attitude) / 250;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function nearestCountyOf(state: GameState, realmId: number, from: number): number {
  let best = -1;
  let bestD = Infinity;
  for (const c of countiesOfRealm(state, realmId)) {
    const d = countyDistance(state, c, from);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function commandArmies(state: GameState, realm: Realm, target: number): void {
  // D-54: merge idle armies standing together; storm sieges when overwhelming.
  for (const a of armiesOf(state, realm.id)) {
    if (a.state === "siege" && !assaultBlocker(state, a) && a.siege >= 0.5 && a.size >= garrison(state, a.county) * 5) assault(state, a);
  }
  const idle = armiesOf(state, realm.id).filter((a) => a.state === "idle" && !a.battle);
  for (let i = 0; i < idle.length; i++) {
    for (let j = i + 1; j < idle.length; j++) {
      if (idle[i]!.county === idle[j]!.county && state.armies.includes(idle[j]!) && state.armies.includes(idle[i]!)) mergeArmies(state, idle[j]!, idle[i]!);
    }
  }
  const mine = armiesOf(state, realm.id).filter((a) => a.state !== "routed" && a.state !== "battle" && a.state !== "gathering");
  if (!mine.length) return;
  const own = countiesOfRealm(state, realm.id);
  const threats: Army[] = state.armies.filter(
    (e) => e.owner !== realm.id && e.state !== "routed" && own.some((c) => countyDistance(state, c, e.county) <= THREAT_RANGE),
  );
  const free = mine.filter((a) => a.state !== "siege");
  for (const threat of threats) {
    if (!free.length) break;
    free.sort((a, b) => countyDistance(state, a.county, threat.county) - countyDistance(state, b.county, threat.county));
    const army = free.shift()!;
    if (army.size > threat.size * 0.6) orderMove(state, army, threat.county);
  }
  for (const army of free) {
    if (army.state !== "idle") continue;
    if (target) {
      const goal = nearestCountyOf(state, target, army.county);
      if (goal >= 0) orderMove(state, army, goal);
    } else if (state.countyOwner[army.county] !== realm.id && realm.capital >= 0) {
      orderMove(state, army, realm.capital);
    }
  }
}

/** D-35, D-47: CK3-style call-ups from county levies plus home regiments. */
function mobilise(state: GameState, realm: Realm, target: number): void {
  if (realm.capital < 0) return;
  const count = armiesOf(state, realm.id).length;
  const levies = availableLevies(state, realm.id);
  const levyCapTotal = countiesOf(state, realm.id).reduce((s, c) => s + levyCap(state, c), 0);
  const regiments = homeRegimentIds(state, realm.id);
  const commander = bestFreeCommander(state, realm.id);
  const invader = state.armies.find((e) => e.owner !== realm.id && e.state !== "routed" && state.countyOwner[e.county] === realm.id);
  if (invader && count < maxArmies(realm) + 1 && levies + regiments.length * 100 > 150) {
    const at = nearestCountyOf(state, realm.id, invader.county);
    raiseArmy(state, realm.id, at, { levyShare: EMERGENCY_LEVY_SHARE, regiments, commander, emergency: true });
    return;
  }
  if (count >= maxArmies(realm)) return;
  const affordable = (share: number) =>
    realm.upkeep + levies * share * UPKEEP_PER_MAN <= Math.max(realm.income, 1) * MAX_UPKEEP_SHARE || realm.gold > 300;
  const wantsWar = target && levies > levyCapTotal * WAR_LEVY_READY && affordable(WAR_LEVY_SHARE);
  const wantsStanding = count === 0 && state.tick > 120 && (regiments.length > 0 || levies > 300) && affordable(STANDING_LEVY_SHARE);
  if (!wantsWar && !wantsStanding) return;
  const rally = target ? nearestCountyOf(state, realm.id, state.realms[target]!.capital >= 0 ? state.realms[target]!.capital : realm.capital) : realm.capital;
  raiseArmy(state, realm.id, rally >= 0 ? rally : realm.capital, {
    levyShare: wantsWar ? WAR_LEVY_SHARE : STANDING_LEVY_SHARE,
    regiments,
    commander,
  });
}

export function botThink(state: GameState, realm: Realm): void {
  for (const k of Object.keys(realm.grudges)) {
    const v = realm.grudges[+k]! * 0.92;
    if (v < 5) delete realm.grudges[+k];
    else realm.grudges[+k] = v;
  }
  realm.attitude = Math.min(60, realm.attitude + 1);
  invest(state, realm);
  const borders = borderingRealms(state, realm.id);
  const target = maxTroops(realm, state) > 0 ? pickWarTarget(state, realm, borders) : 0;
  mobilise(state, realm, target);
  commandArmies(state, realm, target);
}

export function botsTick(state: GameState): void {
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.id === state.playerId || realm.id === 0) continue;
    if (state.tick < realm.nextThinkTick) continue;
    realm.nextThinkTick = state.tick + BOT_THINK_INTERVAL;
    if (realm.kind === "kingdom") botThink(state, realm);
    else if (realm.kind === "minor") minorDefend(state, realm);
  }
}
