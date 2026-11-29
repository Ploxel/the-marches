// Diplomacy (Phase 1.5, D-55..D-62). Realms are at peace unless a war has
// been declared with a casus belli. Sieges occupy; land changes hands only at
// peace. Warscore comes from battles, occupation and the war goal. Truces
// and non-aggression pacts forbid wars; allies join them. Opinion between
// realms is a sum of named factors so the UI can explain it.
import { countyName } from "./counties";
import { countiesOfRealm, eliminate, setCountyOwner } from "./territory";
import type { AdvantageFactor, CasusBelli, GameState, PactKind, PeaceKind, Realm, War } from "./types";

export const TRUCE_DAYS = 365 * 5;
export const PACT_DAYS = 365 * 10;
const ENFORCE_AT = 50;
const AUTO_ENFORCE_AT = 100;
const REPARATIONS_MONTHS = 6;

// ---------- relations ----------

export function sideOf(war: War, realm: number): 0 | 1 | -1 {
  if (war.attackers.includes(realm)) return 0;
  if (war.defenders.includes(realm)) return 1;
  return -1;
}

export function warBetween(state: GameState, a: number, b: number): War | undefined {
  return state.wars.find((w) => {
    const sa = sideOf(w, a);
    const sb = sideOf(w, b);
    return sa >= 0 && sb >= 0 && sa !== sb;
  });
}

export function atWar(state: GameState, a: number, b: number): boolean {
  return a !== b && !!warBetween(state, a, b);
}

export function warsOf(state: GameState, realm: number): War[] {
  return state.wars.filter((w) => sideOf(w, realm) >= 0);
}

export function pactBetween(state: GameState, a: number, b: number, kind?: PactKind) {
  return state.pacts.find((p) => ((p.a === a && p.b === b) || (p.a === b && p.b === a)) && (!kind || p.kind === kind));
}

export function allies(state: GameState, realm: number): number[] {
  return state.pacts.filter((p) => p.kind === "alliance" && (p.a === realm || p.b === realm)).map((p) => (p.a === realm ? p.b : p.a));
}

export function truceBetween(state: GameState, a: number, b: number) {
  return state.truces.find((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a));
}

/** D-55: may `realm`'s armies stand in `county`? Own, allied, enemy or unclaimed land only. */
export function canEnter(state: GameState, realm: number, county: number): boolean {
  const owner = state.countyOwner[county]!;
  if (!owner || owner === realm) return true;
  return atWar(state, realm, owner) || !!pactBetween(state, realm, owner, "alliance");
}

/** Is this county held against `realm` (enemy-owned and not occupied by our side, or occupied by the enemy)? */
export function hostileHeld(state: GameState, realm: number, county: number): boolean {
  const owner = state.countyOwner[county]!;
  const occ = state.counties[county]!.occupier;
  if (occ) return atWar(state, realm, occ) || (owner === realm && occ !== realm && atWar(state, realm, occ));
  return !!owner && atWar(state, realm, owner);
}

// ---------- opinion (D-61) ----------

function borders(state: GameState, a: number, b: number): boolean {
  for (const c of countiesOfRealm(state, a)) for (const nb of state.geo.counties[c]!.neighbors) if (state.countyOwner[nb] === b) return true;
  return false;
}

function strength(state: GameState, realm: Realm): number {
  let men = realm.troops * 0.3;
  for (const a of state.armies) if (a.owner === realm.id) men += a.size;
  return men + state.regiments.filter((r) => r.owner === realm.id).reduce((s, r) => s + r.size * 2, 0);
}

export function realmStrength(state: GameState, id: number): number {
  return strength(state, state.realms[id]!);
}

export function opinionFactors(state: GameState, of: number, toward: number): AdvantageFactor[] {
  const out: AdvantageFactor[] = [];
  if (of === toward) return out;
  const me = state.realms[of]!;
  if (borders(state, of, toward)) out.push({ label: "Border friction", value: -10 });
  if (atWar(state, of, toward)) out.push({ label: "At war", value: -60 });
  const grudge = me.grudges[toward] ?? 0;
  if (grudge > 5) out.push({ label: "Recent bloodshed", value: -Math.min(30, Math.round(grudge / 6)) });
  if (truceBetween(state, of, toward)) out.push({ label: "Truce", value: 10 });
  if (pactBetween(state, of, toward, "nap")) out.push({ label: "Non-aggression pact", value: 15 });
  if (pactBetween(state, of, toward, "alliance")) out.push({ label: "Alliance", value: 35 });
  const myEnemies = new Set(warsOf(state, of).flatMap((w) => (sideOf(w, of) === 0 ? w.defenders : w.attackers)));
  const theirEnemies = warsOf(state, toward).flatMap((w) => (sideOf(w, toward) === 0 ? w.defenders : w.attackers));
  if (theirEnemies.some((e) => myEnemies.has(e))) out.push({ label: "Common enemy", value: 20 });
  const agg = state.lastAggression[toward];
  if (agg !== undefined && state.tick - agg < 365 * 3) out.push({ label: "Warmonger", value: -10 });
  if (realmStrength(state, toward) > realmStrength(state, of) * 2.5) out.push({ label: "Fears their might", value: -15 });
  if (toward === state.playerId && me.kind === "kingdom") out.push({ label: "Attitude toward you", value: Math.round(me.attitude / 4) });
  return out;
}

