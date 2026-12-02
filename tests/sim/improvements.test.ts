// v0.5.0: improvements on the land.
import { describe, expect, test } from "vitest";
import { IMPROVEMENTS, buildImprovement, improveBlocker, improvementEffect, improvementOptions, improvementsTick, outputBoost, secondOutput } from "../../src/sim/game/improvements";
import { casillaOutput, cellOutputs, RESOURCES } from "../../src/sim/game/resources";
import { cellFood } from "../../src/sim/game/food";
import { realmUpkeep } from "../../src/sim/game/economy";
import { started } from "./helpers";
import { step } from "../../src/sim/game/step";

describe("improvements", () => {
  test("a worked cell can be improved; it costs gold, takes time, then adds output and upkeep", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    p.gold = 5000;
    const cell = p.capital;
    const opts = improvementOptions(s, cell);
    expect(opts.length).toBeGreaterThan(0);
    const id = opts[0]!;
    expect(improveBlocker(s, p, cell, id)).toBeNull();
    const before = { goods: cellOutputs(s, cell).reduce((t, o) => t + o.units, 0), food: cellFood(s, cell), upkeep: realmUpkeep(s, p) };
    expect(buildImprovement(s, p, cell, id)).toBe(true);
    expect(p.gold).toBe(5000 - IMPROVEMENTS[id].cost);
    expect(improveBlocker(s, p, cell, id)).not.toBeNull(); // one per cell
    for (let d = 0; d < IMPROVEMENTS[id].days; d++) improvementsTick(s);
    expect(s.counties[cell]!.improvement!.daysLeft).toBe(0);
    const after = { goods: cellOutputs(s, cell).reduce((t, o) => t + o.units, 0), food: cellFood(s, cell), upkeep: realmUpkeep(s, p) };
    expect(after.goods + after.food).toBeGreaterThan(before.goods + before.food);
    expect(after.upkeep).toBeGreaterThan(before.upkeep);
  });

  test("on its own resource it works it harder; elsewhere it adds a second output", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const cell = p.capital;
    const fish = RESOURCES.findIndex((r) => r.id === "fish") + 1;
    const stone = RESOURCES.findIndex((r) => r.id === "stone") + 1;
    s.resources[cell] = fish;
    expect(improvementEffect(s, cell, "fishery")).toBe("boost");
    s.counties[cell]!.improvement = { id: "fishery", daysLeft: 0 };
    expect(outputBoost(s, cell)).toBeGreaterThan(1);
    expect(casillaOutput(s, cell)).toBeGreaterThan(1);
    s.resources[cell] = stone;
    expect(secondOutput(s, cell)?.id).toBe("fish");
    expect(cellOutputs(s, cell).length).toBe(2);
  });

  test("a mine needs its ore; land must fit; only on your worked land", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    p.gold = 5000;
    let wild = -1;
    for (let c = 0; c < s.geo.count && wild < 0; c++) if (!s.countyOwner[c]) wild = c;
    expect(improveBlocker(s, p, wild, "pasture")).toMatch(/own land/);
    s.resources[p.capital] = 0;
    expect(improveBlocker(s, p, p.capital, "mine")).toMatch(/ore|land can't/);
  });

  test("the AI improves its land over a few years", () => {
    const s = started(13);
    for (let d = 0; d < 360 * 3; d++) step(s);
    const built = s.counties.filter((k) => k.improvement && k.improvement.daysLeft <= 0 && s.countyOwner[k.id] !== s.playerId).length;
    expect(built).toBeGreaterThan(5);
  }, 120000);
});
