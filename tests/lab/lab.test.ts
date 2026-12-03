import { describe, expect, it } from "vitest";
import { runLab, type LabSettings } from "../../src/lab/run";
import { SYNTHETIC, syntheticSite } from "../../src/lab/terrain";
import { planFingerprint, subcellMetres } from "../../src/lab/stats";
import { planTown } from "../../src/render/townPlan";
import { designInput } from "../../src/render/townDesign";
import { blankDesign } from "../../src/sim/world/townDesign";
import { SUB } from "../../src/sim/world/subcells";

const S: LabSettings = { seed: 7, pop: 3000, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0 };

describe("town lab", () => {
  it("builds the plan the game builds for the same inputs", () => {
    const site = syntheticSite("river", { roads: 4, riverWidth: 2 });
    const run = runLab(site, S, 4);
    const game = planTown(designInput(blankDesign(0, site.x, site.y, S.seed), site.geo));
    expect(run.hash).toBe(planFingerprint(game));
  });

  it("is deterministic per seed and differs between seeds", () => {
    const site = syntheticSite("flat", { roads: 3, riverWidth: 2 });
    expect(runLab(site, S, 4).hash).toBe(runLab(site, S, 4).hash);
    expect(runLab(site, { ...S, seed: 8 }, 4).hash).not.toBe(runLab(site, S, 4).hash);
  });

  it("gives sane numbers in real units on every synthetic site", () => {
    for (const kind of SYNTHETIC) {
      const r = runLab(syntheticSite(kind, { roads: 4, riverWidth: 2 }), S, 4);
      expect(r.shown, kind).toBeGreaterThan(0);
      expect(r.shown).toBeLessThanOrEqual(r.stats.lots);
      expect(r.stats.lotSideM).toBeGreaterThan(0);
      expect(r.stats.spanKm).toBeGreaterThan(0);
    }
    expect(subcellMetres(4)).toBe(125);
  });

  it("synthetic water follows the site", () => {
    const river = syntheticSite("river", { roads: 4, riverWidth: 4 });
    const flat = syntheticSite("flat", { roads: 4, riverWidth: 4 });
    let wet = 0;
    for (let sx = 99 * SUB; sx < 102 * SUB; sx++) if (river.isWaterSub(sx, 100 * SUB)) wet++;
    expect(wet).toBeGreaterThanOrEqual(3);
    expect(flat.isWaterSub(100 * SUB, 100 * SUB)).toBe(false);
  });
});
