// v0.2 subcells: rivers are tiles, with a water strip inside that joins across tiles.
import { describe, expect, test } from "vitest";
import { LINK_E, LINK_N, LINK_S, LINK_W, SUB, SubGrid } from "../../src/sim/world/subcells";
import { loadTestWorld } from "../worldFixture";

describe("subcells and river tiles", () => {
  const { world, tiles } = loadTestWorld();
  const W = world.width, H = world.height;
  const grid = new SubGrid(world, tiles);
  const river = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && tiles.river[y * W + x]! > 0;

  test("river courses are linked both ways through tile sides", () => {
    let linked = 0;
    for (let i = 0; i < W * H; i++) {
      const l = tiles.riverLinks[i]!;
      if (!l) continue;
      linked++;
      const x = i % W, y = (i / W) | 0;
      if (l & LINK_E && x + 1 < W) expect(tiles.riverLinks[i + 1]! & LINK_W).toBeTruthy();
      if (l & LINK_S && y + 1 < H) expect(tiles.riverLinks[i + W]! & LINK_N).toBeTruthy();
    }
    expect(linked).toBeGreaterThan(3000);
  });

  test("rivers are one tile wide (no 2x2 blocks of river tiles, which would weave a lattice)", () => {
    let tilesN = 0, blocks = 0;
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      if (!river(x, y)) continue;
      tilesN++;
      if (river(x + 1, y) && river(x, y + 1) && river(x + 1, y + 1)) blocks++;
    }
    expect(tilesN).toBeGreaterThan(3000);
    expect(blocks / tilesN).toBeLessThan(0.02); // only where two courses run side by side
  });

  test("a river strip lies inside its tile, is narrow, and joins its neighbour exactly", () => {
    let checked = 0;
    for (let i = 0; i < W * H && checked < 300; i += 7) {
      const x = i % W, y = (i / W) | 0;
      if (!river(x, y) || !river(x + 1, y) || world.water[tiles.cell[i]!] || world.water[tiles.cell[i + 1]!]) continue;
      if (!(tiles.riverLinks[i]! & LINK_E)) continue; // neighbouring but separate courses
      const a = grid.riverMask(x, y)!, b = grid.riverMask(x + 1, y)!;
      const water = a.reduce((s, v) => s + v, 0);
      expect(water).toBeGreaterThan(SUB);
      expect(water).toBeLessThan(SUB * SUB * 0.6);
      // The water touching the shared side is the same rows on both tiles.
      for (let sy = 0; sy < SUB; sy++) expect(a[sy * SUB + SUB - 1]).toBe(b[sy * SUB]);
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  test("dry land, sea and river strips by subcell", () => {
    let land = -1, sea = -1;
    for (let i = 0; i < W * H && (land < 0 || sea < 0); i += 13) {
      if (world.water[tiles.cell[i]!]) sea = i;
      else if (!tiles.river[i]) land = i;
    }
    expect(grid.isWaterAt((land % W) + 0.5, Math.floor(land / W) + 0.5)).toBe(false);
    expect(grid.isWaterAt((sea % W) + 0.5, Math.floor(sea / W) + 0.5)).toBe(true);
  });
});

describe("water depth", () => {
  const { world, tiles } = loadTestWorld();
  test("every water tile has a depth class; land has none unless it carries a river", () => {
    const count = [0, 0, 0, 0];
    let bad = 0;
    for (let i = 0; i < tiles.depth.length; i++) {
      const wet = !!world.water[tiles.cell[i]!];
      const d = tiles.depth[i]!;
      if (wet ? d < 1 : d !== (tiles.river[i] ? Math.min(3, tiles.river[i]!) : 0)) bad++;
      if (wet) count[d]!++;
    }
    expect(bad).toBe(0);
    // Shallows hug the shores; most open water is deeper.
    expect(count[1]!).toBeGreaterThan(0);
    expect(count[3]!).toBeGreaterThan(count[1]!);
  });
});
