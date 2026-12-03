// AI (D-20, D-30, D-47, D-62): kingdoms colonise unclaimed counties, invest
// (settlements, regiments, buildings), sign pacts with friends and declare
// wars with a casus belli. At war their armies liberate occupied land, then
// march on the war goal and other enemy counties. Minor polities only defend.
import { UPKEEP_PER_MAN, maxPopulation } from "./economy";
import { armyQuality } from "./quality";
import { armiesOf, assault, assaultBlocker, availableLevies, disbandArmy, garrison, maxArmies, mergeArmies, orderMove, raiseArmy } from "./armies";
import { SHIPS, buildShip, fleetsOf, isPort, shipBlocker, shipCount } from "./navy";
import { bestHoldingCell, buildBlocker, buyBlocker, buyRegiment, foundHolding, holdingBlocker, holdingCost, regimentCap, ownRegiments, holdingsOfRealm, startBuilding, upgradeBlocker, upgradeHolding } from "./actions";
import { countiesOf, levyCap } from "./counties";
import { bestFreeCommander } from "./characters";
import { recountArmy } from "./armyUnits";
import { bandUpkeep, bandsOf, dismissBand, hireBand, hireBlocker, hireCost, mercBands } from "./mercs";
import { blocOf, borderingRealms, claimBlocker, claimCost, countiesOfRealm, countyDistance, startClaim, topLiege, vassalsOf } from "./territory";
import { UNITS } from "./units";
import { isSite } from "./sites";
import { FIELD_COST, fieldBlocker, startFields } from "./fields";
import { CASTLE_COST, castlesOf, shieldedCasillas, standingCastle } from "./castles";
import { HOLDING_UPGRADE, MAX_LEVEL, districtCost, districtsOf, levelOf } from "./districts";
import { allies, casusBelli, cbGoal, declareBlocker, declareWar, opinion, pactBetween, pactBlocker, proposePact, realmStrength, sideOf, WAR_REACH, warsOf } from "./diplomacy";
import { casillasOf, foreignInReach } from "./ownership";
import { IMPROVEMENTS, buildImprovement, improveBlocker, improvementEffect, improvementOptions, type ImprovementId } from "./improvements";
import { supplyDays } from "./supply";
import { TITLE_COST, createTitle, titleBlocker } from "./duchies";
import { DUCHY_COST, createDuchy, duchyBlocker } from "./titles";
import { EMPIRE_COST, KINGDOM_COST, claimHighBlocker, claimHighTitle, createHighTitle, highBlocker, highTitleList } from "./highTitles";
import { ABSORB_GOLD_PER_COUNTY, absorbBlocker, absorbVassal, grantBlocker, grantCounty, offerVassalage, offerVassalageBlocker } from "./vassals";
import { domainLimit } from "./economy";
import { charactersOf } from "./characters";
import type { ShipType, Army, BuildingId, CasusBelli, GameState, Realm, RegimentType } from "./types";
import { buildRoad, roadCost, roadLevel } from "./roads";
import { MinHeap } from "./heap";

export const BOT_THINK_INTERVAL = 6; // days
const WAR_LEVY_READY = 0.5;
const WAR_LEVY_SHARE = 0.8;
const STANDING_LEVY_SHARE = 0.3;
const EMERGENCY_LEVY_SHARE = 1;
const MAX_UPKEEP_SHARE = 0.85;
const THREAT_RANGE = 90; // px (~360 km)
const PLAYER_GRACE_DAYS = 730;
const SCENARIO_CALM_DAYS = 120;
const WAR_REST_DAYS = 365;

