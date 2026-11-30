// Battles (Phase 1.4, D-48..D-50). When hostile armies share a county a
// battle starts; every army of either owner in that county fights on its
// side. Three phases, CK3-style: manoeuvre (3 days at reduced damage),
// main (until a side breaks), pursuit (3 days in which the loser bleeds and
// deals nothing back). Then the loser routs home. Advantage is a sum of named
// factors so the UI can show why a battle went the way it did.
import { Terrain } from "../world/terrain";
import { treasuryCombatFactor } from "./economy";
import { characterById, commanderFate } from "./characters";
import { applyGroupLoss, applyLosses, groupsOf, recountArmy, type Group } from "./armyUnits";
import { countyName } from "./counties";
import { atWar, recordBattle } from "./diplomacy";
import type { AdvantageFactor, Army, Battle, GameState } from "./types";
import { atSea } from "./routes";
import { battleWeatherFactors } from "./climate";

const MANEUVER_DAYS = 3;
const PURSUIT_DAYS = 3;
const MANEUVER_DAMAGE = 0.35;
const ADVANTAGE_STEP = 0.03;
const CASUALTY_K = 0.014;
const ROUT_MORALE = 0.25;
const MIN_ARMY = 12;
const TERRAIN_DEFENCE: Record<number, [string, number]> = {
  [Terrain.Forest]: ["Forest", 3],
  [Terrain.Hills]: ["Hills", 5],
  [Terrain.Mountains]: ["Mountains", 8],
};
const RIVER_CROSSING = -4;

function seatTerrain(state: GameState, county: number): number {
  return state.world.terrain[state.geo.counties[county]!.seat]!;
}

function countyHasRiver(state: GameState, county: number): boolean {
  const cells = state.geo.counties[county]!.cells;
  for (let i = 0; i < cells.length; i++) if (state.world.river[cells[i]!]) return true;
  return false;
}

export function sideArmies(state: GameState, b: Battle, side: 0 | 1): Army[] {
  return state.armies.filter((a) => a.battle === b.id && a.owner === b.owners[side]);
}

/** The best commander of a set of armies (highest martial). */
function leadCommander(state: GameState, armies: Army[]) {
  let best: ReturnType<typeof characterById>;
  for (const a of armies) {
    const c = characterById(state, a.commander);
    if (c?.alive && (!best || c.martial > best.martial)) best = c;
  }
  return best;
}

/** D-50: named advantage factors for one side. */
export function advantageFactors(state: GameState, county: number, armies: Army[], defending: boolean, roll: number): AdvantageFactor[] {
  const out: AdvantageFactor[] = [];
  const cmd = leadCommander(state, armies);
  const terrain = seatTerrain(state, county);
  if (cmd) out.push({ label: `Commander ${cmd.name}`, value: cmd.martial });
  const t = TERRAIN_DEFENCE[terrain];
  if (t && defending) out.push({ label: `${t[0]} (defending)`, value: t[1] });
  if (!defending && countyHasRiver(state, county)) out.push({ label: "River crossing", value: RIVER_CROSSING });
  if (cmd?.trait === "Hill Fighter" && (terrain === Terrain.Hills || terrain === Terrain.Mountains)) out.push({ label: "Hill Fighter", value: 6 });
  if (cmd?.trait === "Forest Fighter" && terrain === Terrain.Forest) out.push({ label: "Forest Fighter", value: 6 });
  if (armies[0]) out.push(...battleWeatherFactors(state, county, armies[0].owner, defending)); // v0.3
  out.push({ label: "Fortune (dice)", value: roll });
  return out;
}

export const advantageTotal = (f: AdvantageFactor[]) => f.reduce((s, x) => s + x.value, 0);

/** Advantage an army would have defending where it stands (army panel). */
export function advantage(state: GameState, a: Army): number {
  return advantageTotal(advantageFactors(state, a.county, [a], true, 0));
}

function counterMod(group: Group, enemy: Group[]): number {
  let countering = 0;
  for (const g of enemy) if (g.stats.counters.includes(group.type as never)) countering += g.men;
  if (!countering) return 1;
  return 1 - 0.5 * Math.min(1, countering / Math.max(group.men, 1));
}

function traitMul(state: GameState, armies: Army[], kind: "damage" | "loss"): number {
  const t = leadCommander(state, armies)?.trait;
  if (t === "Aggressive") return 1.15;
  if (t === "Cautious") return kind === "damage" ? 0.9 : 0.8;
  return 1;
}

function sideMen(armies: Army[]): number {
  return armies.reduce((s, a) => s + a.size, 0);
}

function sideMorale(armies: Army[]): number {
  const men = sideMen(armies);
  if (!men) return 0;
  return armies.reduce((s, a) => s + a.morale * a.size, 0) / men;
}

