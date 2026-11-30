// v0.2 living towns: demographic profiles (sim) and growing street plans (render, pure).
import { describe, expect, test } from "vitest";
import { TRADES, TIER_POP, roadsForTier, roofsOf, townPopulations, townProfile, townSite, tradeCount, settlementTier, type TownSite } from "../../src/sim/game/towns";
import { QUARTER_GUILDS, circumference, planTown, pointInConvex, polyArea } from "../../src/render/townPlan";
import { ROAD_CELL, lineCells, rasterizeTown, toRuns } from "../../src/render/townGrid";
import { SUB } from "../../src/sim/world/subcells";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";

const roofs = (pop: number, seed = 1) => roofsOf(townProfile(pop, seed));
const inland: TownSite = { river: false, coast: false, climate: "temperate" };
const port: TownSite = { river: true, coast: true, climate: "temperate" };

describe("town profiles", () => {
  test("trade counts follow support values and never drop as a town grows", () => {
    for (const [k, t] of TRADES.entries()) {
      let prev = 0;
      for (let pop = 0; pop <= 6000; pop += 37) {
        const n = tradeCount(pop, t, 42, k, port);
        expect(n).toBeGreaterThanOrEqual(prev);
        if (pop >= (t.minPop ?? 0) && (t.first === undefined || pop < t.first || pop / t.support >= 1)) expect(Math.abs(n - pop / t.support)).toBeLessThan(1);
        prev = n;
      }
    }
  });

  test("a bigger town has more roofs, more trades and a higher tier", () => {
    const small = townProfile(250, 3);
    const big = townProfile(4000, 3);
    expect(roofs(4000, 3)).toBeGreaterThan(roofs(250, 3) * 5);
    expect(big.trades.length).toBeGreaterThan(small.trades.length);
    expect(big.tier).toBeGreaterThan(small.tier);
    expect(settlementTier(0)).toBe(0);
    expect(settlementTier(7000)).toBe(9);
    const taverns = big.trades.filter((x) => x.kind === "tavern").reduce((a, x) => a + x.count, 0);
    expect(taverns).toBeGreaterThanOrEqual(9); // ~4000/400 taverns + inns
    expect(big.households).toBe(800);
    expect(big.clergy).toBe(100);
  });

  test("a castle town always keeps a forge and a watch", () => {
    const p = townProfile(100, 9, "castle");
    expect(p.buildings.some((b) => b.kind === "smithy")).toBe(true);
    expect(p.buildings.some((b) => b.kind === "guard")).toBe(true);
  });

  test("first-building thresholds, minimum sizes and site requirements", () => {
    const hamlet = townProfile(130, 4, undefined, inland);
    expect(hamlet.trades.map((x) => x.name)).toEqual(expect.arrayContaining(["Taverns", "Blacksmiths", "Millers"]));
    expect(hamlet.trades.some((x) => x.name === "Jewellers")).toBe(false);
    const dry = townProfile(3000, 4, undefined, inland);
    const wet = townProfile(3000, 4, undefined, port);
    for (const name of ["Tanners", "Dyers", "Fishermen", "Boatwrights", "Fishmongers"]) {
      expect(dry.trades.some((x) => x.name === name)).toBe(false);
      expect(wet.trades.some((x) => x.name === name)).toBe(true);
    }
    expect(townProfile(1700, 4).trades.some((x) => x.name === "Town hall")).toBe(true);
    expect(townProfile(1500, 4).trades.some((x) => x.name === "Town hall")).toBe(false);
  });

  test("roads open with the size of the town", () => {
    expect(roadsForTier(0)).toBe(2);
    expect(roadsForTier(4)).toBe(4);
    expect(roadsForTier(9)).toBe(6);
  });

  test("a town's site comes from the map: river, coast and climate", () => {
    const state = started(2, true);
    const w = state.world;
    let riverCell = -1;
    for (let c = 0; c < w.cellCount && riverCell < 0; c++) if (!w.water[c] && w.river[c]! > 0) riverCell = c;
    expect(townSite(state, riverCell).river).toBe(true);
    let desert = -1;
    for (let c = 0; c < w.cellCount && desert < 0; c++) if (!w.water[c] && w.biome[c] === 1) desert = c;
    if (desert >= 0) expect(townSite(state, desert).climate).toBe("arid");
  });

  test("a county's people are split between its settlements, or cluster at the seat while rural", () => {
    const state = started(2, true);
    const p = state.realms[state.playerId]!;
    const cap = state.counties[p.capital]!;
    const pops = townPopulations(cap);
    expect(pops.reduce((a, b) => a + b, 0)).toBeCloseTo(cap.population, 6);
    const rural = state.counties.find((c, i) => state.countyOwner[i] === p.id && !c.holdings.length)!;
    expect(townPopulations(rural)[0]).toBeLessThan(rural.population);
  });

  test("a county remembers its peak, so a shrinking town leaves ruins that fade", () => {
    const state = started(2, true);
    const p = state.realms[state.playerId]!;
    const cap = state.counties[p.capital]!;
    step(state);
    const before = cap.population;
    cap.population *= 0.5;
    p.population -= before * 0.5;
    step(state);
    expect(cap.peak).toBeGreaterThan(cap.population * 1.5);
    for (let d = 0; d < 365 * 15; d++) step(state);
    expect(cap.peak - cap.population).toBeLessThan(before * 0.5 * 0.5);
  });
});

