// Diplomacy (Phase 1.5, D-55..D-62). Realms are at peace unless a war has
// been declared with a casus belli. Sieges occupy; land changes hands only at
// peace. Warscore comes from battles, occupation and the war goal. Truces
// and non-aggression pacts forbid wars; allies join them. Opinion between
// realms is a sum of named factors so the UI can explain it.
import { ADULT, ageOf, rulerOf } from "./characters";
import { blocArea, blocOf, countiesOfRealm, eliminate, sameRealm, setCountyOwner, topLiege } from "./territory";
import { foreignInReach } from "./ownership";
import { duchyOf } from "./duchies";
import type { AdvantageFactor, CasusBelli, GameState, PactKind, PeaceKind, Realm, War } from "./types";

export const TRUCE_DAYS = 365 * 5;
export const PACT_DAYS = 365 * 10;
const ENFORCE_AT = 50;
const AUTO_ENFORCE_AT = 100;
/** Occupation is weighed against this many times the war goal's area (or the side's land, if smaller). */
const STAKE_FACTOR = 2;
const REPARATIONS_MONTHS = 6;

// ---------- relations ----------

/** Injected state for side inheritance (set by diplomacyTick and declareWar callers). */
let lieges: (id: number) => number = () => 0;

/** Side of `realm` in `war`: listed directly, or inherited from its liege (D-65). */
export function sideOf(war: War, realm: number): 0 | 1 | -1 {
  for (let r = realm, guard = 0; r && guard < 8; r = lieges(r), guard++) {
    if (war.attackers.includes(r)) return 0;
    if (war.defenders.includes(r)) return 1;
  }
  return -1;
}

/** Bind side inheritance to a game state (called whenever a state is stepped or inspected). */
export function bindLieges(state: GameState): void {
  lieges = (id) => (state.realms[id]?.alive ? state.realms[id]!.liege : 0);
}

export function warBetween(state: GameState, a: number, b: number): War | undefined {
  bindLieges(state);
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
  bindLieges(state);
  return state.wars.filter((w) => sideOf(w, realm) >= 0);
}

export function pactBetween(state: GameState, a: number, b: number, kind?: PactKind) {
  return state.pacts.find((p) => ((p.a === a && p.b === b) || (p.a === b && p.b === a)) && (!kind || p.kind === kind));
}

/**
 * v0.5 (user): caravans run only between realms that have dealings — the same realm, or any pact
 * (trade agreement, non-aggression pact, alliance) between their rulers — and never in war.
 */
export function tradeRelation(state: GameState, a: number, b: number): boolean {
  if (!a || !b) return false;
  const ta = topLiege(state, a), tb = topLiege(state, b);
  if (ta === tb) return true;
  if (atWar(state, ta, tb)) return false;
  return !!pactBetween(state, ta, tb);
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
  if (atWar(state, realm, owner)) return true;
  return sameRealm(state, realm, owner) || !!pactBetween(state, topLiege(state, realm), topLiege(state, owner), "alliance");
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
  let men = realm.population * 0.3;
  for (const a of state.armies) if (a.owner === realm.id) men += a.size;
  return men + state.regiments.filter((r) => r.owner === realm.id).reduce((s, r) => s + r.size * 2, 0);
}

export function realmStrength(state: GameState, id: number): number {
  return passMemo ? memo(`s${id}`, () => strength(state, state.realms[id]!)) : strength(state, state.realms[id]!);
}

/**
 * v0.6 perf: inside the monthly vassal pass, a realm's strength and whether its wars go badly are worked out once
 * (they were per vassal). Only the sim's own pass memoizes, so the UI can never leave stale values behind.
 */
let passMemo: Map<string, number> | null = null;
function memo(key: string, f: () => number): number {
  let v = passMemo!.get(key);
  if (v === undefined) passMemo!.set(key, (v = f()));
  return v;
}
export function withVassalPass(f: () => void): void {
  passMemo = new Map();
  try {
    f();
  } finally {
    passMemo = null;
  }
}
function losingWars(state: GameState, liege: number, vassal: number): boolean {
  const worst = () => {
    let min = Infinity;
    for (const w of warsOf(state, liege)) min = Math.min(min, (sideOf(w, liege) === 0 ? 1 : -1) * warscore(state, w));
    return min;
  };
  if (passMemo ? memo(`w${liege}`, worst) > -25 : worst() > -25) return false;
  // a vassal fighting against its liege doesn't count the liege's losses against it
  return warsOf(state, liege).some((w) => !w.attackers.includes(vassal) && (sideOf(w, liege) === 0 ? 1 : -1) * warscore(state, w) <= -25);
}

