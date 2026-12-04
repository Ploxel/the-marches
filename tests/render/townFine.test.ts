import { describe, expect, it } from "vitest";
import { runLab } from "../../src/lab/run";
import { syntheticSite } from "../../src/lab/terrain";
import { allBuildings, buildingsOf, fineTown, type FineTown } from "../../src/render/townFine";
import { polyArea } from "../../src/render/townPlan";
import { accessReport } from "../../src/render/townWalk";
import { townProfile } from "../../src/sim/game/towns";
import type { SeatKind } from "../../src/sim/world/townDesign";

function make(kind: "flat" | "river" | "coast", pop: number, seed = 3, trades = false, seat?: SeatKind): { f: FineTown; isLand: (x: number, y: number) => boolean } {
  const site = syntheticSite(kind, { roads: 4, riverWidth: 2 });
  const r = runLab(site, { seed, pop, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0, ...(seat ? { seat } : {}) }, 4);
  const profile = trades ? townProfile(pop, seed, seat, site.town) : undefined;
  const f = fineTown({ plan: r.plan, shown: r.shown, population: pop, seed, isLand: site.geo.isLand, wall: r.wall, profile });
  return { f, isLand: site.geo.isLand };
}

const area = (parts: number[][]) => parts.reduce((s, p) => s + Math.abs(polyArea(p)), 0);
const snapshot = (f: FineTown) => JSON.stringify({ f, b: allBuildings(f) });

