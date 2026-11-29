import { describe, expect, test } from "vitest";
import { loadTestWorld } from "../worldFixture";
import { generateCounties } from "../../src/sim/world/countyGen";

describe("imported world", () => {
  test("matches the Azgaar export", () => {
    const { world, tiles } = loadTestWorld();
    expect(world.width).toBe(1904);
    expect(world.height).toBe(1064);
    expect(world.landCells).toBeGreaterThan(30000);
    expect(tiles.cell.length).toBe(1904 * 1064);
    // Land km² ≈ area px² × 16
    expect(world.landArea * world.kmPerTile ** 2).toBeGreaterThan(8e6);
  });

  test("counties: ~2,000, deterministic, every land cell assigned, adjacency symmetric", () => {
    const { world } = loadTestWorld();
    const t0 = performance.now();
    const a = generateCounties(world, 42);
    const ms = performance.now() - t0;
    const b = generateCounties(world, 42);
    expect(Array.from(a.cellCounty)).toEqual(Array.from(b.cellCounty));
    expect(a.count).toBeGreaterThan(1700);
    expect(a.count).toBeLessThan(2400);
    for (let i = 0; i < world.cellCount; i++) {
      if (!world.water[i]) expect(a.cellCounty[i]).toBeGreaterThanOrEqual(0);
    }
    for (const c of a.counties) for (const nb of c.neighbors) expect(a.counties[nb]!.neighbors).toContain(c.id);
    const names = new Set(a.counties.map((c) => c.name));
    expect(names.size).toBe(a.count);
    console.log(`counties ${a.count} in ${ms.toFixed(0)} ms, median cells ${[...a.counties].map((c) => c.cells.length).sort((x, y) => x - y)[a.count >> 1]}`);
  });
});