export const opinion = (state: GameState, of: number, toward: number) => opinionFactors(state, of, toward).reduce((s, f) => s + f.value, 0);

// ---------- war ----------

/** D-56: the casus belli `attacker` holds against `target`. */
export function casusBelli(state: GameState, attacker: number, target: number): CasusBelli[] {
  const out: CasusBelli[] = [];
  const t = state.realms[target];
  if (!t?.alive || attacker === target) return out;
  const seen = new Set<number>();
  for (const c of countiesOfRealm(state, attacker)) {
    for (const nb of state.geo.counties[c]!.neighbors) {
      if (state.countyOwner[nb] === target && !seen.has(nb)) {
        seen.add(nb);
        out.push({ kind: "border", county: nb });
      }
    }
  }
  const a = state.realms[attacker]!;
  if (t.kind === "minor" && a.kind !== "minor" && seen.size && realmStrength(state, attacker) > realmStrength(state, target)) {
    out.unshift({ kind: "subjugate" });
  }
  return out;
}

export function declareBlocker(state: GameState, attacker: number, target: number): string | null {
  const t = state.realms[target];
  if (!t?.alive) return "There is no such realm.";
  if (atWar(state, attacker, target)) return "Already at war.";
  if (truceBetween(state, attacker, target)) return "A truce binds you — wait for it to end.";
  if (pactBetween(state, attacker, target, "nap")) return "You have a non-aggression pact — break it first.";
  if (pactBetween(state, attacker, target, "alliance")) return "They are your ally.";
  if (!casusBelli(state, attacker, target).length) return "No casus belli: you must border them.";
  return null;
}

function cbGoal(state: GameState, target: number, cb: CasusBelli): number[] {
  return cb.kind === "border" ? [cb.county] : countiesOfRealm(state, target);
}

export function cbLabel(state: GameState, cb: CasusBelli): string {
  return cb.kind === "border" ? `Border war for ${countyName(state, cb.county)}` : "Subjugation";
}

export function declareWar(state: GameState, attacker: number, target: number, cb: CasusBelli): War | null {
  if (declareBlocker(state, attacker, target)) return null;
  const valid = casusBelli(state, attacker, target).some((c) => c.kind === cb.kind && (c.kind !== "border" || (cb.kind === "border" && c.county === cb.county)));
  if (!valid) return null;
  const war: War = {
    id: state.nextWarId++,
    attacker,
    defender: target,
    attackers: [attacker],
    defenders: [target],
    cb,
    goal: cbGoal(state, target, cb),
    startTick: state.tick,
    battleScore: 0,
  };
  // Defensive allies always answer; the attacker's allies join unless allied to the target too.
  for (const ally of allies(state, target)) if (ally !== attacker && state.realms[ally]?.alive) war.defenders.push(ally);
  for (const ally of allies(state, attacker)) {
    if (ally !== target && state.realms[ally]?.alive && !war.defenders.includes(ally) && opinion(state, ally, attacker) > 0) war.attackers.push(ally);
  }
  state.wars.push(war);
  state.lastAggression[attacker] = state.tick;
  const a = state.realms[attacker]!;
  const d = state.realms[target]!;
  d.grudges[attacker] = (d.grudges[attacker] ?? 0) + 60;
  if (target === state.playerId || attacker === state.playerId || war.defenders.includes(state.playerId) || war.attackers.includes(state.playerId)) {
    state.events.push({ tick: state.tick, kind: "attacked", text: `${a.name} declares war on ${d.name}: ${cbLabel(state, cb)}.`, realm: attacker });
  }
  if (d.kind === "kingdom" && attacker === state.playerId) d.attitude = Math.max(-100, d.attitude - 30);
  return war;
}

