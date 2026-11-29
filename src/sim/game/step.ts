// One fixed simulation tick (100 ms). Order: player commands → bots →
// conquest → economy → win check. Player input only ever reaches the state
// through state.commands, validated here.
import { conquestTick, launchAttack } from "./conquest";
import { spawnPlayer } from "./createGame";
import { botsTick } from "./bots";
import { armiesTick, disbandArmy, orderMove, raiseArmy } from "./armies";
import { economyTick, settleBlocker, settlementCost } from "./economy";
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
      raiseArmy(state, player.id, cmd.tile, player.troops * Math.min(1, Math.max(0.05, cmd.ratio)));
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
      if (state.phase !== "play" || settleBlocker(state, player, cmd.tile)) return;
      player.gold -= settlementCost(player);
      player.settlements.push(cmd.tile);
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
  economyTick(state);
  checkEnd(state);
}