const AI_BUY_ORDER: RegimentType[] = ["spearmen", "archers", "heavyInfantry", "siegeEngines", "lightCavalry", "heavyCavalry", "spearmen", "archers"];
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
      // v0.5 (user: AI expansion looked erratic): grow compact — land touching much of ours, near the capital.
      const touching = g.neighbors.filter((x) => state.countyOwner[x] === realm.id).length;
      const cap = realm.capital >= 0 ? state.geo.counties[realm.capital]! : g;
      const far = Math.hypot(g.x - cap.x, g.y - cap.y);
      const score = g.fertility + state.counties[nb]!.development * 2 + (isSite(state, nb) ? 12 : 0) + touching * 5 - far / 8 + state.rng() * 2;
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
  // v0.5: towns go anywhere they keep their distance; good sites first, then the richest land.
  const worth = (c: { id: number; development: number }) => (isSite(state, c.id) ? 3 : 0) + state.geo.counties[c.id]!.fertility + c.development / 10;
  const rural = countiesOf(state, realm.id)
    .filter((c) => c.holdings.length === 0)
    .sort((a, b) => worth(b) - worth(a));
  for (const c of rural.slice(0, 30)) {
    const cell = bestHoldingCell(state, c.id);
    if (cell >= 0 && !holdingBlocker(state, realm, c.id, cell)) {
      return foundHolding(state, realm, c.id, cell, state.rng() < 0.7 ? "city" : "temple");
    }
  }
  return false;
}

/** v0.5: clear fields on the richest unworked land next to our towns. */
function tryFields(state: GameState, realm: Realm, reserve: number): boolean {
  if (realm.gold < FIELD_COST + reserve) return false;
  let best = -1;
  let bestF = -1;
  for (const c of countiesOfRealm(state, realm.id)) {
    const f = state.geo.counties[c]!.fertility;
    if (f > bestF && !fieldBlocker(state, realm, c)) {
      bestF = f;
      best = c;
    }
  }
  return best >= 0 && startFields(state, realm, best);
}

/** v0.5: a castle on an exposed border casilla not yet shielded by another; about one per 30 casillas. */
function tryCastle(state: GameState, realm: Realm, reserve: number): boolean {
  if (realm.counties < 15 || realm.gold < CASTLE_COST + reserve * 2) return false;
  if (castlesOf(state, realm.id).length >= Math.floor(realm.counties / 30)) return false;
  let best = -1;
  let bestScore = -Infinity;
  const shielded = shieldedCasillas(state);
  for (const c of countiesOfRealm(state, realm.id)) {
    const g = state.geo.counties[c]!;
    const foreign = g.neighbors.filter((nb) => state.countyOwner[nb] && state.countyOwner[nb] !== realm.id).length;
    if (!foreign || shielded.has(c)) continue;
    const score = foreign + (state.world.terrain[g.seat] === 6 ? 2 : 0) + state.rng();
    if (score > bestScore && !holdingBlocker(state, realm, c, g.seat, "castle")) {
      bestScore = score;
      best = c;
    }
  }
  return best >= 0 && foundHolding(state, realm, best, state.geo.counties[best]!.seat, "castle");
}

/** D-47: spend gold — new counties first, then men-at-arms, then buildings. */
/** v0.5.0: improvements that work a cell's own resource harder first, then ones that add a second output. */
function tryImprove(state: GameState, realm: Realm, budget: number): boolean {
  if (budget < 50) return false;
  let best: { cell: number; id: ImprovementId; boost: boolean } | null = null;
  for (const c of casillasOf(state, realm.id)) {
    const k = state.counties[c]!;
    if (k.improvement || (!k.worked && !k.holdings.length)) continue;
    for (const id of improvementOptions(state, c)) {
      if (IMPROVEMENTS[id].cost > budget || improveBlocker(state, realm, c, id)) continue;
      const boost = improvementEffect(state, c, id) === "boost";
      if (!best || (boost && !best.boost)) best = { cell: c, id, boost };
      break;
    }
    if (best?.boost) break;
  }
  return !!best && buildImprovement(state, realm, best.cell, best.id);
}

