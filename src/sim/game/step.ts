// One simulation tick = one day (D-36). Order: player commands → bots →
// claims → armies → counties → military → characters → economy → win check.
// Player input only ever reaches the state through state.commands.
import { battlesTick } from "./battles";
import { boardFleet, buildShip, carried, landArmy, moveFleet, navyTick } from "./navy";
import { spawnPlayer } from "./createGame";
import { botsTick } from "./bots";
import { armiesTick, assault, assignCommander, disbandArmy, mergeArmies, orderMove, raiseArmy, splitArmy } from "./armies";
import { economyTick } from "./economy";
import { buyRegiment, convertHolding, foundHolding, militaryTick, startBuilding, upgradeHolding, upgradeRegiment } from "./actions";
import { countiesTick, countyName } from "./counties";
import { charactersTick } from "./characters";
import { blocArea, claimsTick, startClaim, townSpreadTick } from "./territory";
import { breakPact, declareWar, diplomacyTick, makePeace, proposePact } from "./diplomacy";
import { createTitle } from "./duchies";
import { createDuchy, renameTitle, titlesTick } from "./titles";
import { debugCommand } from "./debug";
import { foodTick } from "./food";
import { buildImprovement, improvementsTick } from "./improvements";
import { minesTick, mintBullion, prospect, sellBullion } from "./mines";
import { claimHighTitle, createHighTitle, highTitleList, highTitlesTick } from "./highTitles";
import { migrationTick } from "./migration";
import { abandonFields, fieldsTick, startFields } from "./fields";
import { answerChoice, choicesTick } from "./choices";
import { eventsTick } from "./events";
import { bandById, dismissBand, hireBand, mercsTick } from "./mercs";
import { absorbVassal, grantCounty, holdFeast, offerVassalage, revokeCounty, sendGift, setObligation, vassalsTick } from "./vassals";
import { townsTick } from "./towns";
import { buildRoad, roadsTick, ROAD_NAMES } from "./roads";
import type { Command, GameState } from "./types";
import { VICTORY_SHARE } from "./types";