export function opinionFactors(state: GameState, of: number, toward: number): AdvantageFactor[] {
  const out: AdvantageFactor[] = [];
  if (of === toward) return out;
  const me = state.realms[of]!;
  if (!sameRealm(state, of, toward) && borders(state, of, toward)) out.push({ label: "Border friction", value: -10 });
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
  if (!sameRealm(state, of, toward) && realmStrength(state, toward) > realmStrength(state, of) * 2.5) out.push({ label: "Fears their might", value: -15 });
  if (toward === state.playerId && me.kind === "kingdom") out.push({ label: "Attitude toward you", value: Math.round(me.attitude / 4) });
  if (me.liege === toward) out.push(...vassalFactors(state, me, state.realms[toward]!));
  return out;
}

/** v0.6: a lord's temper toward any liege, −10..+10, fixed while the same ruler lives. */
export function natureOf(state: GameState, vassal: Realm): number {
  const ruler = rulerOf(state, vassal.id)?.id ?? 0;
  const h = Math.imul(vassal.id * 7919 + ruler * 104729, 2654435761) >>> 0;
  return (h % 21) - 10;
}
export const FEAST_YEARS = 3;
export const FEAST_GOODWILL = 15;
/** v0.6: the goodwill a liege's last feast still holds (fades linearly). */
export function feastGoodwill(state: GameState, liege: Realm): number {
  if (liege.feastTick === undefined) return 0;
  const years = (state.tick - liege.feastTick) / 365;
  return years < FEAST_YEARS ? FEAST_GOODWILL * (1 - years / FEAST_YEARS) : 0;
}
/** Share of its levies a vassal sends at `opinion` (CK3): all at 0, half at −50, a quarter at −75, more if devoted. */
export function loyaltyLevyShare(opinion: number): number {
  return Math.max(0.25, Math.min(1.25, 1 + opinion / 100));
}
/** Below this opinion a vassal pays only half its tribute. */
export const WITHHOLD_BELOW = -30;
export function loyaltyTributeShare(opinion: number): number {
  return opinion <= WITHHOLD_BELOW ? 0.5 : 1;
}
/** The opinion tribute and levies follow: last month's (a new vassal: as it is now). */
export function liegeOpinion(state: GameState, vassal: Realm): number {
  return vassal.liegeOpinion ?? (vassal.liege ? opinion(state, vassal.id, vassal.liege) : 0);
}

const NEW_REIGN_YEARS = 5;
const NEW_REIGN_MALUS = 20;

/** D-67: how a vassal feels about its liege's contract and rule. */
export function vassalFactors(state: GameState, vassal: Realm, liege: Realm): AdvantageFactor[] {
  const out: AdvantageFactor[] = [];
  out.push({ label: ["Light obligations", "Customary obligations", "Heavy obligations"][vassal.obligation]!, value: [15, 0, -20][vassal.obligation]! });
  if (realmStrength(state, liege.id) > 3 * realmStrength(state, vassal.id)) out.push({ label: "Respects your might", value: 10 });
  const years = Math.floor((state.tick - vassal.vassalSince) / 365);
  if (years > 0) out.push({ label: "Years of service", value: Math.min(10, years) });
  // v0.6 lives: a new reign must earn its vassals' trust; a child on the throne is doubted.
  const reign = (state.tick - (liege.reignStart ?? -1e9)) / 365;
  if (reign < NEW_REIGN_YEARS) out.push({ label: "New ruler", value: -Math.round(NEW_REIGN_MALUS * (1 - reign / NEW_REIGN_YEARS)) });
  const ruler = rulerOf(state, liege.id);
  if (ruler && ageOf(state, ruler) < ADULT) out.push({ label: "A child on the throne", value: -10 });
  // v0.6: each lord's nature (fixed for the lord who rules it), ambition, gifts, feasts, the crown's wars.
  const nature = natureOf(state, vassal);
  if (nature >= 3) out.push({ label: "Loyal by nature", value: nature });
  else if (nature <= -3) out.push({ label: "Proud by nature", value: nature });
  const ratio = realmStrength(state, vassal.id) / Math.max(1, realmStrength(state, liege.id));
  if (ratio >= 1) out.push({ label: "Ambition: stronger than you", value: -25 });
  else if (ratio >= 0.5) out.push({ label: "Ambition: nearly your equal", value: -15 });
  else if (ratio >= 0.25) out.push({ label: "Ambition", value: -5 });
  if ((vassal.favor ?? 0) >= 1) out.push({ label: "Gifts", value: Math.round(vassal.favor!) });
  const feast = feastGoodwill(state, liege);
  if (feast >= 1) out.push({ label: "Your feast", value: Math.round(feast) });
  if (losingWars(state, liege.id, vassal.id)) {
    out.push({ label: "Your wars go badly", value: -10 });
  }
  if (liege.crushedTick !== undefined && state.tick - liege.crushedTick < 365 * 5) out.push({ label: "Fear: a revolt crushed", value: Math.max(1, Math.round(10 * (1 - (state.tick - liege.crushedTick) / (365 * 5)))) });
  if (vassal.tyranny > 1) out.push({ label: "Tyranny", value: -Math.round(vassal.tyranny) });
  else if (vassal.tyranny < -1) out.push({ label: "Grateful for the grant", value: -Math.round(vassal.tyranny) });
  return out;
}