function invest(state: GameState, realm: Realm): void {
  const reserve = 120;
  // v0.5 casillas: settling land never ends, so it must not starve settlements and a standing force.
  if (holdingsOfRealm(state, realm.id) < domainLimit(state, realm) && tryFoundHolding(state, realm, reserve)) return;
  if (tryFields(state, realm, reserve)) return; // towns grow only on the land they work
  const want = Math.max(2, Math.floor(regimentCap(state, realm) * 0.6));
  const have = ownRegiments(state, realm.id).length;
  // Gold being saved up for a settlement or a regiment: settlers only get what is left over.
  // Only the cheapest of the two is set aside, so a poor young crown still sends settlers now and then.
  let saving = Infinity;
  if (holdingsOfRealm(state, realm.id) < Math.ceil(domainLimit(state, realm) / 2)) saving = holdingCost(state, realm);
  if (have < want) {
    const t = AI_BUY_ORDER[have % AI_BUY_ORDER.length]!;
    if (realm.upkeep + UNITS[t].upkeep <= realm.income * MAX_UPKEEP_SHARE) {
      if (realm.gold > UNITS[t].cost + reserve && !buyBlocker(state, realm, t)) {
        buyRegiment(state, realm, t);
        return;
      }
      saving = Math.min(saving, UNITS[t].cost);
    }
  }
  if (saving === Infinity) saving = 0;
  if (state.rng() < 0.3 && tryImprove(state, realm, realm.gold - reserve - saving)) return;
  if (realm.gold > claimCost(realm) + reserve + saving && tryClaim(state, realm)) return;
  if (tryCastle(state, realm, reserve)) return;
  if (tryFoundHolding(state, realm, reserve)) return;
  // v0.4 navy: a coastal crown keeps a small fleet at its capital — warships to guard, transports to carry.
  if (realm.capital >= 0 && isPort(state, realm.capital) && realm.counties >= 25) {
    const ships = fleetsOf(state, realm.id).reduce((s, f) => s + shipCount(f), 0);
    const want = Math.min(8, 2 + Math.floor(realm.counties / 50));
    const type: ShipType = ships % 3 === 2 ? "transport" : "warship";
    if (ships < want && realm.gold > SHIPS[type].cost + reserve * 2 + claimCost(realm) && !shipBlocker(state, realm, realm.capital, type)) {
      buildShip(state, realm, realm.capital, type);
      return;
    }
  }
  const owned = ownRegiments(state, realm.id).length;
  const next = AI_BUY_ORDER[owned % AI_BUY_ORDER.length]!;
  const affordableUpkeep = realm.upkeep + UNITS[next].upkeep <= realm.income * MAX_UPKEEP_SHARE;
  if (affordableUpkeep && realm.gold > UNITS[next].cost + reserve + claimCost(realm) && !buyBlocker(state, realm, next)) {
    buyRegiment(state, realm, next);
    return;
  }
  // Districts compete with settlers only through the reserve: a crown that waits for its next claim still builds (v0.4).
  const spare = realm.gold - reserve * 2;
  for (const county of countiesOf(state, realm.id)) {
    for (const h of county.holdings) {
      if (h.daysLeft > 0 || h.works) continue;
      for (const b of AI_BUILD_ORDER) {
        const level = (districtsOf(h).find((d) => d.id === b)?.level ?? 0) + 1;
        if (level <= MAX_LEVEL && spare > districtCost(b, level).cost && !buildBlocker(state, realm, county.id, b, h.id)) {
          startBuilding(state, realm, county.id, b, h.id);
          return;
        }
      }
      const next = levelOf(h) + 1;
      if (next <= MAX_LEVEL && spare > HOLDING_UPGRADE[next]!.cost && !upgradeBlocker(state, realm, county.id, h.id)) {
        upgradeHolding(state, realm, county.id, h.id);
        return;
      }
    }
  }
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

/** Realms at war with `realm` (either side of any of its wars). */
function enemiesOf(state: GameState, realm: number): Set<number> {
  const out = new Set<number>();
  for (const w of warsOf(state, realm)) for (const e of sideOf(w, realm) === 0 ? w.defenders : w.attackers) out.add(e);
  return out;
}

/**
 * v0.6 R5: a crown at war with gold to spare buys a free company and marches it out at once;
 * at peace it lets them go. Only the rich can: hiring plus three months' pay, and a reserve.
 */
function hireSellswords(state: GameState, realm: Realm): void {
  const mine = bandsOf(state, realm.id);
  if (!enemiesOf(state, realm.id).size) {
    for (const b of mine) dismissBand(state, b);
    return;
  }
  if (mine.length || state.rng() > 0.3) return;
  const band = mercBands(state)
    .filter((b) => !hireBlocker(state, realm, b) && realm.gold > hireCost(b) + bandUpkeep(b) * 3 + 150)
    .sort((a, b) => b.men - a.men)[0];
  if (!band) return;
  const regs = hireBand(state, realm, band);
  if (!regs.length) return;
  // Join the army already on our land (not a new army slot), else march out as one; else wait for the next levy.
  const host = armiesOf(state, realm.id).find((a) => !a.battle && a.state !== "routed" && state.countyOwner[a.county] === realm.id);
  if (host) {
    for (const r of regs) {
      r.army = host.id;
      host.regiments.push(r.id);
    }
    recountArmy(state, host);
  } else raiseArmy(state, realm.id, realm.capital, { levyShare: 0, regiments: regs.map((r) => r.id), commander: bestFreeCommander(state, realm.id) });
}

/** Minor polities: call up every levy when an enemy invades, chase it, stand down after. */
/** v0.4: no army smaller than this takes the field on purpose. */
const MIN_FIELD_ARMY = 120;
/** Fighting power of an army: men weighted by quality (quality.ts), and morale. */
function armyPower(state: GameState, a: Army): number {
  return a.size * armyQuality(state, a) * (0.5 + a.morale * 0.5);
}

function minorDefend(state: GameState, realm: Realm): void {
  const enemies = enemiesOf(state, realm.id);
  const invader = state.armies.find((e) => enemies.has(e.owner) && e.state !== "routed" && state.countyOwner[e.county] === realm.id);
  const mine = armiesOf(state, realm.id);
  // v0.4: only take the field with a fighting chance; otherwise the levies stay behind the walls.
  if (invader && !mine.length && realm.capital >= 0 && availableLevies(state, realm.id) >= Math.max(MIN_FIELD_ARMY, armyPower(state, invader) * 0.5)) {
    raiseArmy(state, realm.id, realm.capital, { levyShare: 1, regiments: [], commander: bestFreeCommander(state, realm.id), emergency: true });
    return;
  }
  for (const army of mine) {
    if (army.state !== "idle") continue;
    if (invader && armyPower(state, army) >= armyPower(state, invader) * 0.7) moveTo(state, army, invader.county);
    else if (invader) continue; // outmatched: hold where we are
    else if (!disbandArmy(state, army) && realm.capital >= 0) moveTo(state, army, realm.capital);
  }
}

/** A stable 0.3..1 temperament per realm: how hungry for land it is. */
const expansionism = (id: number) => 0.3 + 0.7 * ((id * 0.6180339887) % 1);

/**
 * D-62: a kingdom at peace weighs each neighbour —
 * 0.45·military advantage + 0.30·hostility + 0.25·expansionism — and declares
 * above 0.55 (subjugating minors, or a border war for its best county).
 */
function considerWar(state: GameState, realm: Realm): void {
  if (warsOf(state, realm.id).length || maxPopulation(realm, state) <= 0) return;
  // v0.6: a scenario opens in peace (audit: ten crowns went to war in its first month, before the player could look round).
  if (state.scenario && state.tick < SCENARIO_CALM_DAYS) return;
  // v0.6: a crown rests a year after a war (audit: crowns were at war all the time and the world bled people).
  if (realm.peaceSince !== undefined && state.tick - realm.peaceSince < WAR_REST_DAYS) return;
  if (state.rng() > 0.3) return; // a few times a season, staggered
  if (realm.gold < -50) return; // no new wars in debt
  const mine = Math.max(100, realmStrength(state, realm.id) + availableLevies(state, realm.id));
  const ambition = expansionism(realm.id);
  let best: { target: number; cb: CasusBelli; score: number } | null = null;
  for (const [id, dist] of neighbourRealms(state, realm.id)) {
    if (id === state.playerId && state.tick < PLAYER_GRACE_DAYS) continue;
    if (declareBlocker(state, realm.id, id)) continue;
    // D-69: a weak minor may swear fealty without a fight.
    const t = state.realms[id]!;
    if (t.kind === "minor" && state.rng() < 0.4 && !offerVassalageBlocker(state, realm, t)) {
      offerVassalage(state, realm, t);
      return;
    }
    const busy = warsOf(state, id).length > 0;
    const theirs = Math.max(
      100,
      realmStrength(state, id) + availableLevies(state, id) * (busy ? 0.5 : 1) + allies(state, id).reduce((s, a) => s + realmStrength(state, a), 0),
    );
    const military = Math.max(0, Math.min(1, (mine / theirs - 0.7) / 1.5));
    const hostility = Math.max(0, Math.min(1, -opinion(state, realm.id, id) / 60));
    // v0.5 opportunism: a rival already at war, in debt or starving is a target; far land less so.
    const weak = (busy ? 0.15 : 0) + (t.gold < 0 ? 0.1 : 0) + ((t.foodAcc?.missing ?? 0) > 0 ? 0.05 : 0);
    const score = 0.4 * military + 0.25 * hostility + 0.3 * ambition + weak - 0.03 * (dist - 1) + (t.kind === "minor" ? 0.05 : 0);
    if (military <= 0.05 || score <= 0.45 || (best && score <= best.score)) continue;
    const cbs = casusBelli(state, realm.id, id);
    let cb: CasusBelli | undefined = cbs.find((c) => c.kind === "duchy") ?? cbs.find((c) => c.kind === "subjugate");
    if (!cb) {
      let bestF = -Infinity;
      for (const c of cbs) {
        if (c.kind !== "county" && c.kind !== "march") continue;
        let f = c.kind === "march" ? -20 : 0;
        for (const cas of cbGoal(state, id, c)) {
          const k = state.counties[cas]!;
          f += state.geo.counties[cas]!.fertility * 10 + k.development * 0.5 + k.holdings.length * 30;
        }
        if (f > bestF) {
          bestF = f;
          cb = c;
        }
      }
    }
    if (cb) best = { target: id, cb, score };
  }
  if (best) declareWar(state, realm.id, best.target, best.cb);
}

/** Independent realms whose land lies within reach of ours (bordering or across a little wild land), by distance. */
function neighbourRealms(state: GameState, id: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const [c, d] of foreignInReach(state, blocOf(state, id), WAR_REACH)) {
    const top = topLiege(state, state.countyOwner[c]!);
    if (top !== id && (out.get(top) ?? Infinity) > d) out.set(top, d);
  }
  return out;
}

