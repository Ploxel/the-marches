import { describe, expect, it } from "vitest";
import { runLab } from "../../src/lab/run";
import { syntheticSite } from "../../src/lab/terrain";
import { T, tileTown, tileWindow } from "../../src/render/townTiles";
import { GROUND_RGB, paintRaster, townImage } from "../../src/render/tilePaint";
import { townProfile } from "../../src/sim/game/towns";

function make(pop: number, rural = false) {
  const site = syntheticSite("river", { roads: 4, riverWidth: 2 });
  const r = runLab(site, { seed: 3, pop, variant: "radial", rural, density: 0.5, extraCells: 0, reach: 0 }, 4);
  return tileTown({ plan: r.plan, shown: r.shown, population: pop, seed: 3, isLand: site.geo.isLand, wall: r.wall, profile: rural ? undefined : townProfile(pop, 3, undefined, site.town) });
}

describe("tilePaint (the tile town as pixels)", () => {
  it("paints one pixel per tile, grounds in their colours", () => {
    const t = make(3000);
    const R = tileWindow(t, -60, -60, 60, 60);
    const px = new Uint8ClampedArray(R.w * R.h * 4);
    paintRaster(R, px, t.style);
    for (let i = 0; i < R.w * R.h; i++) {
      expect(px[i * 4 + 3]).toBe(255);
      if (R.b[i]! < 0 && R.g[i] === T.GRASS && !R.trees.length) expect((px[i * 4]! << 16) | (px[i * 4 + 1]! << 8) | px[i * 4 + 2]!).toBe(GROUND_RGB[T.GRASS]);
    }
  });

  it("shrinks a town to fit, leaving grass and water to the map", () => {
    const t = make(10000);
    const im = townImage(t, 512)!;
    expect(im.w).toBeLessThanOrEqual(512);
    expect(im.h).toBeLessThanOrEqual(512);
    expect(Number.isInteger(im.f) && im.f >= 1).toBe(true);
    let clear = 0, solid = 0;
    for (let p = 0; p < im.w * im.h; p++) (im.data[p * 4 + 3] === 0 ? clear++ : solid++);
    expect(clear).toBeGreaterThan(0);
    expect(solid).toBeGreaterThan(im.w * im.h * 0.1);
    // Deterministic.
    expect(Buffer.from(townImage(t, 512)!.data).equals(Buffer.from(im.data))).toBe(true);
  });

  it("gives a hamlet a green and a well, not a town hall", () => {
    const t = make(60, true);
    expect(Number.isFinite(t.k)).toBe(true);
    expect(t.landmarks.some((b) => b.kind === "townhall" || b.kind === "markethall")).toBe(false);
    expect(townImage(t)).not.toBeNull();
  });
});
