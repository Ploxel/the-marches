import { describe, expect, it } from "vitest";
import { runLab } from "../../src/lab/run";
import { syntheticSite } from "../../src/lab/terrain";
import { allTileBuildings, buildingLights, NO_DOOR_KINDS, SOLID, T, tileAccess, tileTown, tileWindow, type TileTown } from "../../src/render/townTiles";
import { townProfile } from "../../src/sim/game/towns";
import type { SeatKind } from "../../src/sim/world/townDesign";

function make(kind: "flat" | "river" | "coast", pop: number, seed = 3, seat?: SeatKind): { t: TileTown; isLand: (x: number, y: number) => boolean } {
  const site = syntheticSite(kind, { roads: 4, riverWidth: 2 });
  const r = runLab(site, { seed, pop, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0, ...(seat ? { seat } : {}) }, 4);
  const t = tileTown({ plan: r.plan, shown: r.shown, population: pop, seed, isLand: site.geo.isLand, wall: r.wall, profile: townProfile(pop, seed, seat, site.town) });
  return { t, isLand: site.geo.isLand };
}

describe("townTiles (the town on the RPG's 1 m grid)", () => {
  it("is deterministic", () => {
    const a = make("river", 3000).t, b = make("river", 3000).t;
    const ra = tileWindow(a, -150, -150, 150, 150), rb = tileWindow(b, -150, -150, 150, 150);
    expect(Buffer.from(ra.g).equals(Buffer.from(rb.g))).toBe(true);
    expect(JSON.stringify(ra.bs)).toBe(JSON.stringify(rb.bs));
  });

  it("houses about as many people as it was sized for", () => {
    for (const [kind, pop] of [["flat", 1500], ["river", 3000], ["coast", 10000], ["river", 30000]] as const) {
      const { t } = make(kind, pop);
      expect(t.complete, `${kind} ${pop}`).toBe(true);
      expect(t.capacity / pop, `${kind} ${pop}`).toBeGreaterThan(0.85);
      expect(t.capacity / pop, `${kind} ${pop}`).toBeLessThan(1.15);
    }
    // A metropolis is estimated, and built only where looked at.
    const big = make("river", 3_000_000).t;
    expect(big.complete).toBe(false);
    expect(big.capacity / 3_000_000).toBeGreaterThan(0.85);
    expect(big.capacity / 3_000_000).toBeLessThan(1.15);
  });

  it("builds only whole-tile rectangles of sensible size: no slivers, no tiny huts", () => {
    const { t } = make("river", 10000);
    for (const b of allTileBuildings(t)) {
      for (let q = 0; q < b.rects.length; q += 4) for (let k = 0; k < 4; k++) expect(Number.isInteger(b.rects[q + k])).toBe(true);
      if (b.kind === "house" || b.kind === "hovel" || b.kind === "cottage" || b.kind === "shop" || b.kind === "tavern" || b.kind === "workshop") {
        // The main body: at least 4 m of frontage and 5 m deep, at most 12 m wide.
        const w = b.rects[2]!, h = b.rects[3]!;
        expect(Math.min(w, h), `${b.kind} ${w}×${h}`).toBeGreaterThanOrEqual(4);
        expect(Math.max(w, h), `${b.kind} ${w}×${h}`).toBeGreaterThanOrEqual(5);
        expect(Math.min(w, h), `${b.kind} ${w}×${h}`).toBeLessThanOrEqual(13);
      }
    }
  });

  it("lets people walk from the country to every door (A1), and ways are at least 2 tiles wide", () => {
    for (const [kind, pop] of [["flat", 3000], ["river", 3000], ["coast", 10000]] as const) {
      const { t } = make(kind, pop);
      const R = Math.ceil(t.radius + 40);
      const acc = tileAccess(t, -R, -R, R, R);
      expect(acc.total, `${kind} ${pop}`).toBeGreaterThan(pop / 12);
      expect(acc.unreached.map((b) => `${b.kind}@${b.door}`), `${kind} ${pop}`).toEqual([]);
    }
    for (const pop of [30000, 300000, 3_000_000]) {
      const { t } = make("river", pop);
      const acc = tileAccess(t, -300, -300, 300, 300, 40);
      expect(acc.total, `${pop}`).toBeGreaterThan(500);
      expect(acc.unreached.length, `${pop}`).toBe(0);
    }
    // No street, alley or lane is a single tile wide (a person and a cart, or two people, pass).
    const { t } = make("river", 10000);
    const W = tileWindow(t, -200, -200, 200, 200);
    const narrow = (c: number, d: number) => !SOLID.has(W.g[c + d]!) || !SOLID.has(W.g[c - d]!);
    let bad = 0, ways = 0;
    for (let j = 1; j < W.h - 1; j++) for (let i = 1; i < W.w - 1; i++) {
      const c = j * W.w + i, g = W.g[c]!;
      if (g !== T.STREET && g !== T.ALLEY && g !== T.LANE) continue;
      ways++;
      if (!narrow(c, 1) && !narrow(c, W.w)) bad++;
    }
    expect(bad / ways).toBeLessThan(0.002);
  });

  it("has a few churches, not one per block: parishes, a cathedral in a city, friaries", () => {
    for (const pop of [3000, 30000, 300000]) {
      const { t } = make("river", pop);
      const churches = t.wards.filter((w) => w.church).length + t.landmarks.filter((b) => b.kind === "cathedral").length;
      expect(churches, `${pop}`).toBeGreaterThanOrEqual(1);
      expect(churches, `${pop}`).toBeLessThanOrEqual(Math.sqrt(pop) / 20 + 2);
    }
    const city = make("river", 30000).t;
    expect(city.landmarks.some((b) => b.kind === "cathedral")).toBe(true);
    expect(city.wards.some((w) => w.church === "friary" || w.church === "abbey")).toBe(true);
    // The friary and the abbey are built as such (their precinct is kept whole), and can be walked to.
    const bs = allTileBuildings(city);
    expect(bs.some((b) => b.kind === "friary")).toBe(true);
    expect(bs.some((b) => b.kind === "abbey")).toBe(true);
    const R = Math.ceil(city.radius + 40);
    expect(tileAccess(city, -R, -R, R, R).unreached.map((b) => `${b.kind}@${b.door}`)).toEqual([]);
  });

  it("has a real centre: a square sized to the town with a town hall on it", () => {
    for (const pop of [3000, 30000, 300000]) {
      const { t } = make("river", pop);
      expect(t.plaza, `${pop}`).not.toBeNull();
      const a = t.plaza!.w * t.plaza!.h;
      expect(a, `${pop}`).toBeGreaterThan(2000);
      expect(a, `${pop}`).toBeLessThan(30000);
      expect(t.landmarks.some((b) => b.kind === "townhall")).toBe(true);
    }
  });

  it("walls a city with gates at the roads, and bridges are straight and on the grid", () => {
    const { t } = make("river", 30000);
    expect(t.wall).not.toBeNull();
    expect(t.wall!.gates.length).toBeGreaterThanOrEqual(3);
    // Every wall edge runs along the grid's 8 directions.
    const L = t.wall!.line;
    for (let i = 0; i < L.length; i += 2) {
      const dx = L[(i + 2) % L.length]! - L[i]!, dy = L[(i + 3) % L.length]! - L[i + 1]!;
      expect(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy), `${dx},${dy}`).toBe(true);
    }
    // Bridges: every bridge tile has another bridge (or road) tile on each side along one axis (no staircases).
    const W = tileWindow(t, -400, -400, 400, 400);
    let bridges = 0, stair = 0;
    for (let j = 1; j < W.h - 1; j++) for (let i = 1; i < W.w - 1; i++) {
      const c = j * W.w + i;
      if (W.g[c] !== T.BRIDGE && W.g[c] !== T.WOODBRIDGE) continue;
      bridges++;
      const ok = (d: number) => W.g[c + d] === W.g[c] || W.g[c + d] === T.ROAD || W.g[c + d] === T.DIRT;
      if (!(ok(1) && ok(-1)) && !(ok(W.w) && ok(-W.w))) stair++;
    }
    expect(bridges).toBeGreaterThan(50);
    expect(stair / bridges).toBeLessThan(0.05);
  });

  it("builds nothing on water but bridges", () => {
    for (const kind of ["river", "coast"] as const) {
      const { t, isLand } = make(kind, 10000);
      for (const b of allTileBuildings(t)) for (let q = 0; q < b.rects.length; q += 4) {
        const x = b.rects[q]! + b.rects[q + 2]! / 2, y = b.rects[q + 1]! + b.rects[q + 3]! / 2;
        expect(isLand(t.cx + x / t.k, t.cy + y / t.k), `${kind} ${b.kind}`).toBe(true);
      }
    }
  });

  it("builds a metropolis district on demand, quickly", () => {
    const { t } = make("river", 3_000_000);
    const t0 = performance.now();
    const W = tileWindow(t, 500, 500, 756, 756);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(W.bs.length).toBeGreaterThan(100);
    for (const b of W.bs) if (!NO_DOOR_KINDS.has(b.kind)) expect(b.door).not.toBeNull();
  });

  it("has a working town: shops and workshops, public buildings, wells, a fountain", () => {
    const { t } = make("river", 30000);
    const bs = allTileBuildings(t);
    const n = (k: string) => bs.filter((b) => b.kind === k).length;
    const homes = n("house") + n("hovel") + n("cottage");
    const trade = n("shop") + n("workshop") + n("tavern");
    expect(trade / (trade + homes)).toBeGreaterThan(0.15);
    expect(trade / (trade + homes)).toBeLessThan(0.5);
    for (const k of ["guildhall", "courthouse", "hospital", "granary"]) expect(n(k), k).toBeGreaterThan(0);
    // Shapes beyond the box: merchants' houses round a court, inns round a yard, corner houses, sheds behind workshops.
    expect(n("townhouse")).toBeGreaterThan(3);
    expect(bs.filter((b) => b.kind === "tavern" && b.rects.length >= 12).length).toBeGreaterThan(5);
    expect(bs.filter((b) => b.kind === "house" && b.rects.length === 8).length).toBeGreaterThan(50);
    expect(n("shed")).toBeGreaterThan(10);
    const W = tileWindow(t, -300, -300, 300, 300);
    expect(W.g.filter((v) => v === T.WELL).length).toBeGreaterThan(20);
    expect(W.g.filter((v) => v === T.FOUNTAIN).length).toBeGreaterThan(0);
  });

  it("farms a finite country: furlongs with tracks, windmills and farmsteads in them, woods beyond", () => {
    const { t } = make("river", 10000);
    expect(t.fields).toBeGreaterThan(t.radius + 150);
    expect(t.fields).toBeLessThan(t.radius + 750);
    expect(t.landmarks.filter((b) => b.kind === "windmill").length).toBeGreaterThanOrEqual(2);
    expect(t.landmarks.filter((b) => b.kind === "farmhouse").length).toBeGreaterThanOrEqual(5);
    for (const b of t.landmarks) if (b.kind === "windmill") expect(Math.hypot(b.rects[0]!, b.rects[1]!)).toBeGreaterThan(t.radius);
    const f = Math.round(t.fields);
    const near = tileWindow(t, f - 300, -60, f - 100, 60), far = tileWindow(t, f + 150, -60, f + 350, 60);
    const fieldShare = (W: { g: Uint8Array }) => W.g.filter((v) => v === T.FIELD || v === T.FIELD2 || v === T.FALLOW).length / W.g.length;
    expect(fieldShare(near)).toBeGreaterThan(fieldShare(far));
    expect(far.trees.length).toBeGreaterThan(near.trees.length);
  });

  it("lights some windows at night, the same each time, never in a barn", () => {
    const { t } = make("river", 10000);
    const bs = allTileBuildings(t);
    const lit = bs.filter((b) => buildingLights(b).length > 0);
    expect(lit.length / bs.length).toBeGreaterThan(0.2);
    expect(lit.length / bs.length).toBeLessThan(0.8);
    for (const b of bs) expect(buildingLights(b)).toEqual(buildingLights(b));
    for (const b of bs) if (b.kind === "barn" || b.kind === "shed" || b.kind === "windmill") expect(buildingLights(b)).toEqual([]);
  });
});