/** D-69: titles, grants and absorption — the feudal housekeeping of an AI kingdom. */
function manageRealm(state: GameState, realm: Realm): void {
  if (state.rng() > 0.25) return;
  // v0.5: form a duchy from four or more neighbouring counties of ours.
  if (realm.gold > DUCHY_COST + 150) {
    for (const t of state.countyTitles) {
      if (t.holder !== realm.id || duchyBlocker(state, realm, t.id)) continue;
      createDuchy(state, realm, t.id);
      return;
    }
  }
  // v0.5: proclaim a kingdom from two duchies, an empire from two kingdoms.
  for (const tier of ["empire", "kingdom"] as const) {
    if (realm.gold > (tier === "kingdom" ? KINGDOM_COST : EMPIRE_COST) + 200 && !highBlocker(state, realm, tier)) {
      createHighTitle(state, realm, tier);
      return;
    }
  }
  for (const tier of ["kingdom", "empire"] as const) {
    for (const t of highTitleList(state, tier)) {
      if (!t.holder && !claimHighBlocker(state, realm, tier, t) && realm.gold > (tier === "kingdom" ? KINGDOM_COST : EMPIRE_COST) + 150) {
        claimHighTitle(state, realm, tier, t);
        return;
      }
    }
  }
  for (const d of state.duchies) {
    if (realm.gold > TITLE_COST + 150 && !titleBlocker(state, realm, d)) {
      createTitle(state, realm, d);
      return;
    }
  }
  for (const v of vassalsOf(state, realm.id)) {
    const vr = state.realms[v]!;
    if (realm.gold > vr.counties * ABSORB_GOLD_PER_COUNTY + 200 && !absorbBlocker(state, realm, vr)) {
      absorbVassal(state, realm, vr);
      return;
    }
  }
  // Over the domain limit: grant the farthest settled county to a free knight.
  const held = holdingsOfRealm(state, realm.id); // v0.5: towns and temples only
  if (held < domainLimit(state, realm) + 2 || realm.capital < 0) return;
  const knight = charactersOf(state, realm.id).find((c) => c.role === "knight" && !c.army);
  if (!knight || charactersOf(state, realm.id).filter((c) => c.role === "knight").length < 2) return;
  const far = countiesOf(state, realm.id)
    .filter((c) => c.holdings.length && c.id !== realm.capital)
    .sort((a, b) => countyDistance(state, b.id, realm.capital) - countyDistance(state, a.id, realm.capital))[0];
  if (far && !grantBlocker(state, realm, far.id, knight.id)) grantCounty(state, realm, far.id, knight.id);
}