export const opinion = (state: GameState, of: number, toward: number) => opinionFactors(state, of, toward).reduce((s, f) => s + f.value, 0);

// ---------- war ----------

/** D-56: the casus belli `attacker` holds against `target`. */
/** v0.5: a realm can make war on land up to this many cells away across unclaimed land. */
export const WAR_REACH = 10;

export function casusBelli(state: GameState, attacker: number, target: number): CasusBelli[] {
  const out: CasusBelli[] = [];
  const t = state.realms[target];
  const a = state.realms[attacker];
  if (!t?.alive || !a?.alive || attacker === target || a.liege || t.liege) return out;
  const mine = new Set(blocOf(state, attacker));
  const theirs = new Set(blocOf(state, target));
  const seen = new Set<number>();
  const border: CasusBelli[] = [];
  const titles = new Set<number>();
  const marched = new Set<number>();
  // v0.5: their land bordering ours, or across a few cells of wild land (WAR_REACH).
  const near = [...foreignInReach(state, [...mine], WAR_REACH)].filter(([c]) => theirs.has(state.countyOwner[c]!)).sort((x, y) => x[1] - y[1] || x[0] - y[0]);
  for (const [nb] of near) {
    if (seen.has(nb)) continue;
    seen.add(nb);
    const t = state.countyTitle[nb]!;
    if (t < 0) {
      // v0.5: frontier land with no county — a war for the marches around it.
      if (!marched.has(nb)) {
        const cb: CasusBelli = { kind: "march", casilla: nb };
        for (const c of cbGoal(state, target, cb)) marched.add(c);
        border.push(cb);
      }
    } else if (!titles.has(t)) {
      titles.add(t);
      border.push({ kind: "county", title: t });
    }
  }
  // D-64: duchy claims on titles we hold where they hold land.
  for (const d of state.duchies) {
    if (d.holder === attacker && d.counties.some((c) => theirs.has(state.countyOwner[c]!))) out.push({ kind: "duchy", duchy: d.id });
  }
  if (t.kind === "minor" && a.kind !== "minor" && seen.size && realmStrength(state, attacker) > realmStrength(state, target)) {
    out.unshift({ kind: "subjugate" });
  }
  return [...out, ...border];
}

export function declareBlocker(state: GameState, attacker: number, target: number): string | null {
  const t = state.realms[target];
  if (!t?.alive) return "There is no such realm.";
  const a = state.realms[attacker]!;
  if (a.liege) return `Vassals don't wage their own wars — ${state.realms[a.liege]!.name} does.`;
  if (t.liege) return `${t.name} is a vassal of ${state.realms[topLiege(state, target)]!.name} — declare on its liege.`;
  if (sameRealm(state, attacker, target)) return "They are part of your realm.";
  if (atWar(state, attacker, target)) return "Already at war.";
  if (truceBetween(state, attacker, target)) return "A truce binds you — wait for it to end.";
  if (pactBetween(state, attacker, target, "nap")) return "You have a non-aggression pact — break it first.";
  if (pactBetween(state, attacker, target, "alliance")) return "They are your ally.";
  if (!casusBelli(state, attacker, target).length) return `No casus belli: their land must lie within ${WAR_REACH} cells of yours.`;
  return null;
}