function applyCommand(state: GameState, cmd: Command): void {
  const player = state.realms[state.playerId]!;
  const playing = state.phase === "play" && player.alive;
  switch (cmd.kind) {
    case "spawn":
      spawnPlayer(state, cmd.county, cmd.realm);
      return;
    case "claim":
      if (playing) startClaim(state, player, cmd.county);
      return;
    case "raise":
      if (playing) raiseArmy(state, player.id, cmd.county, { levyShare: cmd.levyShare, regiments: cmd.regiments, commander: cmd.commander });
      return;
    case "move": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) orderMove(state, army, cmd.county);
      return;
    }
    case "disband": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) disbandArmy(state, army);
      return;
    }
    case "buildShip": {
      const realm = state.realms[state.playerId]!;
      buildShip(state, realm, cmd.county, cmd.ship);
      break;
    }
    case "moveFleet": {
      const f = (state.fleets ?? []).find((x) => x.id === cmd.fleet && x.owner === state.playerId);
      if (f) moveFleet(state, f, cmd.county);
      break;
    }
    case "boardFleet": {
      const a = state.armies.find((x) => x.id === cmd.army && x.owner === state.playerId);
      const f = (state.fleets ?? []).find((x) => x.id === cmd.fleet);
      if (a && f) boardFleet(state, a, f);
      break;
    }
    case "landArmy": {
      const a = state.armies.find((x) => x.id === cmd.army && x.owner === state.playerId);
      if (a) landArmy(state, a);
      break;
    }
    case "disbandFleet": {
      const f = (state.fleets ?? []).find((x) => x.id === cmd.fleet && x.owner === state.playerId);
      if (f && !f.path.length && state.countyOwner[f.county] === f.owner && !carried(state, f).length) state.fleets = state.fleets!.filter((x) => x !== f);
      break;
    }
    case "buyRegiment":
      if (playing) buyRegiment(state, player, cmd.type);
      return;
    case "improve":
      if (playing) buildImprovement(state, player, cmd.casilla, cmd.improvement);
      break;
    case "mint":
      if (playing) mintBullion(state, player);
      break;
    case "sellBullion":
      if (playing) sellBullion(state, player);
      break;
    case "prospect":
      if (playing) prospect(state, player, cmd.casilla);
      break;
    case "upgradeRegiment":
      if (playing) upgradeRegiment(state, player, state.regiments.find((r) => r.id === cmd.regiment));
      return;
    case "build":
      if (playing) startBuilding(state, player, cmd.county, cmd.building, cmd.holding);
      return;
    case "upgradeHolding":
      if (playing) upgradeHolding(state, player, cmd.county, cmd.holding);
      return;
    case "foundHolding":
      if (playing) foundHolding(state, player, cmd.county, cmd.cell, cmd.holding);
      return;
    case "buildRoad":
      if (playing) buildRoad(state, player, cmd.a, cmd.b);
      return;
    case "convert":
      if (playing) convertHolding(state, player, cmd.county, cmd.holding);
      return;
    case "assault": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) assault(state, army);
      return;
    }
    case "merge": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      const into = state.armies.find((a) => a.id === cmd.into && a.owner === player.id);
      if (army && into) mergeArmies(state, army, into);
      return;
    }
    case "split": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) splitArmy(state, army);
      return;
    }
    case "declareWar":
      if (playing && !(cmd.target === state.playerId)) declareWar(state, player.id, cmd.target, cmd.cb);
      return;
    case "peace": {
      const war = state.wars.find((w) => w.id === cmd.war);
      if (war) makePeace(state, war, player.id, cmd.offer);
      return;
    }
    case "proposePact":
      if (playing) proposePact(state, player.id, cmd.target, cmd.pact);
      return;
    case "breakPact":
      if (playing) breakPact(state, player.id, cmd.target);
      return;
    case "createDuchy":
      if (playing) createDuchy(state, player, cmd.title, cmd.name);
      return;
    case "debug":
      debugCommand(state, cmd.op, cmd.target ?? 0);
      return;
    case "createHighTitle":
      if (playing) createHighTitle(state, player, cmd.tier, cmd.name);
      return;
    case "claimHighTitle": {
      const t = highTitleList(state, cmd.tier)[cmd.id];
      if (playing && t) claimHighTitle(state, player, cmd.tier, t);
      return;
    }
    case "clearFields":
      if (playing) startFields(state, player, cmd.county);
      return;
    case "abandonFields":
      if (playing) abandonFields(state, player, cmd.county);
      return;
    case "renameTitle":
      if (playing) renameTitle(state, player, cmd.tier, cmd.id, cmd.name);
      return;
    case "createTitle": {
      const d = state.duchies[cmd.duchy];
      if (playing && d) createTitle(state, player, d);
      return;
    }
    case "grantCounty":
      if (playing) grantCounty(state, player, cmd.county, cmd.knight);
      return;
    case "revokeCounty":
      if (playing) revokeCounty(state, player, cmd.county);
      return;
    case "offerVassalage": {
      const t = state.realms[cmd.target];
      if (playing && t) offerVassalage(state, player, t);
      return;
    }
    case "setObligation": {
      const v = state.realms[cmd.vassal];
      if (playing && v) setObligation(state, player, v, cmd.level);
      return;
    }
    case "absorbVassal": {
      const v = state.realms[cmd.vassal];
      if (playing && v) absorbVassal(state, player, v);
      return;
    }
    case "giftVassal": {
      const v = state.realms[cmd.vassal];
      if (playing && v) sendGift(state, player, v);
      return;
    }
    case "answerChoice":
      answerChoice(state, cmd.choice, cmd.option);
      return;
    case "hireMercs":
      if (playing) hireBand(state, player, bandById(state, cmd.band));
      return;
    case "dismissMercs": {
      const band = bandById(state, cmd.band);
      if (playing && band && band.hiredBy === player.id) dismissBand(state, band);
      return;
    }
    case "holdFeast":
      if (playing) holdFeast(state, player);
      return;
    case "assignCommander": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) assignCommander(state, army, cmd.character);
      return;
    }
  }
}