/** D-60: kingdoms that like each other sign non-aggression pacts, then alliances. */
/**
 * v0.5: rulers seek trade agreements with those at the other end of their markets' trade routes —
 * without one, no caravans run between them (user 2026-12-02).
 */
function seekTrade(state: GameState, realm: Realm, chance: number): boolean {
  if (realm.liege || state.rng() > chance) return false;
  const markets = state.markets ?? [];
  for (const r of state.tradeRoutes ?? []) {
    const ha = state.countyOwner[markets[r.a]!.centre]!, hb = state.countyOwner[markets[r.b]!.centre]!;
    const other = ha === realm.id ? hb : hb === realm.id ? ha : 0;
    if (!other || other === state.playerId || r.open) continue;
    const top = topLiege(state, other);
    if (top === realm.id || pactBetween(state, realm.id, top, "trade") || pactBlocker(state, realm.id, top, "trade")) continue;
    proposePact(state, realm.id, top, "trade");
    return true;
  }
  return false;
}

function considerPacts(state: GameState, realm: Realm): void {
  if (seekTrade(state, realm, 0.3)) return;
  if (state.rng() > 0.08) return;
  const near = borderingRealms(state, realm.id);
  for (const other of state.realms) {
    // Kingdoms deal with kingdoms; with the minor lords on their borders, trade only.
    if (!other?.alive || other.id === realm.id || other.id === state.playerId || other.liege) continue;
    if (other.kind !== "kingdom" && !near.has(other.id)) continue;
    const id = other.id;
    const both = Math.min(opinion(state, realm.id, id), opinion(state, id, realm.id));
    // Neighbours sign non-aggression pacts; anyone sharing an enemy may ally; trade agreements are easy.
    const kind = !pactBetween(state, realm.id, id, "alliance") && both >= 20 ? "alliance"
      : near.has(id) && !pactBetween(state, realm.id, id, "nap") && !pactBetween(state, realm.id, id, "alliance") && both >= -10 ? "nap"
      : !pactBetween(state, realm.id, id, "trade") && both >= -25 ? "trade" : null;
    if (kind && !pactBlocker(state, realm.id, id, kind)) {
      proposePact(state, realm.id, id, kind);
      return;
    }
  }
}