/** D-58: warscore, positive favours the attacker, with its parts for the UI. */
export function warscoreParts(state: GameState, war: War): AdvantageFactor[] {
  const areaOf = (side: number[]) => side.reduce((s, r) => s + (state.realms[r]?.area ?? 0), 0) || 1;
  let occByAtt = 0;
  let occByDef = 0;
  for (let c = 0; c < state.countyOwner.length; c++) {
    const occ = state.counties[c]!.occupier;
    if (!occ) continue;
    const owner = state.countyOwner[c]!;
    const area = state.geo.counties[c]!.area;
    if (war.attackers.includes(occ) && war.defenders.includes(owner)) occByAtt += area;
    if (war.defenders.includes(occ) && war.attackers.includes(owner)) occByDef += area;
  }
  const parts: AdvantageFactor[] = [
    { label: "Battles", value: Math.round(war.battleScore) },
    { label: "Occupation", value: Math.round(60 * (occByAtt / areaOf(war.defenders)) - 60 * (occByDef / areaOf(war.attackers))) },
  ];
  const goalHeld = war.goal.length > 0 && war.goal.every((c) => war.attackers.includes(state.counties[c]!.occupier) || war.attackers.includes(state.countyOwner[c]!));
  if (goalHeld) parts.push({ label: "War goal held", value: 25 });
  return parts;
}

export function warscore(state: GameState, war: War): number {
  return Math.max(-100, Math.min(100, warscoreParts(state, war).reduce((s, p) => s + p.value, 0)));
}

/** Battle results feed the warscore of the war between the two owners (called from battles.ts). */
export function recordBattle(state: GameState, winner: number, loser: number, winnerLosses: number, loserLosses: number, biggerSide: number): void {
  const war = warBetween(state, winner, loser);
  if (!war) return;
  const swing = Math.min(20, Math.max(2, ((loserLosses - winnerLosses) / Math.max(1, biggerSide)) * 30 + 3));
  war.battleScore = Math.max(-100, Math.min(100, war.battleScore + (sideOf(war, winner) === 0 ? swing : -swing)));
}

/** End a war. `winner` 0 = attackers, 1 = defenders, -1 = white peace. */
export function endWar(state: GameState, war: War, winner: 0 | 1 | -1): void {
  const all = [...war.attackers, ...war.defenders];
  // Occupations between the warring sides end.
  for (const c of state.counties) if (c.occupier && all.includes(c.occupier) && all.includes(state.countyOwner[c.id]!)) c.occupier = 0;
  const a = state.realms[war.attacker]!;
  const d = state.realms[war.defender]!;
  let text = "";
  if (winner === 0) {
    for (const c of war.goal) if (state.countyOwner[c] === war.defender) setCountyOwner(state, c, war.attacker);
    text = `${a.name} wins the war against ${d.name}${war.cb.kind === "border" ? ` and takes ${countyName(state, war.goal[0]!)}` : " and subjugates them"}.`;
    if (d.alive && d.counties === 0) eliminate(state, d, war.attacker);
  } else if (winner === 1) {
    const pay = Math.max(0, Math.min(a.gold, a.income * REPARATIONS_MONTHS));
    a.gold -= pay;
    d.gold += pay;
    text = `${d.name} beats back ${a.name}, who pays ${Math.round(pay)} gold in reparations.`;
  } else {
    text = `White peace between ${a.name} and ${d.name}.`;
  }
  for (const x of war.attackers) for (const y of war.defenders) state.truces.push({ a: x, b: y, until: state.tick + TRUCE_DAYS });
  state.wars = state.wars.filter((w) => w !== war);
  // Armies left in former enemy land march home.
  for (const army of state.armies) {
    if (!all.includes(army.owner) || canEnter(state, army.owner, army.county)) continue;
    marchHome(state, army.owner, army.id);
  }
  if (all.includes(state.playerId) || (a.kind === "kingdom" && d.kind === "kingdom")) state.events.push({ tick: state.tick, kind: "info", text, realm: winner === 1 ? war.defender : war.attacker });
}

/** Injected by armies.ts (avoids an import cycle): send an army home. */
let marchHome: (state: GameState, owner: number, armyId: number) => void = () => undefined;
export function setMarchHome(fn: typeof marchHome): void {
  marchHome = fn;
}

