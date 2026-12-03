import { describe, expect, it } from "vitest";
import { runLab } from "../../src/lab/run";
import { syntheticSite } from "../../src/lab/terrain";
import { fineTown, type FineTown } from "../../src/render/townFine";
import { polyArea } from "../../src/render/townPlan";
import { townProfile } from "../../src/sim/game/towns";

function make(kind: "flat" | "river" | "coast", pop: number, seed = 3, trades = false): { f: FineTown; isLand: (x: number, y: number) => boolean } {
  const site = syntheticSite(kind, { roads: 4, riverWidth: 2 });
  const r = runLab(site, { seed, pop, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0 }, 4);
  const profile = trades ? townProfile(pop, seed, undefined, site.town) : undefined;
  const f = fineTown({ plan: r.plan, shown: r.shown, population: pop, seed, isLand: site.geo.isLand, wall: r.wall, profile });
  return { f, isLand: site.geo.isLand };
}

const centre = (p: number[]) => {
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]!; y += p[i + 1]!; }
  return [x / (p.length / 2), y / (p.length / 2)] as const;
};

describe("townFine (real-scale town)", () => {
  it("is deterministic", () => {
    const a = make("river", 3000).f;
    const b = make("river", 3000).f;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("houses about as many people as it was sized for", () => {
    for (const pop of [1500, 3000, 8000]) {
      const { f } = make("flat", pop);
      expect(f.capacity / pop).toBeGreaterThan(0.85);
      expect(f.capacity / pop).toBeLessThan(1.15);
    }
  });

  it("has medieval measures: houses tens of m², town under ~1.5 km for 3,000", () => {
    const { f } = make("river", 3000);
    const areas = f.houses.filter((h) => h.plot >= 0).map((h) => Math.abs(polyArea(h.poly))).sort((a, b) => a - b);
    const median = areas[areas.length >> 1]!;
    expect(median).toBeGreaterThan(25);
    expect(median).toBeLessThan(200);
    let r = 0;
    for (const h of f.houses) for (let i = 0; i < h.poly.length; i += 2) r = Math.max(r, Math.hypot(h.poly[i]!, h.poly[i + 1]!));
    expect(r).toBeLessThan(750);
  });

  it("builds no house on water", () => {
    for (const kind of ["river", "coast"] as const) {
      const { f, isLand } = make(kind, 3000);
      for (const h of f.houses) {
        const [mx, my] = centre(h.poly);
        expect(isLand(f.cx + mx / f.k, f.cy + my / f.k)).toBe(true);
      }
    }
  });

  it("every house sits in a plot of its block", () => {
    const { f } = make("flat", 3000);
    for (const h of f.houses) if (h.plot >= 0) {
      expect(f.plots[h.plot]).toBeDefined();
      expect(f.blocks[f.plots[h.plot]!.block]).toBeDefined();
    }
  });

  it("gives every trade of the profile its houses, docks by the water", () => {
    const pop = 3000, seed = 3;
    const { f, isLand } = make("coast", pop, seed, true);
    const site = syntheticSite("coast", { roads: 4, riverWidth: 2 });
    const want = townProfile(pop, seed, undefined, site.town).trades.filter((t) => t.kind !== "mill");
    for (const t of want) expect(f.houses.filter((h) => h.trade === t.name).length, t.name).toBe(t.count);
    const docks = f.houses.filter((h) => h.kind === "dock");
    expect(docks.length).toBeGreaterThan(0);
    for (const d of docks) {
      let x = 0, y = 0;
      for (let i = 0; i < d.poly.length; i += 2) { x += d.poly[i]!; y += d.poly[i + 1]!; }
      x /= d.poly.length / 2; y /= d.poly.length / 2;
      // As near the shore as the town reaches: nothing on land is much nearer.
      let wet = false;
      for (let a = 0; a < 12; a++) wet ||= !isLand(f.cx + (x + Math.cos(a * Math.PI / 6) * 400) / f.k, f.cy + (y + Math.sin(a * Math.PI / 6) * 400) / f.k);
      expect(wet).toBe(true);
    }
    expect(JSON.stringify(make("coast", pop, seed, true).f)).toBe(JSON.stringify(f));
  });
});
