import { describe, expect, test } from "vitest";
import { createGame, spawnPlayer, spawnBlocker } from "../../src/sim/game/createGame";
import { step } from "../../src/sim/game/step";
import { findPath, orderMove, raiseArmy } from "../../src/sim/game/armies";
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

function nearestMinor(state: GameState): number {
  const w = state.map.width;
  const cap = state.realms[state.playerId]!.settlements[0]!;
  let best = 0;
  let bestD = Infinity;
  for (const r of state.realms) {
    if (r?.alive && r.kind === "minor" && r.settlements[0] !== undefined) {
      const s = r.settlements[0];
      const d = Math.hypot((s % w) - (cap % w), ((s / w) | 0) - ((cap / w) | 0));
      if (d < bestD && findPath(state, cap, s)) {
        bestD = d;
        best = r.id;
      }
    }
  }
  return best;
}

describe("armies", () => {
  test("raising takes men from population", () => {
    const state = started(21);
    const p = state.realms[state.playerId]!;
    const before = p.troops;
    const army = raiseArmy(state, p.id, p.settlements[0]!, 600);
    expect(army?.size).toBe(600);
    expect(p.troops).toBeCloseTo(before - 600);
  });

  test("an army marches, occupies land and takes a settlement by siege", () => {
    const state = started(21);
    // Freeze the AI so the test is about our army only.
    for (const r of state.realms) if (r?.kind === "kingdom") r.nextThinkTick = Infinity;
    const p = state.realms[state.playerId]!;
    p.troops = 5000;
    const minorId = nearestMinor(state);
    expect(minorId).toBeGreaterThan(0);
    const minor = state.realms[minorId]!;
    const goal = minor.settlements[0]!;
    const army = raiseArmy(state, p.id, p.settlements[0]!, 4000)!;
    expect(orderMove(state, army, goal)).toBe(true);
    const startTiles = p.tiles;
    for (let t = 0; t < 2500 && minor.settlements.includes(goal); t++) step(state);
    expect(minor.settlements.includes(goal)).toBe(false);
    expect(p.settlements).toContain(goal);
    expect(p.tiles).toBeGreaterThan(startTiles + 30);
  });

  test("two hostile armies fight until one breaks", () => {
    const state = started(21);
    for (const r of state.realms) if (r?.kind === "kingdom") r.nextThinkTick = Infinity;
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    p.troops = 5000;
    enemy.troops = 5000;
    const a = raiseArmy(state, p.id, p.settlements[0]!, 3000)!;
    const b = raiseArmy(state, enemy.id, enemy.settlements[0]!, 1000)!;
    b.tile = a.tile + 1; // place them side by side
    for (let t = 0; t < 300 && state.armies.includes(b) && b.state !== "routed"; t++) step(state);
    expect(b.state === "routed" || !state.armies.includes(b)).toBe(true);
    expect(a.size).toBeGreaterThan(1000);
  });

  test("AI kingdoms raise armies and capture settlements over a long match", () => {
    const state = started(13);
    for (let t = 0; t < 6000 && state.phase === "play"; t++) step(state);
    const captured = state.realms.some((r) => r?.kind === "kingdom" && r.settlements.length > 2);
    const fallen = state.realms.filter((r) => r && r.id && !r.alive && r.kind === "minor").length;
    expect(captured || fallen > 0).toBe(true);
    const counts = new Map<number, number>();
    for (const o of state.owner) if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
    for (const r of state.realms) if (r && r.id) expect(r.tiles).toBe(counts.get(r.id) ?? 0);
  });
});
