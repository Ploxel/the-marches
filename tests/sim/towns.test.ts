// v0.2 living towns: demographic profiles (sim) and growing street plans (render, pure).
import { describe, expect, test } from "vitest";
import { TRADES, TIER_POP, PEOPLE_PER_ROOF, roadsForTier, roofsOf, townPopulations, townProfile, townSite, tradeCount, settlementTier, type TownSite } from "../../src/sim/game/towns";
import { planTown, revealedKey, type Lot } from "../../src/render/townPlan";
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

describe("town plans", () => {
  const input = (seed: number) => ({
    seed,
    x: 100,
    y: 100,
    roads: [{ a: 0, len: 40 }, { a: 2.1, len: 35 }, { a: 4.0, len: 50 }],
    isLand: () => true,
    scale: 0.5,
  });

  test("deterministic, ordered by reveal key, with spaced lots", () => {
    const a = planTown(input(7));
    const b = planTown(input(7));
    expect(a.lots).toEqual(b.lots);
    for (let i = 1; i < a.lots.length; i++) expect(a.lots[i]!.key).toBeGreaterThanOrEqual(a.lots[i - 1]!.key);
    const gap = 0.24 * 0.5;
    for (let i = 0; i < a.lots.length; i++) {
      for (let j = i + 1; j < a.lots.length; j++) {
        expect(Math.hypot(a.lots[i]!.x - a.lots[j]!.x, a.lots[i]!.y - a.lots[j]!.y)).toBeGreaterThanOrEqual(gap - 1e-9);
      }
    }
  });

  test("room for a great city, growing out from the square along the main roads first", () => {
    const plan = planTown(input(11));
    expect(plan.lots.length).toBeGreaterThanOrEqual(roofs(TIER_POP[8]!));
    const first = plan.lots.slice(0, 20);
    expect(first.every((l) => l.rank === 0)).toBe(true);
    const avg = (ls: typeof plan.lots) => ls.reduce((s, l) => s + l.d, 0) / ls.length;
    expect(avg(first)).toBeLessThan(avg(plan.lots.slice(-50)));
    expect(plan.lots.some((l) => l.rank === 1)).toBe(true);
    expect(plan.lots.some((l) => l.rank === 2)).toBe(true);
    expect(revealedKey(plan, 30)).toBeLessThan(revealedKey(plan, 200));
  });

  test("streets stop at the water and lots stay on land", () => {
    const plan = planTown({ ...input(3), isLand: (x: number) => x < 101.5 });
    expect(plan.lots.every((l) => l.x < 101.5)).toBe(true);
    for (const st of plan.streets) for (let i = 0; i < st.pts.length; i += 2) if (i > 0) expect(st.pts[i]!).toBeLessThan(101.5);
  });
});

describe("town plans: growth stages", () => {
  const six = (seed: number) => ({
    seed,
    x: 100,
    y: 100,
    roads: [0, 1, 2, 3, 4, 5].map((k) => ({ a: k * 1.05 + 0.2, len: 40 })),
    isLand: () => true,
    scale: 0.5,
  });
  const roofsAt = (tier: number) => Math.round(2 + TIER_POP[tier - 1]! / PEOPLE_PER_ROOF);

  test("a village fills two roads; new roads open as the town reaches each size", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const plan = planTown(six(seed));
      const roadsBy = (n: number) => new Set(plan.lots.slice(0, n).filter((l) => l.rank === 0).map((l) => l.road)).size;
      expect(roadsBy(roofsAt(2) - 3)).toBeLessThanOrEqual(2); // a village
      expect(roadsBy(roofsAt(8) + 30)).toBeGreaterThanOrEqual(5); // a big city
    }
  });

  test("dense core, looser suburbs", () => {
    const plan = planTown(six(9));
    const spacing = (ls: Lot[]) => {
      let sum = 0;
      for (const l of ls) {
        let best = Infinity;
        for (const o of plan.lots) if (o !== l) best = Math.min(best, Math.hypot(o.x - l.x, o.y - l.y));
        sum += best;
      }
      return sum / ls.length;
    };
    const core = plan.lots.filter((l) => l.d < 2 * 0.5);
    const outer = plan.lots.filter((l) => l.d > 6 * 0.5);
    expect(spacing(core)).toBeLessThan(spacing(outer));
  });

  test("some towns grow in rings; lots by the water know it", () => {
    const ringed = [...Array(20).keys()].map((s) => planTown(six(s + 1))).filter((p) => p.ringed);
    expect(ringed.length).toBeGreaterThan(2);
    expect(ringed.length).toBeLessThan(14);
    const shore = planTown({ ...six(3), isLand: (x: number) => x < 102 });
    expect(shore.lots.some((l) => l.water)).toBe(true);
    expect(shore.lots.some((l) => !l.water)).toBe(true);
  });
});
