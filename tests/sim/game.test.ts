import { describe, expect, test } from "vitest";
import { generateMap, isLand } from "../../src/sim/map/generateMap";
import { createGame, spawnPlayer } from "../../src/sim/game/createGame";
import { step } from "../../src/sim/game/step";
import { launchAttack } from "../../src/sim/game/conquest";

describe("map generation", () => {
  test("is deterministic and has a sensible land share", () => {
    const a = generateMap(200, 130, 11);
    const b = generateMap(200, 130, 11);
    expect(Array.from(a.terrain)).toEqual(Array.from(b.terrain));
    const share = a.landCount / (200 * 130);
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.75);
  });

  test("map edges are water", () => {
    const m = generateMap(200, 130, 5);
    for (let x = 0; x < 200; x++) expect(isLand(m.terrain[x]!)).toBe(false);
  });
});

function playerStart(seed: number) {
  const state = createGame({ seed });
  let tile = -1;
  for (let i = 0; i < state.owner.length; i++) {
    if (state.owner[i] === 0 && isLand(state.map.terrain[i]!) && state.map.terrain[i] !== 7) {
      tile = i;
      break;
    }
  }
  expect(spawnPlayer(state, tile)).toBe(true);
  return state;
}

describe("match", () => {
  test("kingdoms and minors are placed, player spawns", () => {
    const state = playerStart(3);
    const alive = state.realms.filter((r) => r?.alive);
    expect(alive.filter((r) => r.kind === "kingdom").length).toBeGreaterThanOrEqual(4);
    expect(alive.filter((r) => r.kind === "minor").length).toBeGreaterThanOrEqual(8);
    expect(state.realms[state.playerId]!.tiles).toBeGreaterThan(8);
  });

  test("owner counts stay consistent over a long simulated match", () => {
    const state = playerStart(9);
    for (let t = 0; t < 3000 && state.phase === "play"; t++) step(state);
    const counts = new Map<number, number>();
    for (const o of state.owner) if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
    for (const r of state.realms) if (r && r.id) expect(r.tiles).toBe(counts.get(r.id) ?? 0);
    // Bots actually expand.
    const kingdomsGrew = state.realms.filter((r) => r?.kind === "kingdom" && r.tiles > 200).length;
    expect(kingdomsGrew).toBeGreaterThan(0);
  });

  test("an attack on open land conquers tiles and spends troops", () => {
    const state = playerStart(4);
    const p = state.realms[state.playerId]!;
    const before = p.tiles;
    expect(launchAttack(state, p.id, 0, 600)).toBe(true);
    for (let t = 0; t < 40; t++) step(state);
    expect(p.tiles).toBeGreaterThan(before + 20);
  });
});