/** True if the realm still holds a standing town or temple (its centre of organisation). */
function hasTown(state: GameState, realm: number): boolean {
  return countiesOfRealm(state, realm).some((c) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle"));
}

/** v0.5: a war for frontier land takes at most this many casillas. */
const MARCH_SIZE = 8;

export function cbGoal(state: GameState, target: number, cb: CasusBelli): number[] {
  const theirs = new Set(blocOf(state, target));
  if (cb.kind === "county") return state.countyTitles[cb.title]!.counties.filter((c) => theirs.has(state.countyOwner[c]!));
  if (cb.kind === "march") {
    // Their unorganised casillas linked to this one, up to a county's worth and a half.
    const out = [cb.casilla];
    const seen = new Set(out);
    for (let i = 0; i < out.length && out.length < MARCH_SIZE; i++) {
      for (const nb of state.geo.counties[out[i]!]!.neighbors) {
        if (seen.has(nb) || state.countyTitle[nb]! >= 0 || !theirs.has(state.countyOwner[nb]!)) continue;
        seen.add(nb);
        if (out.length < MARCH_SIZE) out.push(nb);
      }
    }
    return out.filter((c) => theirs.has(state.countyOwner[c]!));
  }
  if (cb.kind === "duchy") {
    return state.duchies[cb.duchy]!.counties.filter((c) => theirs.has(state.countyOwner[c]!));
  }
  if (cb.kind === "subjugate") return countiesOfRealm(state, target);
  return [];
}

export function cbLabel(state: GameState, cb: CasusBelli): string {
  if (cb.kind === "county") return `War for the ${state.countyTitles[cb.title]!.name}`;
  if (cb.kind === "march") return `War for the marches of ${state.geo.counties[cb.casilla]!.name}`;
  if (cb.kind === "duchy") return `Claim on the ${state.duchies[cb.duchy]!.name}`;
  if (cb.kind === "independence") return "War of independence";
  if (cb.kind === "liberty") return "Faction war for lighter obligations";
  return "Subjugation";
}

export function declareWar(state: GameState, attacker: number, target: number, cb: CasusBelli): War | null {
  if (declareBlocker(state, attacker, target)) return null;
  const valid = casusBelli(state, attacker, target).some(
    (c) => c.kind === cb.kind && (c.kind !== "county" || (cb.kind === "county" && c.title === cb.title)) && (c.kind !== "march" || (cb.kind === "march" && c.casilla === cb.casilla)) && (c.kind !== "duchy" || (cb.kind === "duchy" && c.duchy === cb.duchy)),
  );
  if (!valid) return null;
  return startWar(state, attacker, target, cb);
}

/** Open a war without checking the declaration rules (also used for revolts). */
export function startWar(state: GameState, attacker: number, target: number, cb: CasusBelli): War {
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
    state.events.push({ tick: state.tick, kind: "attacked", text: `${a.name} declares war on ${d.name}: ${cbLabel(state, cb)}.`, realm: attacker, about: [target, ...war.attackers, ...war.defenders] });
  } else if (!a.liege && !d.liege && a.kind !== "minor" && d.kind !== "minor") {
    // v0.6: the world's great wars are news everywhere.
    state.events.push({ tick: state.tick, kind: "info", text: `${a.name} declares war on ${d.name}: ${cbLabel(state, cb)}.`, realm: attacker, about: [target], great: true });
  }
  if (d.kind === "kingdom" && attacker === state.playerId) d.attitude = Math.max(-100, d.attitude - 30);
  return war;
}

