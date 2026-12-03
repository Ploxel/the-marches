import { createGame, spawnBlocker, spawnPlayer } from "../../src/sim/game/createGame";
import type { GameState, War } from "../../src/sim/game/types";
import { loadTestWorld } from "../worldFixture";

/** A started match on the real Avantrere world. */
export function started(seed: number, freezeAi = false): GameState {
  const { world, tiles } = loadTestWorld();
  const state = createGame(world, { seed, tiles });
  // v0.5 casillas have one terrain each: start on open farmland (plains or grassland) like a typical crown.
  let spot = -1;
  for (let c = 0; c < state.geo.count && spot < 0; c++) {
    const t = world.terrain[state.geo.counties[c]!.seat]!;
    if ((t === 3 || t === 4) && !spawnBlocker(state, c)) spot = c;
  }
  for (let c = 0; c < state.geo.count && spot < 0; c++) if (!spawnBlocker(state, c)) spot = c;
  spawnPlayer(state, spot);
  if (freezeAi) {
    for (const r of state.realms) if (r && r.id !== state.playerId) r.nextThinkTick = Infinity;
    state.eventsOff = true; // v0.6: random events would perturb tests of other systems
  }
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
    cb: !goal.length ? { kind: "subjugate" } : state.countyTitle[goal[0]!]! >= 0 ? { kind: "county", title: state.countyTitle[goal[0]!]! } : { kind: "march", casilla: goal[0]! },
    goal,
    startTick: state.tick,
    battleScore: 0,
  };
  state.wars.push(war);
  return war;
}
