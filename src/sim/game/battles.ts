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
import { LEVY_EFFICIENCY } from "./units";
import { countyName } from "./counties";
import { atWar, recordBattle } from "./diplomacy";
import type { AdvantageFactor, Army, Battle, GameState } from "./types";
import { atSea } from "./routes";
import { battleWeatherFactors } from "./climate";

/** v0.4: battles run hour by hour — these are hours (manoeuvre, pursuit). */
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
/** A beaten side left with less than this share of the victors' men is wiped out, not routed. */
const WIPE_RATIO = 0.1;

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
  return 1 - 0.43 * Math.min(1, countering / Math.max(group.men, 1));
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

// ---------- v0.4 combat: the front line, quality over numbers ----------

/** Men per side who can fight at once on open ground; the rest wait behind and step in as the front falls. */
export const BASE_WIDTH = 2400;
const WIDTH_BY_TERRAIN: Record<number, number> = {
  [Terrain.Sand]: 0.9,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 0.7,
  [Terrain.Hills]: 0.7,
  [Terrain.Mountains]: 0.45,
};
/** Who takes the front first: armour and spears, then horse, then the levies behind. */
const FRONT_ORDER: Record<string, number> = { heavyInfantry: 0, spearmen: 1, knights: 2, heavyCavalry: 3, lightCavalry: 4, levy: 5, siegeEngines: 9 };
/** Ranged troops shoot from behind the line, up to this share of the width. */
const RANGED_WIDTH = 0.5;
/** Morale shock from charging horse in the first days (per day, scaled by the charging share of the front). */
const SHOCK_MORALE = 0.015;
const SHOCK_DAYS = 6;

/** How many men a side can put in the line here. */
export function combatWidth(state: GameState, county: number): number {
  const w = BASE_WIDTH * (WIDTH_BY_TERRAIN[seatTerrain(state, county)] ?? 1);
  return Math.round(countyHasRiver(state, county) ? w * 0.85 : w);
}

interface Engaged {
  army: Army;
  group: Group;
  men: number;
}

/** The men of a side in the fight today: melee up to the width in front order, ranged behind them. */
export function frontLine(state: GameState, armies: Army[], width: number): Engaged[] {
  const all: Engaged[] = [];
  for (const a of armies) for (const g of groupsOf(state, a)) all.push({ army: a, group: g, men: g.men });
  const melee = all.filter((e) => !e.group.stats.ranged).sort((x, y) => (FRONT_ORDER[x.group.type] ?? 9) - (FRONT_ORDER[y.group.type] ?? 9));
  const out: Engaged[] = [];
  let room = width;
  for (const e of melee) {
    if (room <= 0) break;
    const men = Math.min(e.men, room);
    out.push({ ...e, men });
    room -= men;
  }
  let shots = width * RANGED_WIDTH;
  for (const e of all.filter((x) => x.group.stats.ranged)) {
    if (shots <= 0) break;
    const men = Math.min(e.men, shots);
    out.push({ ...e, men });
    shots -= men;
  }
  return out;
}

const exp = (g: Group) => g.reg?.experience ?? 0;

/** Damage the front of one side deals this day (before advantage). */
function damage(state: GameState, from: Engaged[], to: Engaged[], advDiff: number, armies: Army[]): number {
  const enemy = to.map((e) => ({ ...e.group, men: e.men }));
  let dmg = 0;
  for (const e of from) {
    const st = e.group.stats;
    const levy = e.group.type === "levy" ? LEVY_EFFICIENCY : 1;
    // v0.4: troops that counter what stands in front of them strike it harder (spears against horse…).
    const countered = enemy.reduce((n, g) => n + (st.counters.includes(g.type as never) ? g.men : 0), 0);
    const counterBonus = 1 + 0.4 * Math.min(1, countered / Math.max(1, enemy.reduce((n, g) => n + g.men, 0)));
    dmg += e.men * st.damage * st.discipline * levy * counterBonus * (1 + exp(e.group) * 0.2) * counterMod(e.group, enemy) *
      (0.5 + e.army.morale * 0.5) * treasuryCombatFactor(state.realms[e.army.owner]!);
  }
  return dmg * (1 + ADVANTAGE_STEP * Math.max(0, advDiff)) * traitMul(state, armies, "damage") * (0.85 + state.rng() * 0.3);
}

