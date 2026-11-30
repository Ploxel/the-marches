// v0.3 save files: a loaded match plays on exactly like the original.
import { describe, expect, test } from "vitest";
import { loadGame, saveBlocker, saveGame } from "../../src/sim/game/save";
import { step } from "../../src/sim/game/step";
import { loadTestWorld } from "../worldFixture";
import { started } from "./helpers";

const snapshot = (s: ReturnType<typeof started>) =>
  JSON.stringify({ tick: s.tick, owner: Array.from(s.countyOwner), realms: s.realms, armies: s.armies, counties: s.counties, wars: s.wars, roads: s.roads });

describe("save files", () => {
  test("save → JSON → load plays on identically", () => {
    const { tiles } = loadTestWorld();
    const a = started(8);
    for (let d = 0; d < 400; d++) step(a);
    const text = JSON.stringify(saveGame(a, "test"));
    const b = loadGame(JSON.parse(text), a.world, tiles);
    expect(snapshot(b)).toBe(snapshot(a));
    for (let d = 0; d < 300; d++) {
      step(a);
      step(b);
    }
    expect(snapshot(b)).toBe(snapshot(a));
  });

  test("refuses other files and other worlds", () => {
    const a = started(8, true);
    expect(saveBlocker({ hello: 1 }, a.world)).toMatch(/not a The Marches save/);
    const f = saveGame(a, "test");
    expect(saveBlocker({ ...f, worldHash: "x" }, a.world)).toMatch(/another world/);
    expect(saveBlocker(f, a.world)).toBeNull();
  });
});
