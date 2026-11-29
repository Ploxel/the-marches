// AI kingdoms (D-20, D-30): layered priorities, our own rules. Settle when
// rich, colonise open land with waves, and wage war with armies: defend
// threatened settlements first, then march on the nearest settlement of a
// grudge target or the weakest neighbour. Minor polities never attack.
import { borderingOwners, defenderDensity, launchAttack } from "./conquest";
import { UPKEEP_PER_MAN, maxTroops, settleBlocker, settlementCost } from "./economy";
import { armiesOf, availableLevies, disbandArmy, maxArmies, orderMove, raiseArmy } from "./armies";
import { buildBlocker, buyBlocker, buyRegiment, foundSettlement, regimentsOfRealm, startBuilding } from "./actions";
import { countiesOf, levyCap } from "./counties";
import { bestFreeCommander } from "./characters";
import { BUILDINGS, UNITS } from "./units";
import type { Army, BuildingId, GameState, Realm, RegimentType } from "./types";

export const BOT_THINK_INTERVAL = 6; // ticks (0.6 s)
const SAVE_SHARE_EXPAND = 0.18;
const EXPAND_RATIO = 0.3;
const WAR_LEVY_READY = 0.5; // raise for war once levy pools are this full
const WAR_LEVY_SHARE = 0.8;
const STANDING_LEVY_SHARE = 0.3;
const EMERGENCY_LEVY_SHARE = 1;
const MAX_UPKEEP_SHARE = 0.85; // of income, for voluntary spending
const THREAT_RANGE = 10;

function trySettle(state: GameState, realm: Realm): boolean {
  if (realm.gold < settlementCost(realm)) return false;
  const own: number[] = [];
  for (let i = 0; i < state.owner.length; i++) if (state.owner[i] === realm.id) own.push(i);
  for (let k = 0; k < 60 && own.length; k++) {
    const tile = own[Math.floor(state.rng() * own.length)]!;
    if (!settleBlocker(state, realm, tile)) return foundSettlement(state, realm, tile);
  }
  return false;
}

const AI_BUY_ORDER: RegimentType[] = ["spearmen", "archers", "heavyInfantry", "lightCavalry", "heavyCavalry", "spearmen", "archers"];
const AI_BUILD_ORDER: BuildingId[] = ["market", "barracks", "farms", "walls", "stables"];

/** D-47: spend gold — new counties first, then men-at-arms, then buildings. */
function invest(state: GameState, realm: Realm): void {
  const reserve = 150;
  if (trySettle(state, realm)) return;
  const owned = regimentsOfRealm(state, realm.id).length;
  const next = AI_BUY_ORDER[owned % AI_BUY_ORDER.length]!;
  const affordableUpkeep = realm.upkeep + UNITS[next].upkeep <= realm.income * MAX_UPKEEP_SHARE;
  if (affordableUpkeep && realm.gold > UNITS[next].cost + reserve && !buyBlocker(state, realm, next)) {
    buyRegiment(state, realm, next);
    return;
  }
  for (const county of countiesOf(state, realm.id)) {
    for (const b of AI_BUILD_ORDER) {
      if (realm.gold > BUILDINGS[b].cost + reserve && !buildBlocker(state, realm, county.tile, b)) {
        startBuilding(state, realm, county.tile, b);
        return;
      }
    }
  }
}

function homeRegimentIds(state: GameState, realmId: number): number[] {
  return state.regiments.filter((r) => r.owner === realmId && !r.army).map((r) => r.id);
}

/** Minor polities: call up every levy when invaded, chase the invader, stand down after. */
function minorDefend(state: GameState, realm: Realm): void {
  const invader = state.armies.find((e) => e.owner !== realm.id && e.state !== "routed" && state.owner[e.tile] === realm.id);
  const mine = armiesOf(state, realm.id);
  if (invader && !mine.length && realm.settlements[0] !== undefined) {
    raiseArmy(state, realm.id, realm.settlements[0], { levyShare: 1, regiments: [], commander: bestFreeCommander(state, realm.id), emergency: true });
    return;
  }
  for (const army of mine) {
    if (army.state === "routed" || army.state === "battle" || army.state === "gathering") continue;
    if (invader) {
      if (army.state === "idle") orderMove(state, army, invader.tile);
    } else if (army.state === "idle") {
      if (!disbandArmy(state, army) && realm.settlements[0] !== undefined) orderMove(state, army, realm.settlements[0]);
    }
  }
}

function dist(state: GameState, a: number, b: number): number {
  const w = state.map.width;
  return Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));
}

