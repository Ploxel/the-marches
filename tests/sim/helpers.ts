import { createGame, spawnBlocker, spawnPlayer } from "../../src/sim/game/createGame";
import type { GameState, War } from "../../src/sim/game/types";
import { loadTestWorld } from "../worldFixture";

/** A started match on the real Avantrere world. */
export function started(seed: number, freezeAi = false): GameState {
  const { world, tiles } = loadTestWorld();
  const state = createGame(world, { seed, tiles });
  for (let c = 0; c < state.geo.count; c++) {
    if (!spawnBlocker(state, c)) {
      spawnPlayer(state, c);
      break;
    }
  }
  if (freezeAi) for (const r of state.realms) if (r && r.id !== state.playerId) r.nextThinkTick = Infinity;
  return state;
}

/** Nearest county owned by a realm of `kind`, reachable from the player's capital. */
export function nearestCountyOfKind(state: GameState, kind: "minor" | "kingdom"): number {
  const cap = state.geo.counties[state.realms[state.playerId]!.capital]!;
  let best = -1;
  let bestD = Infinity;
  for (let c = 0; c < state.geo.count; c++) {
    const o = state.countyOwner[c]!;
    if (!o || state.realms[o]!.kind !== kind) continue;
    const g = state.geo.counties[c]!;
    const d = Math.hypot(g.x - cap.x, g.y - cap.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Put two realms at war directly (tests that need fighting without the declaration rules). */
export function forceWar(state: GameState, attacker: number, defender: number, goal: number[] = []): War {
  const war: War = {
    id: state.nextWarId++,
    attacker,
    defender,
    attackers: [attacker],
    defenders: [defender],
    cb: goal.length ? { kind: "border", county: goal[0]! } : { kind: "subjugate" },
    goal,
    startTick: state.tick,
    battleScore: 0,
  };
  state.wars.push(war);
  return war;
}