/** Damage dealt by `from` against `to` this day. */
function damage(state: GameState, from: Army[], to: Army[], advDiff: number): number {
  const enemy = to.flatMap((a) => groupsOf(state, a));
  let dmg = 0;
  for (const a of from) {
    for (const g of groupsOf(state, a)) dmg += g.men * g.stats.damage * counterMod(g, enemy) * (0.5 + a.morale * 0.5) * treasuryCombatFactor(state.realms[a.owner]!);
  }
  return dmg * (1 + ADVANTAGE_STEP * Math.max(0, advDiff)) * traitMul(state, from, "damage") * (0.85 + state.rng() * 0.3);
}

/** Spread damage over a side's groups by headcount; returns men lost. */
function absorb(state: GameState, armies: Army[], dmg: number): number {
  const total = sideMen(armies);
  if (!total) return 0;
  const lossMul = traitMul(state, armies, "loss");
  let lost = 0;
  for (const a of armies) {
    const before = a.size;
    for (const g of groupsOf(state, a)) {
      const men = Math.min(g.men, ((dmg * (g.men / total) * CASUALTY_K) / g.stats.toughness) * lossMul);
      applyGroupLoss(state, a, g, men);
    }
    recountArmy(state, a);
    const l = before - a.size;
    lost += l;
    a.morale = Math.max(0, a.morale - (l / Math.max(before, 1)) * 2.2);
  }
  return lost;
}

function pursuitPower(state: GameState, armies: Army[]): number {
  let p = 0;
  for (const a of armies) for (const g of groupsOf(state, a)) p += g.men * g.stats.pursuit;
  return p;
}

/** Join every hostile pair of armies sharing a county into battles. */
function startBattles(state: GameState): void {
  // Armies at sea can't be brought to battle (CK3: fights happen on land).
  const free = state.armies.filter((a) => !a.battle && a.state !== "routed" && a.size > 0 && !atSea(state, a));
  for (const a of free) {
    if (a.battle) continue;
    // Reinforce an ongoing battle in this county.
    const ongoing = state.battles.find((b) => b.county === a.county && b.owners.includes(a.owner) && atWar(state, b.owners[0], b.owners[1]));
    if (ongoing) {
      a.battle = ongoing.id;
      a.state = "battle";
      continue;
    }
    const foe = free.find((b) => b !== a && !b.battle && b.county === a.county && b.owner !== a.owner && atWar(state, a.owner, b.owner));
    if (!foe) continue;
    // The army that is moving (or arrived later) attacks; the settled one defends.
    const attacker = a.path.length || a.state === "moving" ? a : foe.path.length ? foe : a;
    const defender = attacker === a ? foe : a;
    const battle: Battle = {
      id: state.nextBattleId++,
      county: a.county,
      owners: [attacker.owner, defender.owner],
      phase: "maneuver",
      phaseDay: 0,
      days: 0,
      roll: [Math.floor(state.rng() * 7), Math.floor(state.rng() * 7)],
      advantage: [[], []],
      startMen: [0, 0],
      losses: [0, 0],
      loser: -1,
    };
    state.battles.push(battle);
    for (const x of free) {
      if (x.county === a.county && battle.owners.includes(x.owner) && !x.battle) {
        x.battle = battle.id;
        x.state = "battle";
      }
    }
    battle.startMen = [sideMen(sideArmies(state, battle, 0)), sideMen(sideArmies(state, battle, 1))];
    const owner = [attacker.owner, defender.owner];
    if (owner.includes(state.playerId)) {
      const other = state.realms[owner[0] === state.playerId ? owner[1]! : owner[0]!]!;
      state.events.push({ tick: state.tick, kind: "attacked", text: `Battle of ${countyName(state, battle.county)} against ${other.name}!`, realm: other.id, about: owner });
    }
  }
}

