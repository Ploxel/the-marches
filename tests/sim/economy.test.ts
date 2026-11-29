import { describe, expect, test } from "vitest";
import { createGame, spawnPlayer, spawnBlocker } from "../../src/sim/game/createGame";
import { step } from "../../src/sim/game/step";
import { raiseArmy } from "../../src/sim/game/armies";
import { armyUpkeep, grossIncome } from "../../src/sim/game/economy";
import { formatDate } from "../../src/sim/game/calendar";
import type { GameState } from "../../src/sim/game/types";

function started(seed: number): GameState {
  const state = createGame({ seed });
  for (let i = 0; i < state.owner.length; i++) {
    if (!spawnBlocker(state, i)) {
      spawnPlayer(state, i);
      break;
    }
  }
  return state;
}

describe("calendar", () => {
  test("one tick is one day", () => {
    expect(formatDate(0)).toBe("1 January 1100");
    expect(formatDate(31)).toBe("1 February 1100");
    expect(formatDate(365)).toBe("1 January 1101");
  });
});

describe("economy", () => {
  test("fertility is tracked exactly as land changes hands", () => {
    const state = started(5);
    for (let t = 0; t < 1500; t++) step(state);
    const sums = new Map<number, number>();
    state.owner.forEach((o, i) => o && sums.set(o, (sums.get(o) ?? 0) + state.map.fertility[i]!));
    for (const r of state.realms) if (r?.id) expect(r.fertility).toBeCloseTo(sums.get(r.id) ?? 0, 1);
  });

  test("armies cost more far from home, and debt makes them desert", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    p.troops = 5000;
    const army = raiseArmy(state, p.id, p.settlements[0]!, 3000)!;
    const home = armyUpkeep(state, army);
    // Teleport the army far away onto foreign land.
    const far = state.owner.findIndex((o, i) => o !== p.id && o !== 0 && Math.abs((i % 200) - (army.tile % 200)) > 40);
    army.tile = far;
    expect(armyUpkeep(state, army)).toBeGreaterThan(home * 2);
    p.gold = -100;
    const before = army.size;
    for (let t = 0; t < 30; t++) step(state);
    expect(army.size).toBeLessThan(before);
  });

  test("income grows with land and population", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const early = grossIncome(state, p);
    for (let t = 0; t < 600; t++) step(state);
    expect(grossIncome(state, p)).toBeGreaterThan(early);
  });

  test("AI kingdoms keep armies in the field", () => {
    const state = started(13);
    let samples = 0;
    let fielded = 0;
    for (let t = 0; t < 4000 && state.phase === "play"; t++) {
      step(state);
      if (t > 300 && t % 50 === 0) {
        samples++;
        fielded += state.armies.filter((a) => state.realms[a.owner]!.kind === "kingdom").length;
      }
    }
    const kingdoms = state.realms.filter((r) => r?.kind === "kingdom" && r.alive).length;
    // On average at least one army per surviving kingdom.
    expect(fielded / samples).toBeGreaterThanOrEqual(Math.max(1, kingdoms * 0.8));
  });
});