/** D-58: warscore, positive favours the attacker, with its parts for the UI. */
export function warscoreParts(state: GameState, war: War): AdvantageFactor[] {
  bindLieges(state);
  const areaOf = (side: number[]) => side.reduce((s, r) => s + (state.realms[r]?.alive ? (war.cb.kind === "independence" || war.cb.kind === "liberty" ? state.realms[r]!.area : blocArea(state, r)) : 0), 0) || 1;
  let occByAtt = 0;
  let occByDef = 0;
  for (let c = 0; c < state.countyOwner.length; c++) {
    const occ = state.counties[c]!.occupier;
    if (!occ) continue;
    const owner = state.countyOwner[c]!;
    const area = state.geo.counties[c]!.area;
    const so = sideOf(war, occ);
    const sw = sideOf(war, owner);
    if (so === 0 && sw === 1) occByAtt += area;
    if (so === 1 && sw === 0) occByDef += area;
  }
  // v0.6: what is at stake is the war goal, not the whole realm: in a world of great realms
  // (1,500 cells) holding all of the goal counted for a few points and wars never ended.
  let goalArea = 0;
  for (const c of war.goal) goalArea += state.geo.counties[c]!.area;
  const stake = (side: number[]) => (goalArea > 0 ? Math.min(areaOf(side), goalArea * STAKE_FACTOR) : areaOf(side));
  const parts: AdvantageFactor[] = [
    { label: "Battles", value: Math.round(war.battleScore) },
    { label: "Occupation", value: Math.round(Math.min(60, 60 * (occByAtt / stake(war.defenders))) - Math.min(60, 60 * (occByDef / stake(war.attackers)))) },
  ];
  const goalHeld = war.goal.length > 0 && war.goal.every((c) => sideOf(war, state.counties[c]!.occupier) === 0 || sideOf(war, state.countyOwner[c]!) === 0);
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
  bindLieges(state);
  const inWar = (r: number) => sideOf(war, r) >= 0;
  // Occupations between the warring sides end.
  for (const c of state.counties) if (c.occupier && inWar(c.occupier) && inWar(state.countyOwner[c.id]!)) c.occupier = 0;
  const all = state.realms.filter((r) => r?.alive && inWar(r.id)).map((r) => r!.id);
  for (const id of all) state.realms[id]!.peaceSince = state.tick; // v0.6: the AI rests after a war (bots.ts)
  const a = state.realms[war.attacker]!;
  const d = state.realms[war.defender]!;
  let text = "";
  // v0.6 (R3): a faction's war frees or relieves every member; lost, the leader forfeits its lands and the rest serve on heavy terms.
  const rebels = war.attackers.filter((r) => state.realms[r]?.alive && state.realms[r]!.liege === d.id);
  if (winner === 0 && war.cb.kind === "independence") {
    for (const r of rebels) {
      state.realms[r]!.liege = 0;
      state.realms[r]!.tyranny = 0;
      state.changed.push(...countiesOfRealm(state, r));
    }
    text = rebels.length > 1 ? `${rebels.length} vassals led by ${a.name} win their independence from ${d.name}.` : `${a.name} wins its independence from ${d.name}.`;
  } else if (winner === 0 && war.cb.kind === "liberty") {
    for (const r of rebels) {
      state.realms[r]!.obligation = 0;
      state.realms[r]!.tyranny = 0;
    }
    text = `${d.name} yields to its vassals led by ${a.name}: their obligations are lightened.`;
  } else if (winner === 1 && (war.cb.kind === "independence" || war.cb.kind === "liberty")) {
    for (const r of rebels) {
      if (r === a.id) continue;
      state.realms[r]!.obligation = 2;
      state.realms[r]!.tyranny = 0;
    }
    d.crushedTick = state.tick;
    for (const c of countiesOfRealm(state, a.id)) setCountyOwner(state, c, d.id);
    text = `${d.name} crushes the revolt of ${a.name} and seizes its lands${rebels.length > 1 ? `; ${rebels.length - 1} other rebels bend the knee` : ""}.`;
    eliminate(state, a, d.id);
  } else if (winner === 0 && war.cb.kind === "subjugate") {
    makeVassal(state, d, a.id);
    text = `${a.name} subjugates ${d.name}, which becomes its vassal.`;
  } else if (winner === 0) {
    let taken = 0;
    for (const c of war.goal) {
      if (sideOf(war, state.countyOwner[c]!) === 1) {
        const loser = state.realms[state.countyOwner[c]!]!;
        setCountyOwner(state, c, war.attacker);
        taken++;
        if (loser.alive && loser.counties === 0) eliminate(state, loser, war.attacker);
      }
    }
    text = `${a.name} wins the war against ${d.name}${war.cb.kind === "county" ? ` and takes ${taken} cells of the ${state.countyTitles[war.cb.title]!.name}` : war.cb.kind === "march" ? ` and takes ${taken} cells of the marches` : ` and takes ${taken} cells of the ${duchyOf(state, war.goal[0] ?? 0)?.name ?? "duchy"}`}.`;
    // v0.5 (user): a realm left without a single town has nothing left to hold it together — the victor takes it all.
    for (const id of war.defenders) {
      const loser = state.realms[id];
      if (!loser?.alive || loser.liege || hasTown(state, id)) continue;
      for (const c of countiesOfRealm(state, id)) setCountyOwner(state, c, war.attacker);
      text += ` With no town left, ${loser.name} is annexed whole.`;
      eliminate(state, loser, war.attacker);
    }
    if (d.alive && d.counties === 0) eliminate(state, d, war.attacker);
  } else if (winner === 1) {
    // v0.5 (user: reparations cost nothing when the loser had no gold): the bill is due in full; what
    // the treasury lacks becomes debt.
    const pay = Math.max(a.income * REPARATIONS_MONTHS, a.counties * 3);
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
    if (!state.realms[army.owner]?.alive || !all.includes(army.owner) || canEnter(state, army.owner, army.county)) continue;
    marchHome(state, army.owner, army.id);
  }
  if (all.includes(state.playerId) || (a.kind === "kingdom" && d.kind === "kingdom")) state.events.push({ tick: state.tick, kind: "info", text, realm: winner === 1 ? war.defender : war.attacker, about: all, great: !all.includes(state.playerId) && !a.liege && !d.liege });
}

