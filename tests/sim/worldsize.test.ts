// v0.4.2: worlds with any number of kingdoms (0–24) and minor lords (0–400).
import { describe, expect, test } from "vitest";
import { createGame, spawnBlocker, spawnPlayer } from "../../src/sim/game/createGame";
import { step } from "../../src/sim/game/step";
import { loadGame, saveGame } from "../../src/sim/game/save";
import { loadTestWorld } from "../worldFixture";

function world(kingdoms: number, minors: number, seed = 9) {
  const { world, tiles } = loadTestWorld();
  const s = createGame(world, { seed, tiles, kingdoms, minors });
  let spot = -1;
  for (let c = 0; c < s.geo.count && spot < 0; c += 7) if (!spawnBlocker(s, c)) spot = c;
  spawnPlayer(s, spot);
  return { s, world, tiles };
}
const count = (s: ReturnType<typeof world>["s"], kind: string) => s.realms.filter((r) => r?.alive && r.kind === kind && r.id !== s.playerId).length;

describe("world size", () => {
  test("24 kingdoms and 400 minor lords, each with its own name; kingdoms with distinct colours", () => {
    const { s } = world(24, 400);
    expect(count(s, "kingdom")).toBeGreaterThanOrEqual(22); // a start spot may be missing on a crowded map
    expect(count(s, "minor")).toBeGreaterThan(350);
    const names = s.realms.filter((r) => r?.id).map((r) => r!.name);
    expect(new Set(names).size).toBe(names.length);
    const colours = s.realms.filter((r) => r?.kind === "kingdom").map((r) => r!.color);
    expect(new Set(colours).size).toBe(colours.length);
    expect(s.setup).toEqual({ kingdoms: 24, minors: 400 });
  });

  test("an empty world: only the player", () => {
    const { s } = world(0, 0);
    expect(count(s, "kingdom") + count(s, "minor")).toBe(0);
    for (let d = 0; d < 120; d++) step(s);
    expect(s.phase).toBe("play");
  });

  test("one kingdom, no minors, plays a year; a crowded world saves and loads", () => {
    const one = world(1, 0).s;
    for (let d = 0; d < 360; d++) step(one);
    expect(one.phase).toBe("play");
    const { s, world: w, tiles } = world(16, 300, 4);
    for (let d = 0; d < 60; d++) step(s);
    const b = loadGame(JSON.parse(JSON.stringify(saveGame(s, "t"))), w, tiles);
    expect(b.setup).toEqual({ kingdoms: 16, minors: 300 });
    expect(b.realms.length).toBe(s.realms.length);
    step(s); step(b);
    expect(JSON.stringify(b.realms)).toBe(JSON.stringify(s.realms));
  }, 120000);
});