function pickWarTarget(state: GameState, realm: Realm, borders: Map<number, number>): number {
  let worst = 0;
  let worstGrudge = 20;
  for (const [k, v] of Object.entries(realm.grudges)) {
    const id = +k;
    if (v > worstGrudge && borders.has(id) && state.realms[id]?.alive) {
      worst = id;
      worstGrudge = v;
    }
  }
  if (worst) return worst;
  const myDensity = defenderDensity(realm);
  let best = 0;
  let bestScore = 1.1;
  for (const [id] of borders) {
    if (id === 0) continue;
    const other = state.realms[id]!;
    if (!other.alive || !other.settlements.length) continue;
    let score = myDensity / Math.max(defenderDensity(other), 0.5);
    if (other.kind === "minor") score *= 1.4;
    if (id === state.playerId) score *= 1 + Math.max(0, -realm.attitude) / 100 - Math.max(0, realm.attitude) / 250;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function commandArmies(state: GameState, realm: Realm, target: number): void {
  const mine = armiesOf(state, realm.id).filter((a) => a.state !== "routed" && a.state !== "battle");
  if (!mine.length) return;

  // Defend: enemy armies near our settlements draw the closest free army.
  const threats: Army[] = state.armies.filter(
    (e) =>
      e.owner !== realm.id &&
      e.state !== "routed" &&
      realm.settlements.some((s) => dist(state, s, e.tile) <= THREAT_RANGE),
  );
  const free = mine.filter((a) => a.state !== "siege");
  for (const threat of threats) {
    if (!free.length) break;
    free.sort((a, b) => dist(state, a.tile, threat.tile) - dist(state, b.tile, threat.tile));
    const army = free.shift()!;
    if (army.size > threat.size * 0.6) orderMove(state, army, threat.tile);
  }

  // Attack: idle armies march on the target's nearest settlement.
  for (const army of free) {
    if (army.state !== "idle") continue;
    if (target) {
      const goals = state.realms[target]!.settlements;
      const goal = [...goals].sort((a, b) => dist(state, army.tile, a) - dist(state, army.tile, b))[0];
      if (goal !== undefined) orderMove(state, army, goal);
    } else if (state.owner[army.tile] !== realm.id && realm.settlements[0] !== undefined) {
      orderMove(state, army, realm.settlements[0]);
    }
  }
}

function nearestSettlementTo(state: GameState, realm: Realm, tile: number): number | undefined {
  return [...realm.settlements].sort((a, b) => dist(state, a, tile) - dist(state, b, tile))[0];
}

/** D-35, D-47: CK3-style call-ups from county levies plus home regiments. */
function mobilise(state: GameState, realm: Realm, target: number): void {
  if (!realm.settlements.length) return;
  const count = armiesOf(state, realm.id).length;
  const levies = availableLevies(state, realm.id);
  const levyCapTotal = countiesOf(state, realm.id).reduce((s, c) => s + levyCap(state, c), 0);
  const regiments = homeRegimentIds(state, realm.id);
  const commander = bestFreeCommander(state, realm.id);

  // Emergency: an enemy army stands on our land — call up everything.
  const invader = state.armies.find(
    (e) => e.owner !== realm.id && e.state !== "routed" && state.owner[e.tile] === realm.id,
  );
  if (invader && count < maxArmies(realm) + 1 && levies + regiments.length * 100 > 150) {
    const at = nearestSettlementTo(state, realm, invader.tile)!;
    raiseArmy(state, realm.id, at, { levyShare: EMERGENCY_LEVY_SHARE, regiments, commander, emergency: true });
    return;
  }

  if (count >= maxArmies(realm)) return;
  const affordable = (share: number) =>
    realm.upkeep + levies * share * UPKEEP_PER_MAN <= Math.max(realm.income, 1) * MAX_UPKEEP_SHARE || realm.gold > 300;
  const wantsWar = target && levies > levyCapTotal * WAR_LEVY_READY && affordable(WAR_LEVY_SHARE);
  // A standing army from the first months on, even while colonising.
  const wantsStanding = count === 0 && state.tick > 120 && (regiments.length > 0 || levies > 300) && affordable(STANDING_LEVY_SHARE);
  if (!wantsWar && !wantsStanding) return;
  const goal = target ? (state.realms[target]!.settlements[0] ?? realm.settlements[0]!) : realm.settlements[0]!;
  raiseArmy(state, realm.id, nearestSettlementTo(state, realm, goal)!, {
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

  const cap = maxTroops(realm, state);
  const borders = borderingOwners(state, realm.id);
  const target = pickWarTarget(state, realm, borders);

  mobilise(state, realm, target);

  commandArmies(state, realm, target);

  // Colonise open land with waves.
  const expanding = state.attacks.some((a) => a.attacker === realm.id);
  if (!expanding && borders.has(0) && realm.troops > cap * SAVE_SHARE_EXPAND) {
    launchAttack(state, realm.id, 0, Math.floor(realm.troops * EXPAND_RATIO));
  }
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
