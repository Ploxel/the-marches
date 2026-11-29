// AI kingdoms (D-20, D-30): layered priorities, our own rules. Settle when
// rich, colonise open land with waves, and wage war with armies: defend
// threatened settlements first, then march on the nearest settlement of a
// grudge target or the weakest neighbour. Minor polities never attack.
import { borderingOwners, defenderDensity, launchAttack } from "./conquest";
import { UPKEEP_PER_MAN, maxTroops, settleBlocker, settlementCost } from "./economy";
import { armiesOf, maxArmies, orderMove, raiseArmy } from "./armies";
import type { Army, GameState, Realm } from "./types";

export const BOT_THINK_INTERVAL = 6; // ticks (0.6 s)
const SAVE_SHARE_EXPAND = 0.18;
const EXPAND_RATIO = 0.3;
const RAISE_SHARE = 0.35;
const RAISE_RATIO = 0.4;
const STANDING_SHARE = 0.5; // peacetime: keep one army once this full
const MAX_UPKEEP_SHARE = 0.85; // of income, for voluntary raises
const EMERGENCY_RATIO = 0.6;
const THREAT_RANGE = 10;

function trySettle(state: GameState, realm: Realm): void {
  if (realm.gold < settlementCost(realm)) return;
  const own: number[] = [];
  for (let i = 0; i < state.owner.length; i++) if (state.owner[i] === realm.id) own.push(i);
  for (let k = 0; k < 60 && own.length; k++) {
    const tile = own[Math.floor(state.rng() * own.length)]!;
    if (!settleBlocker(state, realm, tile)) {
      realm.gold -= settlementCost(realm);
      realm.settlements.push(tile);
      return;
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

/** D-35: raise readily when affordable; levy in an emergency regardless. */
function mobilise(state: GameState, realm: Realm, target: number, cap: number): void {
  if (!realm.settlements.length) return;
  const count = armiesOf(state, realm.id).length;

  // Emergency levy: an enemy army stands on our land.
  const invader = state.armies.find(
    (e) => e.owner !== realm.id && e.state !== "routed" && state.owner[e.tile] === realm.id,
  );
  if (invader && count < maxArmies(realm) + 1 && realm.troops > 200) {
    const at = nearestSettlementTo(state, realm, invader.tile)!;
    raiseArmy(state, realm.id, at, realm.troops * EMERGENCY_RATIO, true);
    return;
  }

  if (count >= maxArmies(realm)) return;
  const men = realm.troops * (target ? RAISE_RATIO : 0.3);
  const affordable = realm.upkeep + men * UPKEEP_PER_MAN <= Math.max(realm.income, 1) * MAX_UPKEEP_SHARE || realm.gold > 300;
  if (!affordable) return;
  const wantsWar = target && realm.troops > cap * RAISE_SHARE;
  // A standing army from the first year on, even while colonising.
  const wantsStanding = count === 0 && (realm.troops > cap * STANDING_SHARE || (state.tick > 120 && realm.troops > cap * 0.25));
  if (!wantsWar && !wantsStanding) return;
  const goal = target ? (state.realms[target]!.settlements[0] ?? realm.settlements[0]!) : realm.settlements[0]!;
  raiseArmy(state, realm.id, nearestSettlementTo(state, realm, goal)!, men);
}

export function botThink(state: GameState, realm: Realm): void {
  for (const k of Object.keys(realm.grudges)) {
    const v = realm.grudges[+k]! * 0.92;
    if (v < 5) delete realm.grudges[+k];
    else realm.grudges[+k] = v;
  }
  realm.attitude = Math.min(60, realm.attitude + 1);

  trySettle(state, realm);

  const cap = maxTroops(realm);
  const borders = borderingOwners(state, realm.id);
  const target = pickWarTarget(state, realm, borders);

  mobilise(state, realm, target, cap);

  commandArmies(state, realm, target);

  // Colonise open land with waves.
  const expanding = state.attacks.some((a) => a.attacker === realm.id);
  if (!expanding && borders.has(0) && realm.troops > cap * SAVE_SHARE_EXPAND) {
    launchAttack(state, realm.id, 0, Math.floor(realm.troops * EXPAND_RATIO));
  }
}

export function botsTick(state: GameState): void {
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.kind !== "kingdom") continue;
    if (state.tick < realm.nextThinkTick) continue;
    realm.nextThinkTick = state.tick + BOT_THINK_INTERVAL;
    botThink(state, realm);
  }
}
