import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { bakeTowns, sprawlSize } from "../../src/editor/bake";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { designIssues } from "../../src/sim/game/sprawl";
import { SubGrid } from "../../src/sim/world/subcells";
import { blankDesign, designFormIssues, serializeTownFile } from "../../src/sim/world/townDesign";
import { loadTestWorld } from "../worldFixture";

const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;

describe("town bake", () => {
  it("sizes sprawl 3–8 cells by population", () => {
    expect(sprawlSize(500, false)).toBe(3);
    expect(sprawlSize(3000, false)).toBe(4);
    expect(sprawlSize(3000, true)).toBe(5);
    expect(sprawlSize(50_000, true)).toBe(8);
  });

  it("drafts valid, deterministic designs and keeps hand-made ones", () => {
    const { world, tiles } = loadTestWorld();
    const state = createGame(world, { seed: 534, tiles, scenario: data });
    const grid = new SubGrid(world, tiles);
    const capitals = [...new Set(data.realms.map((r) => r.capital))];
    const hand = { ...blankDesign(18586, world.cx[18586]!, world.cy[18586]!, 42), name: "Rochmont" };
    const a = bakeTowns(state, tiles, grid, capitals, [hand], 5);
    const b = bakeTowns(state, tiles, grid, capitals, [hand], 5);
    expect(serializeTownFile(a.designs)).toBe(serializeTownFile(b.designs));
    expect(a.designs.find((d) => d.cell === 18586)).toEqual(hand);
    expect(a.made.length).toBeGreaterThanOrEqual(capitals.length - 1);
    for (const d of a.designs) {
      const issues = [...designFormIssues(d), ...designIssues(state, d, a.designs)];
      expect(issues.filter((i) => i.level === "error"), d.id).toEqual([]);
    }
    for (const m of a.made.filter((x) => x.capital)) expect(m.landmarks).toContain("keep");
  });
});
