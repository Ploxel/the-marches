// One simulation tick = one day (D-36). Order: player commands → bots →
// conquest → armies → counties → military → characters → economy → win check. Player input only ever reaches the state
// through state.commands, validated here.
import { conquestTick, launchAttack } from "./conquest";
import { spawnPlayer } from "./createGame";
import { botsTick } from "./bots";
import { armiesTick, assignCommander, disbandArmy, orderMove, raiseArmy } from "./armies";
import { economyTick } from "./economy";
import { buyRegiment, convertHolding, foundSettlement, militaryTick, startBuilding } from "./actions";
import { countiesTick } from "./counties";
import { charactersTick } from "./characters";
import type { Command, GameState } from "./types";
import { VICTORY_SHARE } from "./types";

function applyCommand(state: GameState, cmd: Command): void {
  const player = state.realms[state.playerId]!;
  switch (cmd.kind) {
    case "spawn":
      spawnPlayer(state, cmd.tile);
      return;
    case "attack": {
      if (state.phase !== "play" || !player.alive) return;
      const ratio = Math.min(1, Math.max(0.01, cmd.ratio));
      launchAttack(state, player.id, cmd.target, Math.floor(player.troops * ratio), cmd.focus);
      return;
    }
    case "raise": {
      if (state.phase !== "play") return;
      raiseArmy(state, player.id, cmd.tile, { levyShare: cmd.levyShare, regiments: cmd.regiments, commander: cmd.commander });
      return;
    }
    case "buyRegiment":
      if (state.phase === "play") buyRegiment(state, player, cmd.type);
      return;
    case "build":
      if (state.phase === "play") startBuilding(state, player, cmd.county, cmd.building);
      return;
    case "convert":
      if (state.phase === "play") convertHolding(state, player, cmd.county, cmd.holding);
      return;
    case "assignCommander": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) assignCommander(state, army, cmd.character);
      return;
    }
    case "move": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) orderMove(state, army, cmd.tile);
      return;
    }
    case "disband": {
      const army = state.armies.find((a) => a.id === cmd.army && a.owner === player.id);
      if (army) disbandArmy(state, army);
      return;
    }
    case "settle": {
      if (state.phase !== "play" || !foundSettlement(state, player, cmd.tile)) return;
      state.events.push({ tick: state.tick, kind: "settled", text: "A new settlement is founded.", realm: player.id });
      return;
    }
  }
}

function checkEnd(state: GameState): void {
  const land = state.map.landCount;
  const player = state.realms[state.playerId]!;
  if (!player.alive || player.tiles === 0) {
    const leader = [...state.realms].filter((r) => r?.alive).sort((a, b) => b.tiles - a.tiles)[0];
    state.result = { winner: leader?.id ?? 0, playerWon: false, reason: "defeat" };
    state.phase = "over";
    return;
  }
  for (const realm of state.realms) {
    if (!realm?.alive || realm.kind === "minor") continue;
    if (realm.tiles / land >= VICTORY_SHARE) {
      state.result = { winner: realm.id, playerWon: realm.id === player.id, reason: "dominance" };
      state.phase = "over";
      return;
    }
  }
  const rivals = state.realms.filter((r) => r?.alive && r.kind === "kingdom");
  if (rivals.length === 0) {
    state.result = { winner: player.id, playerWon: true, reason: "elimination" };
    state.phase = "over";
  }
}

/** Apply queued player commands (also called while paused, Paradox-style). */
export function applyCommands(state: GameState): void {
  const cmds = state.commands.splice(0);
  for (const cmd of cmds) applyCommand(state, cmd);
}

export function step(state: GameState): void {
  applyCommands(state);
  if (state.phase !== "play") return;
  state.tick++;
  botsTick(state);
  conquestTick(state);
  armiesTick(state);
  countiesTick(state);
  militaryTick(state);
  charactersTick(state);
  economyTick(state);
  checkEnd(state);
}
