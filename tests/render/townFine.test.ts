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

  it("builds nothing on water but bridges", () => {
    for (const kind of ["river", "coast"] as const) for (const pop of [1500, 3000, 8000]) {
      const { f, isLand } = make(kind, pop, 3, true);
      const dry = (x: number, y: number) => isLand(f.cx + x / f.k, f.cy + y / f.k);
      // Every house and plot, all round its outline (every metre) and at its centre.
      const outline = (p: number[]) => {
        const [mx, my] = centre(p);
        if (!dry(mx, my)) return false;
        const n = p.length / 2;
        for (let i = 0; i < n; i++) {
          const ax = p[i * 2]!, ay = p[i * 2 + 1]!, bx = p[((i + 1) % n) * 2]!, by = p[((i + 1) % n) * 2 + 1]!;
          const steps = Math.ceil(Math.hypot(bx - ax, by - ay));
          for (let s = 0; s <= steps; s++) if (!dry(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps)) return false;
        }
        return true;
      };
      for (const h of f.houses) expect(outline(h.poly), `${kind} ${pop} ${h.kind}`).toBe(true);
      for (const p of f.plots) expect(outline(p.poly), `${kind} ${pop} plot`).toBe(true);
      // Roads: off a bridge, the middle of every piece is dry (ends touch the bank).
      for (const r of f.roads) if (!r.bridge) {
        for (let i = 0; i + 3 < r.pts.length; i += 2) expect(dry((r.pts[i]! + r.pts[i + 2]!) / 2, (r.pts[i + 1]! + r.pts[i + 3]!) / 2)).toBe(true);
      }
      for (const run of f.wall?.runs ?? []) for (let i = 0; i + 3 < run.length; i += 2) expect(dry((run[i]! + run[i + 2]!) / 2, (run[i + 1]! + run[i + 3]!) / 2)).toBe(true);
    }
  });

  it("bridges the river where a road crosses it", () => {
    const { f } = make("river", 3000);
    const bridges = f.roads.filter((r) => r.bridge);
    expect(bridges.length).toBeGreaterThan(0);
    const { f: flat } = make("flat", 3000);
    expect(flat.roads.some((r) => r.bridge)).toBe(false);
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