/** D-59: would the other side accept this peace? */
export function peaceBlocker(state: GameState, war: War, from: number, offer: PeaceKind): string | null {
  const side = sideOf(war, from);
  if (side < 0) return "Not your war.";
  if (from !== war.attacker && from !== war.defender) return "Only the war leaders can make peace.";
  const ws = warscore(state, war) * (side === 0 ? 1 : -1); // from `from`'s view
  if (offer === "surrender") return null;
  if (offer === "enforce") return ws >= ENFORCE_AT ? null : `Warscore must be at least +${ENFORCE_AT} (now ${Math.round(ws)}).`;
  // White peace: the other leader accepts unless it is clearly winning.
  return ws > -20 || state.tick - war.startTick > 365 * 4 ? null : "They are winning and refuse a white peace.";
}

export function makePeace(state: GameState, war: War, from: number, offer: PeaceKind): boolean {
  if (peaceBlocker(state, war, from, offer)) return false;
  const side = sideOf(war, from) as 0 | 1;
  if (offer === "white") endWar(state, war, -1);
  else if (offer === "enforce") endWar(state, war, side);
  else endWar(state, war, (1 - side) as 0 | 1);
  return true;
}

// ---------- pacts (D-60) ----------

export function pactBlocker(state: GameState, from: number, to: number, kind: PactKind): string | null {
  if (!state.realms[to]?.alive || from === to) return "There is no such realm.";
  if (atWar(state, from, to)) return "You are at war.";
  if (pactBetween(state, from, to, kind)) return "Already agreed.";
  const op = opinion(state, to, from);
  const need = kind === "alliance" ? 20 : -10;
  if (op < need) return `They don't trust you enough (opinion ${op}, needs ${need}).`;
  return null;
}

export function proposePact(state: GameState, from: number, to: number, kind: PactKind): boolean {
  if (pactBlocker(state, from, to, kind)) return false;
  state.pacts = state.pacts.filter((p) => !((p.a === from && p.b === to) || (p.a === to && p.b === from)));
  state.pacts.push({ a: from, b: to, kind, until: state.tick + PACT_DAYS });
  if (from === state.playerId || to === state.playerId) {
    state.events.push({ tick: state.tick, kind: "info", text: `${state.realms[from]!.name} and ${state.realms[to]!.name} sign ${kind === "alliance" ? "an alliance" : "a non-aggression pact"}.`, realm: to });
  }
  return true;
}

export function breakPact(state: GameState, from: number, to: number): boolean {
  const before = state.pacts.length;
  state.pacts = state.pacts.filter((p) => !((p.a === from && p.b === to) || (p.a === to && p.b === from)));
  if (state.pacts.length === before) return false;
  const other = state.realms[to]!;
  other.grudges[from] = (other.grudges[from] ?? 0) + 40;
  return true;
}

// ---------- monthly tick ----------

export function diplomacyTick(state: GameState): void {
  // A side at ±100 wins at once; everything else is reviewed monthly.
  for (const war of [...state.wars]) {
    const ws = warscore(state, war);
    if (ws >= AUTO_ENFORCE_AT) endWar(state, war, 0);
    else if (ws <= -AUTO_ENFORCE_AT) endWar(state, war, 1);
  }
  if (state.tick % 30 !== 0) return;
  state.truces = state.truces.filter((t) => t.until > state.tick);
  state.pacts = state.pacts.filter((p) => p.until > state.tick && state.realms[p.a]?.alive && state.realms[p.b]?.alive);
  for (const war of [...state.wars]) {
    // Wars whose leader fell end with the other side winning.
    if (!state.realms[war.attacker]?.alive) {
      endWar(state, war, 1);
      continue;
    }
    if (!state.realms[war.defender]?.alive) {
      endWar(state, war, 0);
      continue;
    }
    war.attackers = war.attackers.filter((r) => state.realms[r]?.alive);
    war.defenders = war.defenders.filter((r) => state.realms[r]?.alive);
    const ws = warscore(state, war);
    if (ws >= AUTO_ENFORCE_AT) {
      endWar(state, war, 0);
      continue;
    }
    if (ws <= -AUTO_ENFORCE_AT) {
      endWar(state, war, 1);
      continue;
    }
    // AI leaders: enforce when ahead, accept defeat when crushed, tire of stalemates.
    const human = war.attacker === state.playerId || war.defender === state.playerId;
    if (war.attacker !== state.playerId && ws >= 70) endWar(state, war, 0);
    else if (war.defender !== state.playerId && ws <= -70) endWar(state, war, 1);
    else if (!human && state.tick - war.startTick > 365 * 4 && Math.abs(ws) < 25) endWar(state, war, -1);
  }
}