/** Where should our armies go? Liberate our land first, then the war goal, then any enemy county. */
function warTargets(state: GameState, realm: Realm): { county: number; weight: number }[] {
  const out: { county: number; weight: number }[] = [];
  const enemies = enemiesOf(state, realm.id);
  if (!enemies.size) return out;
  const goals = new Set<number>();
  const shielded = shieldedCasillas(state);
  for (const w of warsOf(state, realm.id)) if (sideOf(w, realm.id) === 0) for (const c of w.goal) goals.add(c);
  for (let c = 0; c < state.countyOwner.length; c++) {
    const owner = state.countyOwner[c]!;
    const occ = state.counties[c]!.occupier;
    if (owner === realm.id && occ && enemies.has(occ)) out.push({ county: c, weight: 0.4 });
    else if (enemies.has(owner) && !(occ && !enemies.has(occ))) {
      // v0.5: land shielded by a castle can't be taken — go for the castle itself first.
      if (shielded.has(c)) continue;
      const castle = standingCastle(state.counties[c]!) ? 0.3 : 1;
      out.push({ county: c, weight: (goals.has(c) ? 0.5 : 1) * castle });
    }
  }
  return out;
}

/** Targets an army found no way to (a failed search walks the whole map): skipped for a while. */
const NO_WAY_DAYS = 60;
/** Weighted A* for AI marches: the heuristic assumes ship speed, so plain A* searched almost the whole map. */
const AI_PATH_GREED = 3;
/** …and gives up after this many cells searched: a failed search walked the whole reachable map (~120 ms). */
const AI_PATH_NODES = 5000;
function moveTo(state: GameState, army: Army, county: number): boolean {
  const m = (state.aiNoWay ??= {}); // in the state, so a loaded game decides the same
  const key = `${army.id}:${county}`;
  const t = m[key];
  if (t !== undefined && state.tick - t < NO_WAY_DAYS) return false;
  if (orderMove(state, army, county, AI_PATH_GREED, AI_PATH_NODES)) return true;
  if (army.state !== "routed" && !army.battle) m[key] = state.tick;
  return false;
}