function checkEnd(state: GameState): void {
  const land = state.world.landArea;
  const player = state.realms[state.playerId]!;
  if (!player.alive || player.counties === 0) {
    const leader = [...state.realms].filter((r) => r?.alive).sort((a, b) => b.area - a.area)[0];
    state.result = { winner: leader?.id ?? 0, playerWon: false, reason: "defeat" };
    state.phase = "over";
    return;
  }
  for (const realm of state.realms) {
    if (!realm?.alive || realm.kind === "minor") continue;
    if (realm.liege) continue;
    if (blocArea(state, realm.id) / land >= VICTORY_SHARE) {
      state.result = { winner: realm.id, playerWon: realm.id === player.id, reason: "dominance" };
      state.phase = "over";
      return;
    }
  }
  // v0.4.2: a world set up with no kingdoms has none to eliminate.
  if ((state.setup?.kingdoms ?? 1) > 0 && state.realms.filter((r) => r?.alive && r.kind === "kingdom").length === 0) {
    state.result = { winner: player.id, playerWon: true, reason: "elimination" };
    state.phase = "over";
  }
}

/** Apply queued player commands (also called while paused, Paradox-style). */
export function applyCommands(state: GameState): void {
  const cmds = state.commands.splice(0);
  for (const cmd of cmds) applyCommand(state, cmd);
}

/**
 * v0.4: the simulation runs hour by hour. Battles are fought in hours (a field battle lasts a few hours to
 * a day or two); everything else keeps its daily or weekly rhythm and runs when a new day begins.
 * `step` advances a whole day (24 hours) — what tests and headless runs use; the game loop calls `stepHour`.
 */
export function stepHour(state: GameState): void {
  applyCommands(state);
  if (state.phase !== "play") return;
  state.hour = ((state.hour ?? 0) + 1) % 24;
  if (state.hour === 0) stepDay(state);
  if (state.phase === "play") battlesTick(state);
}

export function step(state: GameState): void {
  applyCommands(state);
  if (state.phase !== "play") return;
  for (let h = 0; h < 24 && state.phase === "play"; h++) stepHour(state);
}

/** Dev profiling: per-system milliseconds when globalThis.__prof is an object. */
const prof = (name: string, f: () => void) => {
  const P = (globalThis as { __prof?: Record<string, number> }).__prof;
  if (!P) return f();
  const t = performance.now();
  f();
  P[name] = (P[name] ?? 0) + performance.now() - t;
};

function stepDay(state: GameState): void {
  state.tick++;
  prof("botsTick", () => botsTick(state));
  claimsTick(state, (realm, county) => {
    if (realm.id === state.playerId) {
      state.events.push({ tick: state.tick, kind: "settled", text: `Settlers have founded ${countyName(state, county)}.`, realm: realm.id });
    }
  });
  prof("armiesTick", () => armiesTick(state));
  prof("navyTick", () => navyTick(state));
  prof("diplomacyTick", () => diplomacyTick(state));
  prof("vassalsTick", () => vassalsTick(state));
  choicesTick(state);
  eventsTick(state);
  if (state.tick % 30 === 25) mercsTick(state);
  prof("titlesTick", () => titlesTick(state));
  prof("highTitlesTick", () => highTitlesTick(state));
  prof("foodTick", () => foodTick(state));
  minesTick(state);
  improvementsTick(state);
  fieldsTick(state);
  townSpreadTick(state);
  prof("countiesTick", () => countiesTick(state));
  prof("townsTick", () => townsTick(state));
  prof("migrationTick", () => migrationTick(state));
  roadsTick(state, (road) => {
    if (road.owner === state.playerId) {
      state.events.push({ tick: state.tick, kind: "info", text: `${ROAD_NAMES[road.level]} finished between ${countyName(state, road.a)} and ${countyName(state, road.b)}.`, realm: road.owner });
    }
  });
  prof("militaryTick", () => militaryTick(state));
  prof("charactersTick", () => charactersTick(state));
  prof("economyTick", () => economyTick(state));
  checkEnd(state);
}