describe("town plans (top-down wards)", () => {
  const input = (seed: number, extra: Partial<Parameters<typeof planTown>[0]> = {}) => ({
    seed,
    x: 100,
    y: 100,
    roads: [0, 1, 2, 3, 4, 5].map((k) => ({ a: k * 1.05 + 0.2, len: 40 })),
    isLand: () => true,
    scale: 0.5,
    seat: "castle" as const,
    ...extra,
  });

  test("deterministic, ordered by reveal key", () => {
    const a = planTown(input(7));
    const b = planTown(input(7));
    expect(a.buildings).toEqual(b.buildings);
    for (let i = 1; i < a.buildings.length; i++) expect(a.buildings[i]!.key).toBeGreaterThanOrEqual(a.buildings[i - 1]!.key);
  });

  test("buildings never overlap and stay on dry land", () => {
    const plan = planTown(input(3, { isLand: (x: number) => x < 101.2 }));
    const bs = plan.buildings;
    expect(bs.length).toBeGreaterThan(30);
    for (const b of bs) for (let k = 0; k < b.poly.length; k += 2) expect(b.poly[k]!).toBeLessThan(101.2);
    for (const a of bs) for (const o of bs) if (a !== o) expect(pointInConvex(o.poly, a.x, a.y)).toBe(false);
    expect(bs.some((b) => b.water)).toBe(true);
  });

  test("room for a metropolis; wards by location", () => {
    const plan = planTown(input(11));
    expect(plan.buildings.length).toBeGreaterThanOrEqual(roofs(TIER_POP[8]!));
    const wards = new Set(plan.patches.map((p) => p.ward));
    for (const w of ["market", "castle", "merchant", "patriciate", "craft", "common", "slum"]) expect(wards.has(w as never)).toBe(true);
    expect(plan.patches[plan.plaza]!.ward).toBe("market");
    expect(plan.patches.filter((p) => p.ward === "craft").map((p) => p.guild).sort()).toEqual([...QUARTER_GUILDS].sort());
    expect(plan.buildings.filter((b) => b.landmark).length).toBe(1); // the keep
  });

  test("grows from the square, main-road frontage first", () => {
    const plan = planTown(input(5));
    const bs = plan.buildings;
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(bs.slice(0, 25).map((b) => b.d))).toBeLessThan(avg(bs.slice(-60).map((b) => b.d)));
    const share = (list: typeof bs) => list.filter((b) => b.onRoad).length / list.length;
    expect(share(bs.slice(0, 40))).toBeGreaterThan(share(bs));
  });

  test("a wall follows the outline of the inner wards", () => {
    const plan = planTown(input(9));
    const inner = new Set(plan.buildings.slice(0, 100).map((b) => b.patch));
    inner.add(plan.plaza);
    const ring = circumference(plan, inner)!;
    expect(ring.length).toBeGreaterThanOrEqual(12);
    expect(Math.abs(polyArea(ring))).toBeGreaterThan(Math.abs(polyArea(plan.patches[plan.plaza]!.poly)) * 3);
  });

  test("a hamlet is small and has no quarters", () => {
    const plan = planTown(input(4, { rural: true, seat: undefined }));
    expect(plan.patches.filter((p) => p.ward !== "farm").length).toBeLessThan(20);
    expect(plan.patches.some((p) => p.ward === "craft")).toBe(false);
  });
});

describe("towns on the subcell grid", () => {
  const plan = () => planTown({ seed: 21, x: 100, y: 100, roads: [0, 1, 2, 3].map((k) => ({ a: k * 1.6, len: 40 })), isLand: (x: number) => x < 102, scale: 0.5, seat: "castle" });
  const water = (sx: number) => sx >= 102 * SUB;

  test("every building gets its own dry subcells; roads keep theirs", () => {
    const p = plan();
    const r = rasterizeTown(p, (sx) => water(sx));
    const seen = new Set<string>();
    let withCells = 0;
    r.building.forEach((cells, bi) => {
      if (cells.length) withCells++;
      for (let q = 0; q < cells.length; q += 2) {
        const key = `${cells[q]},${cells[q + 1]}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        expect(water(cells[q]!)).toBe(false);
        expect(r.cells[(cells[q + 1]! - r.y0) * r.w + (cells[q]! - r.x0)]).toBe(bi);
      }
    });
    expect(withCells / p.buildings.length).toBeGreaterThan(0.95);
    expect([...r.cells].filter((v) => v === ROAD_CELL).length).toBeGreaterThan(50);
    // A typical house is a few subcells, not a speck.
    const sizes = r.building.map((c) => c.length / 2).filter((n) => n > 0).sort((a, b) => a - b);
    expect(sizes[sizes.length >> 1]).toBeGreaterThanOrEqual(4);
  });

  test("runs cover exactly the cells", () => {
    const cells = [5, 1, 6, 1, 7, 1, 9, 1, 5, 2, 5, 2];
    const runs = toRuns(cells);
    const triples = [];
    for (let k = 0; k < runs.length; k += 3) triples.push(runs.slice(k, k + 3).join(":"));
    expect(triples.sort()).toEqual(["1:5:8", "1:9:10", "2:5:6"]);
    expect(lineCells(0, 0, 1, 1, 1).length).toBeGreaterThan(SUB * 2);
  });
});