/** The front takes the blow: losses by toughness, discipline and experience; morale falls with the dead. */
function absorb(state: GameState, armies: Army[], front: Engaged[], dmg: number, shock: number): number {
  const total = front.reduce((s, e) => s + e.men, 0);
  if (!total) return 0;
  const lossMul = traitMul(state, armies, "loss");
  const before = new Map(armies.map((a) => [a, a.size] as const));
  for (const e of front) {
    const st = e.group.stats;
    const men = Math.min(e.men, ((dmg * (e.men / total) * CASUALTY_K) / (st.toughness * st.discipline)) * (1 - exp(e.group) / 2) * lossMul);
    applyGroupLoss(state, e.army, e.group, men);
  }
  let lost = 0;
  for (const a of armies) {
    recountArmy(state, a);
    const b = before.get(a)!;
    const l = b - a.size;
    lost += l;
    // Undisciplined hosts lose heart faster; a cavalry charge shakes the line.
    const disc = groupsOf(state, a).reduce((s, g) => s + g.men * g.stats.discipline, 0) / Math.max(1, a.size);
    const steady = Math.sqrt(Math.max(0.5, disc));
    a.morale = Math.max(0, a.morale - ((l / Math.max(b, 1)) * 2.2) / steady - shock / steady);
  }
  return lost;
}

/** Flanking (EU5): a front much wider than the enemy's wraps around it — up to +50 % damage. */
function flankBonus(front: Engaged[], enemyFront: Engaged[]): number {
  const mine = front.reduce((s, e) => s + e.men, 0);
  const theirs = enemyFront.reduce((s, e) => s + e.men, 0);
  if (!theirs || mine <= theirs) return 1;
  return 1 + 0.5 * Math.min(1, (mine / theirs - 1) / 2);
}
/** Morale lost each day by a front that is surrounded (enemy front ≥ 1.5× its own). */
function surrounded(front: Engaged[], enemyFront: Engaged[]): number {
  const mine = front.reduce((s, e) => s + e.men, 0);
  const theirs = enemyFront.reduce((s, e) => s + e.men, 0);
  if (!mine || theirs < mine * 1.5) return 0;
  return 0.012 * Math.min(1, (theirs / mine - 1.5) / 3);
}

/** Charging horse per man of the enemy's front (0 none .. 1 a wall of knights); spears facing it blunt the charge. */
function shockOf(front: Engaged[], enemyFront: Engaged[]): number {
  const charge = front.reduce((s, e) => s + e.men * e.group.stats.shock, 0);
  const them = enemyFront.reduce((s, e) => s + e.men, 0);
  if (!them) return 0;
  const spears = enemyFront.reduce((s, e) => s + (e.group.stats.counters.includes("knights") ? e.men : 0), 0) / them;
  return Math.min(1, charge / them) * (1 - 0.8 * spears);
}

/** Regiments in the fight learn: experience rises each day of battle. */
function learn(front: Engaged[]): void {
  for (const e of front) if (e.group.reg) e.group.reg.experience = Math.min(1, (e.group.reg.experience ?? 0) + 0.008);
}

function pursuitPower(state: GameState, armies: Army[]): number {
  let p = 0;
  for (const a of armies) for (const g of groupsOf(state, a)) p += g.men * g.stats.pursuit;
  return p;
}

/** v0.4: a routed army caught by an enemy host is cut down while it flees. */
function catchRouted(state: GameState): void {
  for (const r of state.armies) {
    if (r.state !== "routed" || r.size <= 0 || r.fleet) continue;
    if (r.caughtTick !== undefined && state.tick - r.caughtTick < 7) continue;
    const hunter = state.armies.find((e) => e.owner !== r.owner && e.county === r.county && e.state !== "routed" && !e.battle && e.size >= r.size * 0.5 && atWar(state, e.owner, r.owner));
    if (!hunter) continue;
    // v0.5 fix: a caught rout loses a share of its men (more to horsemen), not every man.
    r.caughtTick = state.tick;
    const share = Math.min(0.5, 0.2 + pursuitPower(state, [hunter]) / Math.max(1, r.size) * 0.01);
    const men = Math.round(r.size * share);
    applyLosses(state, r, men);
    if (r.owner === state.playerId || hunter.owner === state.playerId) {
      state.events.push({ tick: state.tick, kind: r.owner === state.playerId ? "attacked" : "conquest", text: `${state.realms[r.owner]!.name}'s fleeing army is caught at ${countyName(state, r.county)}: ${men} men are cut down.`, realm: hunter.owner, about: [r.owner, hunter.owner] });
    }
  }
}