/** D-66: `vassal` swears fealty to `liege` (normal obligations). */
export function makeVassal(state: GameState, vassal: Realm, liege: number): void {
  vassal.liege = liege;
  vassal.obligation = 1;
  vassal.vassalSince = state.tick;
  vassal.sworn = true;
  vassal.tyranny = 0;
  state.pacts = state.pacts.filter((p) => p.a !== vassal.id && p.b !== vassal.id);
  for (const id of blocOf(state, vassal.id)) state.changed.push(...countiesOfRealm(state, id));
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
  if (state.realms[to]!.liege || state.realms[from]!.liege) return "Vassals can't sign pacts.";
  if (sameRealm(state, from, to)) return "They are part of your realm.";
  if (atWar(state, from, to)) return "You are at war.";
  if (pactBetween(state, from, to, kind)) return "Already agreed.";
  const op = opinion(state, to, from);
  const need = kind === "alliance" ? 20 : kind === "trade" ? -25 : -10;
  if (op < need) return `They don't trust you enough (opinion ${op}, needs ${need}).`;
  return null;
}

export function proposePact(state: GameState, from: number, to: number, kind: PactKind): boolean {
  if (pactBlocker(state, from, to, kind)) return false;
  // A trade agreement stands beside the other pacts; an alliance or non-aggression pact replaces the other.
  const pair = (p: { a: number; b: number }) => (p.a === from && p.b === to) || (p.a === to && p.b === from);
  state.pacts = state.pacts.filter((p) => !(pair(p) && (kind === "trade" ? p.kind === "trade" : p.kind !== "trade")));
  state.pacts.push({ a: from, b: to, kind, until: state.tick + PACT_DAYS });
  if (from === state.playerId || to === state.playerId) {
    state.events.push({ tick: state.tick, kind: "info", text: `${state.realms[from]!.name} and ${state.realms[to]!.name} sign ${kind === "alliance" ? "an alliance" : kind === "trade" ? "a trade agreement" : "a non-aggression pact"}.`, realm: to, about: [from] });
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

const WAR_CHECK_DAYS = 3;
/** v0.6: a year of war wearies the AI leaders (see diplomacyTick). */
const WEARY_DAYS = 365;

export function diplomacyTick(state: GameState): void {
  bindLieges(state);
  // A side at ±100 wins: checked every few days (v0.4.2 — warscore walks the war goal and armies; daily
  // for 30 wars was the slowest part of a crowded world); everything else is reviewed monthly.
  if (state.tick % WAR_CHECK_DAYS === 0) for (const war of [...state.wars]) {
    const ws = warscore(state, war);
    if (ws >= AUTO_ENFORCE_AT) endWar(state, war, 0);
    else if (ws <= -AUTO_ENFORCE_AT) endWar(state, war, 1);
  }
  if (state.tick % 30 !== 0) return;
  for (const war of state.wars) {
    const h = (war.hist ??= []);
    h.push(Math.round(warscore(state, war)));
    if (h.length > 36) h.shift();
  }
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
    // v0.6 war weariness (audit: half the crowns' wars ran past two years at ±25..70 and bled the world):
    // after a year a clear lead settles it, after eighteen months an even war ends white, and none outlast three years.
    const age = state.tick - war.startTick;
    const lead = (side: 0 | 1, at: number) => (side === 0 ? ws >= at && war.attacker !== state.playerId : ws <= -at && war.defender !== state.playerId);
    if (lead(0, 70)) endWar(state, war, 0);
    else if (lead(1, 70)) endWar(state, war, 1);
    else if (age > WEARY_DAYS && lead(0, 40)) endWar(state, war, 0);
    else if (age > WEARY_DAYS && lead(1, 40)) endWar(state, war, 1);
    else if (!human && age > WEARY_DAYS * 1.5 && Math.abs(ws) < 40) endWar(state, war, -1);
    else if (!human && age > WEARY_DAYS * 3) endWar(state, war, ws >= 20 ? 0 : ws <= -20 ? 1 : -1);
  }
}