/** B7 (v0.4.1): forget old "no way there" notes once a week. */
function tidyNoWay(state: GameState): void {
  const m = state.aiNoWay;
  if (!m || state.tick % 7 !== 0) return;
  for (const k of Object.keys(m)) if (state.tick - m[k]! >= NO_WAY_DAYS) delete m[k];
}

function commandArmies(state: GameState, realm: Realm): void {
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
  const enemies = enemiesOf(state, realm.id);
  const threats: Army[] = state.armies.filter(
    (e) => enemies.has(e.owner) && e.state !== "routed" && own.some((c) => countyDistance(state, c, e.county) <= THREAT_RANGE),
  );
  const free = mine.filter((a) => a.state !== "siege");
  for (const threat of threats) {
    if (!free.length) break;
    free.sort((a, b) => countyDistance(state, a.county, threat.county) - countyDistance(state, b.county, threat.county));
    const army = free.shift()!;
    if (armyPower(state, army) > armyPower(state, threat) * 0.9) moveTo(state, army, threat.county);
  }
  const targets = warTargets(state, realm);
  for (const army of free) {
    // v0.5 supply: an army starving or nearly out of food, and not foraging, falls back home to refill.
    if ((army.supplyState === "starving" || (supplyDays(army) < 8 && army.supplyState === "cut")) && realm.capital >= 0 && state.countyOwner[army.county] !== realm.id) {
      if (army.path[army.path.length - 1] !== realm.capital) moveTo(state, army, realm.capital);
      continue;
    }
    if (army.state !== "idle") continue;
    if (targets.length) {
      const ranked = targets
        .map((t) => ({ c: t.county, d: countyDistance(state, army.county, t.county) * t.weight }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 4);
      for (const t of ranked) {
        // v0.4: never walk into a stronger host; pick another target or wait.
        const there = state.armies.filter((e) => enemies.has(e.owner) && e.county === t.c && e.state !== "routed").reduce((s, e) => s + armyPower(state, e), 0);
        if (there > armyPower(state, army) * 0.8) continue;
        if (moveTo(state, army, t.c)) break;
      }
    } else if (state.countyOwner[army.county] !== realm.id && realm.capital >= 0) {
      moveTo(state, army, realm.capital);
    } else if (!enemies.size && !army.regiments.length && state.rng() < 0.15) {
      disbandArmy(state, army); // peace: send the levies home now and then
    }
  }
}

/** D-35, D-47: CK3-style call-ups from county levies plus home regiments — for wars and emergencies. */
function mobilise(state: GameState, realm: Realm): void {
  if (realm.capital < 0) return;
  const count = armiesOf(state, realm.id).length;
  const levies = availableLevies(state, realm.id);
  const levyCapTotal = countiesOf(state, realm.id).reduce((s, c) => s + levyCap(state, c), 0);
  const regiments = homeRegimentIds(state, realm.id);
  const commander = bestFreeCommander(state, realm.id);
  const enemies = enemiesOf(state, realm.id);
  const invader = state.armies.find((e) => enemies.has(e.owner) && e.state !== "routed" && state.countyOwner[e.county] === realm.id);
  if (invader && count < maxArmies(realm) + 1 && levies + regiments.length * 100 > Math.max(MIN_FIELD_ARMY * 1.5, armyPower(state, invader) * 0.5)) {
    const at = nearestCountyOf(state, realm.id, invader.county);
    raiseArmy(state, realm.id, at, { levyShare: EMERGENCY_LEVY_SHARE, regiments, commander, emergency: true });
    return;
  }
  if (count >= maxArmies(realm)) return;
  const affordable = (share: number) =>
    realm.upkeep + levies * share * UPKEEP_PER_MAN <= Math.max(realm.income, 1) * MAX_UPKEEP_SHARE || realm.gold > 300;
  const wantsWar = enemies.size > 0 && levies > levyCapTotal * WAR_LEVY_READY && affordable(WAR_LEVY_SHARE);
  const wantsStanding = count === 0 && state.tick > 120 && regiments.length > 0 && affordable(STANDING_LEVY_SHARE);
  if (!wantsWar && !wantsStanding) return;
  const front = warTargets(state, realm)[0]?.county;
  const rally = front !== undefined ? nearestCountyOf(state, realm.id, front) : realm.capital;
  raiseArmy(state, realm.id, rally >= 0 ? rally : realm.capital, {
    levyShare: wantsWar ? WAR_LEVY_SHARE : STANDING_LEVY_SHARE,
    regiments,
    commander,
  });
}

/**
 * A kingdom builds roads between its towns (user 2026-12-02: roads are for towns, and the
 * caravans use them) — one stretch at a time, only with gold to spare. It links each town to
 * its nearest towns through its own land, the capital's links first, and only then upgrades.
 */
function buildRoads(state: GameState, realm: Realm): void {
  if (state.rng() > 0.3) return;
  if (Object.values(state.roads).some((r) => r.owner === realm.id && r.building)) return;
  const mine = new Set(countiesOfRealm(state, realm.id));
  const towns = [...mine].filter((c) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle"));
  if (towns.length < 2) return;
  const G = state.geo.counties;
  // Towns by importance: the capital, then the most populous.
  towns.sort((a, b) => (b === realm.capital ? 1 : 0) - (a === realm.capital ? 1 : 0) || state.counties[b]!.population - state.counties[a]!.population);
  const ownPath = (from: number, to: number): number[] | null => {
    const dist = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, number>();
    const heap = new MinHeap();
    heap.push(0, from);
    while (heap.size) {
      const c = heap.pop()!;
      if (c === to) break;
      for (const l of state.links[c]!) {
        if (l.sea || !mine.has(l.to)) continue;
        const d = dist.get(c)! + l.km * (roadLevel(state, c, l.to) ? 0.5 : 1);
        if (d < (dist.get(l.to) ?? Infinity)) {
          dist.set(l.to, d);
          prev.set(l.to, c);
          heap.push(d, l.to);
        }
      }
    }
    if (!prev.has(to)) return null;
    const path = [to];
    for (let c = to; c !== from; ) path.push((c = prev.get(c)!));
    return path.reverse();
  };
  for (const t of towns.slice(0, 6)) {
    const near = towns.filter((o) => o !== t).sort((a, b) => Math.hypot(G[a]!.x - G[t]!.x, G[a]!.y - G[t]!.y) - Math.hypot(G[b]!.x - G[t]!.x, G[b]!.y - G[t]!.y)).slice(0, 2);
    for (const o of near) {
      const path = ownPath(t, o);
      if (!path) continue;
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i]!, b = path[i + 1]!;
        if (roadLevel(state, a, b)) continue;
        const link = state.links[a]!.find((l) => l.to === b)!;
        const cost = roadCost(state, link, a, 1);
        if (realm.gold < Math.max(150, cost.gold * 3)) return;
        buildRoad(state, realm, a, b);
        return;
      }
    }
  }
  // Every town linked: improve the capital's roads.
  for (const l of realm.capital >= 0 ? state.links[realm.capital]! : []) {
    const level = roadLevel(state, realm.capital, l.to);
    if (!level || level >= 3 || !mine.has(l.to)) continue;
    const cost = roadCost(state, l, realm.capital, level + 1);
    if (realm.gold < Math.max(250, cost.gold * 4)) return;
    buildRoad(state, realm, realm.capital, l.to);
    return;
  }
}

export function botThink(state: GameState, realm: Realm): void {
  for (const k of Object.keys(realm.grudges)) {
    const v = realm.grudges[+k]! * 0.92;
    if (v < 5) delete realm.grudges[+k];
    else realm.grudges[+k] = v;
  }
  realm.attitude = Math.min(60, realm.attitude + 1);
  invest(state, realm);
  buildRoads(state, realm);
  manageRealm(state, realm);
  considerPacts(state, realm);
  considerWar(state, realm);
  hireSellswords(state, realm);
  mobilise(state, realm);
  commandArmies(state, realm);
}

export function botsTick(state: GameState): void {
  tidyNoWay(state);
  for (const realm of state.realms) {
    if (!realm || !realm.alive || realm.id === state.playerId || realm.id === 0) continue;
    if (state.tick < realm.nextThinkTick) continue;
    realm.nextThinkTick = state.tick + BOT_THINK_INTERVAL;
    if (realm.kind === "kingdom") botThink(state, realm);
    else if (realm.kind === "minor") {
      minorDefend(state, realm);
      seekTrade(state, realm, 0.1);
    }
  }
}