function endBattle(state: GameState, b: Battle): void {
  const loserSide = b.loser === -1 ? null : b.loser;
  const notes: string[] = [];
  for (const side of [0, 1] as const) {
    for (const a of sideArmies(state, b, side)) {
      a.battle = 0;
      if (loserSide === side) {
        const destroyed = a.size < MIN_ARMY;
        const fate = commanderFate(state, a.commander, destroyed);
        if (fate) {
          a.commander = 0;
          notes.push(fate);
        }
        if (destroyed) {
          notes.push(`An army of ${state.realms[a.owner]!.name} was wiped out.`);
          applyLosses(state, a, a.size);
        } else {
          notes.push(`${state.realms[a.owner]!.name}'s army retreats.`);
          routArmy(state, a);
        }
      } else {
        a.state = a.path.length ? "moving" : "idle";
        a.morale = Math.min(1, a.morale + 0.1);
      }
    }
  }
  state.reports.push({
    battle: b.id,
    tick: state.tick,
    county: b.county,
    owners: [b.owners[0], b.owners[1]],
    winner: loserSide === null ? 0 : b.owners[1 - loserSide]!,
    startMen: [b.startMen[0], b.startMen[1]],
    losses: [Math.round(b.losses[0]), Math.round(b.losses[1])],
    days: b.days,
    notes,
  });
  if (state.reports.length > 30) state.reports.shift();
  if (loserSide !== null) {
    const winner = b.owners[1 - loserSide]!;
    const loser = b.owners[loserSide]!;
    recordBattle(state, winner, loser, b.losses[1 - loserSide]!, b.losses[loserSide]!, Math.max(b.startMen[0], b.startMen[1]));
    const victim = state.realms[loser]!;
    victim.grudges[winner] = (victim.grudges[winner] ?? 0) + 50;
    if (b.owners.includes(state.playerId)) {
      const won = winner === state.playerId;
      const other = state.realms[won ? loser : winner]!;
      const [l0, l1] = b.losses.map((x) => Math.round(x));
      const ours = won ? (winner === b.owners[0] ? l0 : l1) : (loser === b.owners[0] ? l0 : l1);
      const theirs = won ? (loser === b.owners[0] ? l0 : l1) : (winner === b.owners[0] ? l0 : l1);
      state.events.push({
        tick: state.tick,
        kind: won ? "conquest" : "attacked",
        text: `${won ? "Victory" : "Defeat"} at ${countyName(state, b.county)} vs ${other.name} — we lost ${ours}, they lost ${theirs}.`,
        realm: other.id,
        about: [...b.owners],
      });
    }
  }
  state.battles = state.battles.filter((x) => x !== b);
}

/** Routing is handled by armies.ts (path home); injected to avoid a cycle. */
let routArmy: (state: GameState, a: Army) => void = () => undefined;
export function setRouter(fn: (state: GameState, a: Army) => void): void {
  routArmy = fn;
}

export function battlesTick(state: GameState): void {
  startBattles(state);
  for (const b of [...state.battles]) {
    const s0 = sideArmies(state, b, 0).filter((a) => a.size > 0);
    const s1 = sideArmies(state, b, 1).filter((a) => a.size > 0);
    if (!s0.length || !s1.length) {
      if (b.loser === -1) b.loser = s0.length ? 1 : 0;
      endBattle(state, b);
      continue;
    }
    b.days++;
    b.phaseDay++;
    b.advantage = [
      advantageFactors(state, b.county, s0, false, b.roll[0]),
      advantageFactors(state, b.county, s1, true, b.roll[1]),
    ];
    const diff = advantageTotal(b.advantage[0]) - advantageTotal(b.advantage[1]);

    if (b.phase === "pursuit") {
      const loser = b.loser === 0 ? s0 : s1;
      const winner = b.loser === 0 ? s1 : s0;
      // The broken side flees: a share of it is cut down each day, more with cavalry chasing.
      const men = sideMen(loser);
      const lost = Math.min(men * 0.4, men * 0.05 + pursuitPower(state, winner) * 0.003);
      for (const a of loser) applyLosses(state, a, (lost * a.size) / Math.max(men, 1));
      b.losses[b.loser as 0 | 1] += lost;
      if (b.phaseDay >= PURSUIT_DAYS) endBattle(state, b);
      continue;
    }

    const mul = b.phase === "maneuver" ? MANEUVER_DAMAGE : 1;
    const d0 = damage(state, s0, s1, diff) * mul;
    const d1 = damage(state, s1, s0, -diff) * mul;
    b.losses[0] += absorb(state, s0, d1);
    b.losses[1] += absorb(state, s1, d0);

    if (b.phase === "maneuver" && b.phaseDay >= MANEUVER_DAYS) {
      b.phase = "main";
      b.phaseDay = 0;
    } else if (b.phase === "main") {
      const broken0 = sideMen(s0) < MIN_ARMY || sideMorale(s0) < ROUT_MORALE;
      const broken1 = sideMen(s1) < MIN_ARMY || sideMorale(s1) < ROUT_MORALE;
      if (broken0 || broken1) {
        b.loser = broken0 && broken1 ? (sideMorale(s0) < sideMorale(s1) ? 0 : 1) : broken0 ? 0 : 1;
        b.phase = "pursuit";
        b.phaseDay = 0;
      }
    }
  }
}

/** Day-of-battle view for the UI. */
export function battleOf(state: GameState, id: number): Battle | undefined {
  return state.battles.find((b) => b.id === id);
}

export { sideMen, sideMorale };