/** Join every hostile pair of armies sharing a county into battles. */
function startBattles(state: GameState): void {
  catchRouted(state);
  // Armies at sea can't be brought to battle (CK3: fights happen on land).
  const free = state.armies.filter((a) => !a.battle && a.state !== "routed" && a.size > 0 && !atSea(state, a) && !a.fleet);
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
  // Stackwipe only when the beaten side is truly crushed — a tenth of the victors or less (v0.5 fix: breaking
  // early used to wipe whole armies, so 1,300 men could vanish against 700). Otherwise it retreats.
  const winnerMen = loserSide === null ? 0 : sideMen(sideArmies(state, b, (1 - loserSide) as 0 | 1));
  const crushed = loserSide !== null && sideMen(sideArmies(state, b, loserSide)) < winnerMen * WIPE_RATIO;
  for (const side of [0, 1] as const) {
    for (const a of sideArmies(state, b, side)) {
      a.battle = 0;
      if (loserSide === side) {
        const destroyed = a.size < MIN_ARMY || crushed;
        const fate = commanderFate(state, a.commander, destroyed);
        if (fate) {
          a.commander = 0;
          notes.push(fate);
        }
        if (destroyed) {
          notes.push(`An army of ${state.realms[a.owner]!.name} was wiped out.`);
          applyLosses(state, a, a.size);
        } else {
          notes.push(b.phaseBroken === "maneuver"
            ? `${state.realms[a.owner]!.name}'s army broke before the lines closed (its morale gave way) and retreats.`
            : `${state.realms[a.owner]!.name}'s army retreats.`);
          routArmy(state, a);
        }
      } else {
        a.state = a.path.length ? "moving" : "idle";
        a.morale = Math.min(1, a.morale + 0.1);
        // v0.4: victory teaches more than any drill.
        for (const g of groupsOf(state, a)) if (g.reg) g.reg.experience = Math.min(1, (g.reg.experience ?? 0) + 0.05);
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
      // The broken side flees: a share of it is cut down each hour, more with cavalry chasing (v0.5: hourly rates, was per day).
      const men = sideMen(loser);
      const lost = Math.min(men * 0.06, men * 0.015 + pursuitPower(state, winner) * 0.0008);
      for (const a of loser) applyLosses(state, a, (lost * a.size) / Math.max(men, 1));
      b.losses[b.loser as 0 | 1] += lost;
      if (b.phaseDay >= PURSUIT_DAYS) endBattle(state, b);
      continue;
    }

    const mul = b.phase === "maneuver" ? MANEUVER_DAMAGE : 1;
    // v0.4: only the front line fights; ranged troops shoot from behind it.
    const width = combatWidth(state, b.county);
    const f0 = frontLine(state, s0, width);
    const f1 = frontLine(state, s1, width);
    const d0 = damage(state, f0, f1, diff, s0) * mul * flankBonus(f0, f1);
    const d1 = damage(state, f1, f0, -diff, s1) * mul * flankBonus(f1, f0);
    const charging = b.days <= SHOCK_DAYS ? SHOCK_MORALE : 0;
    b.losses[0] += absorb(state, s0, f0, d1, shockOf(f1, f0) * charging + surrounded(f0, f1));
    b.losses[1] += absorb(state, s1, f1, d0, shockOf(f0, f1) * charging + surrounded(f1, f0));
    learn(f0);
    learn(f1);

    if (b.phase === "maneuver" && (sideMen(s0) < MIN_ARMY || sideMen(s1) < MIN_ARMY || sideMorale(s0) < ROUT_MORALE || sideMorale(s1) < ROUT_MORALE)) {
      // Broken before the lines closed: the side gives way and flees (pursued like any rout).
      b.loser = sideMorale(s0) < sideMorale(s1) ? 0 : 1;
      b.phaseBroken = "maneuver";
      b.phase = "pursuit";
      b.phaseDay = 0;
    } else if (b.phase === "maneuver" && b.phaseDay >= MANEUVER_DAYS) {
      b.phase = "main";
      b.phaseDay = 0;
    } else if (b.phase === "main") {
      const broken0 = sideMen(s0) < MIN_ARMY || sideMorale(s0) < ROUT_MORALE;
      const broken1 = sideMen(s1) < MIN_ARMY || sideMorale(s1) < ROUT_MORALE;
      if (broken0 || broken1) {
        b.loser = broken0 && broken1 ? (sideMorale(s0) < sideMorale(s1) ? 0 : 1) : broken0 ? 0 : 1;
        b.phaseBroken = "main";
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
