// AI kingdoms (D-20): layered priorities in the OpenFront spirit, our own
// rules. Save up, settle when rich, grab open land first, punish whoever
// bled us, then prey on the weakest neighbour. Always keep a home reserve.
// Minor polities never attack; they only grow and defend.
import { borderingOwners, defenderDensity, launchAttack } from "./conquest";
import { maxTroops, settleBlocker, settlementCost } from "./economy";
import type { GameState, Realm } from "./types";

export const BOT_THINK_INTERVAL = 6; // ticks (0.6 s)
const SAVE_SHARE_EXPAND = 0.18;
const SAVE_SHARE_WAR = 0.45;
const EXPAND_RATIO = 0.3;
const WAR_RATIO = 0.4;
const COUNTER_RATIO = 0.5;
const MAX_CONCURRENT_ATTACKS = 2;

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

export function botThink(state: GameState, realm: Realm): void {
  // Grudges fade; attitude toward the player drifts back up in peace.
  for (const k of Object.keys(realm.grudges)) {
    const v = realm.grudges[+k]! * 0.9;
    if (v < 5) delete realm.grudges[+k];
    else realm.grudges[+k] = v;
  }
  realm.attitude = Math.min(60, realm.attitude + 1);

  trySettle(state, realm);

  const active = state.attacks.filter((a) => a.attacker === realm.id).length;
  if (active >= MAX_CONCURRENT_ATTACKS) return;

  const cap = maxTroops(realm);
  const borders = borderingOwners(state, realm.id);
  const myDensity = defenderDensity(realm);

  // 1. Counter-attack whoever has been bleeding us, if we can.
  let worst = 0;
  let worstGrudge = 0;
  for (const [k, v] of Object.entries(realm.grudges)) {
    const id = +k;
    if (v > worstGrudge && borders.has(id) && state.realms[id]?.alive) {
      worst = id;
      worstGrudge = v;
    }
  }
  if (worst && realm.troops > cap * 0.3) {
    launchAttack(state, realm.id, worst, Math.floor(realm.troops * COUNTER_RATIO));
    return;
  }

  // 2. Open land is cheap — take it.
  if (borders.has(0) && realm.troops > cap * SAVE_SHARE_EXPAND) {
    launchAttack(state, realm.id, 0, Math.floor(realm.troops * EXPAND_RATIO));
    return;
  }

  // 3. Prey on the weakest neighbour.
  if (realm.troops < cap * SAVE_SHARE_WAR) return;
  let best = 0;
  let bestScore = 1.15;
  for (const [id] of borders) {
    if (id === 0) continue;
    const other = state.realms[id]!;
    if (!other.alive) continue;
    let score = myDensity / Math.max(defenderDensity(other), 0.5);
    if (other.kind === "minor") score *= 1.4;
    if (id === state.playerId) score *= 1 + Math.max(0, -realm.attitude) / 100 - Math.max(0, realm.attitude) / 250;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  if (best) launchAttack(state, realm.id, best, Math.floor(realm.troops * WAR_RATIO));
}

export function botsTick(state: GameState): void {
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.kind !== "kingdom") continue;
    if (state.tick < realm.nextThinkTick) continue;
    realm.nextThinkTick = state.tick + BOT_THINK_INTERVAL;
    botThink(state, realm);
  }
}