describe("townFine (real-scale town)", () => {
  it("is deterministic", () => {
    expect(snapshot(make("river", 3000, 3, true).f)).toBe(snapshot(make("river", 3000, 3, true).f));
  });

  it("houses about as many people as it was sized for, from a village to a city", () => {
    for (const pop of [1500, 3000, 8000, 30000]) {
      const { f } = make("flat", pop, 3, true);
      expect(f.complete).toBe(true);
      expect(f.capacity / pop, `${pop}`).toBeGreaterThan(0.85);
      expect(f.capacity / pop, `${pop}`).toBeLessThan(1.15);
    }
  });

  it("keeps real measures whatever the size: houses tens of m², streets metres wide", () => {
    for (const pop of [3000, 300000]) {
      const { f } = make("river", pop);
      const homes: number[] = [];
      for (let i = 0; i < Math.min(f.blocks.length, 200); i++) for (const b of buildingsOf(f, i)) if (b.kind === "house" || b.kind === "hovel" || b.kind === "cottage") homes.push(area(b.parts));
      homes.sort((a, b) => a - b);
      const median = homes[homes.length >> 1]!;
      expect(median, `${pop}`).toBeGreaterThan(20);
      expect(median, `${pop}`).toBeLessThan(150);
      // Streets a few metres wide; the widest is a big city's ring boulevard (on its old wall line).
      for (const r of f.roads) expect(r.width).toBeLessThanOrEqual(26);
      // Blocks are city blocks, not map lots.
      const blocks = f.blocks.map((b) => b.area).sort((a, b) => a - b);
      expect(blocks[blocks.length >> 1]!).toBeLessThan(10000);
    }
    // 3,000 people fit in well under a kilometre.
    expect(make("river", 3000).f.radius).toBeLessThan(500);
  });

  it("scales to a metropolis without holes, cheaply (buildings made on demand)", () => {
    const t0 = performance.now();
    const { f } = make("river", 3_000_000);
    const ms = performance.now() - t0;
    expect(f.complete).toBe(false);
    expect(f.capacity / 3_000_000).toBeGreaterThan(0.85);
    expect(f.capacity / 3_000_000).toBeLessThan(1.15);
    expect(ms).toBeLessThan(4000);
    // Every district is built up: no ward of the map stands empty.
    const per = new Map<number, number>();
    for (const b of f.blocks) per.set(b.district, (per.get(b.district) ?? 0) + 1);
    f.districts.forEach((d, i) => { if (Math.abs(polyArea(d.poly)) > 1e6) expect(per.get(i) ?? 0, `district ${i} ${d.kind}`).toBeGreaterThan(0); });
    // The square stays a square, not a kilometre of paving.
    expect(Math.abs(polyArea(f.plaza!))).toBeLessThan(50000);
  });

  it("builds terraces round courtyards, not a house per plot with a backyard", () => {
    const { f } = make("flat", 8000);
    let core = 0, covered = 0, ground = 0;
    for (let i = 0; i < f.blocks.length; i++) {
      const b = f.blocks[i]!;
      if (b.zone !== "core" && b.zone !== "inner") continue;
      core++;
      ground += b.area;
      for (const h of buildingsOf(f, i)) covered += area(h.parts);
    }
    expect(core).toBeGreaterThan(10);
    // Built-up perimeter blocks: roughly half the ground under roofs.
    expect(covered / ground).toBeGreaterThan(0.4);
    expect(covered / ground).toBeLessThan(0.9);
    expect("plots" in f).toBe(false);
  });

  it("has recognisable landmarks: castle with keep, towers and gatehouse; cathedral in a city; churches; market hall", () => {
    const castle = make("flat", 3000, 3, true, "castle").f;
    const kinds = new Set(castle.landmarks.map((b) => b.kind));
    for (const k of ["keep", "curtain", "tower", "gatehouse", "markethall"] as const) expect(kinds.has(k), k).toBe(true);
    const keep = castle.landmarks.find((b) => b.kind === "keep")!;
    expect(keep.parts.length).toBeGreaterThan(1); // keep and turrets
    const city = make("flat", 30000, 3, true).f;
    const church = city.landmarks.find((b) => b.kind === "church");
    expect(church).toBeDefined();
    expect(church!.parts.length).toBeGreaterThanOrEqual(4); // nave, transept, apse, towers
    expect(city.blocks.filter((b) => b.church).length).toBeGreaterThan(3);
    expect(city.wall?.pieces.length ?? 0).toBeGreaterThan(10);
  });

  it("builds nothing on water but bridges", () => {
    for (const kind of ["river", "coast"] as const) for (const pop of [1500, 8000, 30000]) {
      const { f, isLand } = make(kind, pop, 3, true);
      const dry = (x: number, y: number) => isLand(f.cx + x / f.k, f.cy + y / f.k);
      const outline = (p: number[]) => {
        const n = p.length / 2;
        for (let i = 0; i < n; i++) {
          const ax = p[i * 2]!, ay = p[i * 2 + 1]!, bx = p[((i + 1) % n) * 2]!, by = p[((i + 1) % n) * 2 + 1]!;
          const steps = Math.ceil(Math.hypot(bx - ax, by - ay));
          for (let s = 0; s <= steps; s++) if (!dry(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps)) return false;
        }
        return true;
      };
      for (const b of allBuildings(f)) for (const p of b.parts) expect(outline(p), `${kind} ${pop} ${b.kind}`).toBe(true);
      for (const p of f.wall?.pieces ?? []) {
        let x = 0, y = 0;
        for (let i = 0; i < p.length; i += 2) { x += p[i]!; y += p[i + 1]!; }
        expect(dry(x / (p.length / 2), y / (p.length / 2)), `${kind} ${pop} wall`).toBe(true);
      }
      for (const r of f.roads) if (!r.bridge) {
        for (let i = 0; i + 3 < r.pts.length; i += 2) expect(dry((r.pts[i]! + r.pts[i + 2]!) / 2, (r.pts[i + 1]! + r.pts[i + 3]!) / 2)).toBe(true);
      }
    }
  });

  it("bridges the river where a road crosses it", () => {
    expect(make("river", 3000).f.roads.some((r) => r.bridge)).toBe(true);
    expect(make("flat", 3000).f.roads.some((r) => r.bridge)).toBe(false);
  });

  it("gives the profile's trades buildings, warehouses by the water", () => {
    const pop = 3000, seed = 3;
    const { f, isLand } = make("coast", pop, seed, true);
    const site = syntheticSite("coast", { roads: 4, riverWidth: 2 });
    const want = townProfile(pop, seed, undefined, site.town).trades.filter((t) => t.kind !== "mill" && t.kind !== "chapel");
    const all = allBuildings(f);
    let placed = 0, total = 0;
    for (const t of want) {
      total += t.count;
      placed += all.filter((h) => h.trade === t.name).length;
    }
    // Nearly every trade finds a building (a block on the shore can lose one to the water).
    expect(placed / total).toBeGreaterThan(0.9);
    const docks = all.filter((h) => h.kind === "warehouse");
    expect(docks.length).toBeGreaterThan(0);
    for (const d of docks) {
      let x = 0, y = 0;
      const p = d.parts[0]!;
      for (let i = 0; i < p.length; i += 2) { x += p[i]!; y += p[i + 1]!; }
      x /= p.length / 2; y /= p.length / 2;
      let wet = false;
      for (let a = 0; a < 12; a++) wet ||= !isLand(f.cx + (x + Math.cos(a * Math.PI / 6) * 400) / f.k, f.cy + (y + Math.sin(a * Math.PI / 6) * 400) / f.k);
      expect(wet).toBe(true);
    }
  });

  it("lets people walk to every door: alleys, courtyard gateways, gates in the wall (A1–A3)", () => {
    for (const kind of ["flat", "river", "coast"] as const) for (const pop of [3000, 10000]) {
      const { f } = make(kind, pop, 3, true);
      const rep = accessReport(f);
      expect(rep.total, `${kind} ${pop}`).toBeGreaterThan(pop / 10);
      expect(rep.unreached.map((b) => `${b.kind}@${b.door}`), `${kind} ${pop}`).toEqual([]);
    }
    // Cities: a window of the centre (the walk grid of a whole city is too big for a test).
    for (const pop of [30000, 300000, 3_000_000]) {
      const { f } = make("river", pop, 3, true);
      const rep = accessReport(f, 0.5, { x0: -350, y0: -350, x1: 350, y1: 350 }, 60);
      expect(rep.total, `${pop}`).toBeGreaterThan(500);
      expect(rep.unreached.length, `${pop}`).toBe(0);
    }
  });

  it("walls a city with a smooth convex circuit, gates where the roads cross, suburbs outside (W1–W5)", () => {
    const { f } = make("river", 30000, 3, true);
    const w = f.wall!;
    expect(w).not.toBeNull();
    // Convex: every turn the same way.
    const L = w.line, n = L.length / 2 - 1; // closed: last point repeats the first
    let sign = 0;
    for (let i = 0; i < n; i++) {
      const a = i, b = (i + 1) % n, c = (i + 2) % n;
      const cr = (L[b * 2]! - L[a * 2]!) * (L[c * 2 + 1]! - L[b * 2 + 1]!) - (L[b * 2 + 1]! - L[a * 2 + 1]!) * (L[c * 2]! - L[b * 2]!);
      if (Math.abs(cr) < 1e-6) continue;
      if (!sign) sign = Math.sign(cr);
      expect(Math.sign(cr)).toBe(sign);
    }
    // A gatehouse for (nearly) every main road out of town.
    const gates = f.landmarks.filter((b) => b.kind === "gatehouse").length;
    expect(gates).toBeGreaterThanOrEqual(3);
    // Suburbs: built blocks outside the wall, not only inside.
    const inWall = (x: number, y: number) => {
      let c = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = L[i * 2]!, yi = L[i * 2 + 1]!, xj = L[j * 2]!, yj = L[j * 2 + 1]!;
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const outside = f.blocks.filter((b) => !inWall(b.x, b.y) && b.zone !== "farm");
    expect(outside.length).toBeGreaterThan(10);
    // Nothing but the wall stands on the wall's line.
    for (const b of f.blocks) for (let i = 0; i < b.poly.length; i += 2) {
      let d = Infinity;
      for (let q = 0; q + 3 < L.length; q += 2) {
        const ax = L[q]!, ay = L[q + 1]!, bx = L[q + 2]!, by = L[q + 3]!;
        const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((b.poly[i]! - ax) * (bx - ax) + (b.poly[i + 1]! - ay) * (by - ay)) / l2));
        d = Math.min(d, Math.hypot(b.poly[i]! - ax - t * (bx - ax), b.poly[i + 1]! - ay - t * (by - ay)));
      }
      expect(d).toBeGreaterThan(w.thickness / 2);
    }
  });
});
