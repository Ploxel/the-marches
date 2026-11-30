// v0.2 living towns: demographic profiles (sim) and growing street plans (render, pure).
import { describe, expect, test } from "vitest";
import { TRADES, townPopulations, townProfile, tradeCount, settlementTier } from "../../src/sim/game/towns";
import { planTown, revealedKey } from "../../src/render/townPlan";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";

const roofs = (pop: number, seed = 1) => {
  const r = townProfile(pop, seed).roofs;
  return r.home + r.shop + r.tavern + r.smithy + r.tannery + r.chapel + r.guard;
};

describe("town profiles", () => {
  test("trade counts follow support values and never drop as a town grows", () => {
    for (const [k, t] of TRADES.entries()) {
      let prev = 0;
      for (let pop = 0; pop <= 6000; pop += 37) {
        const n = tradeCount(pop, t, 42, k);
        expect(n).toBeGreaterThanOrEqual(prev);
        expect(Math.abs(n - pop / t.support)).toBeLessThan(1);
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
    expect(settlementTier(5000)).toBe(4);
    expect(big.roofs.tavern).toBeGreaterThanOrEqual(9); // ~4000/400 taverns + inns
    expect(big.households).toBe(800);
  });

  test("a castle town always keeps a forge and a watch", () => {
    const p = townProfile(100, 9, "castle");
    expect(p.roofs.smithy).toBeGreaterThanOrEqual(1);
    expect(p.roofs.guard).toBeGreaterThanOrEqual(1);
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
    const gap = 0.27 * 0.5;
    for (let i = 0; i < a.lots.length; i++) {
      for (let j = i + 1; j < a.lots.length; j++) {
        expect(Math.hypot(a.lots[i]!.x - a.lots[j]!.x, a.lots[i]!.y - a.lots[j]!.y)).toBeGreaterThanOrEqual(gap - 1e-9);
      }
    }
  });

  test("room for a great city, growing out from the square along the main roads first", () => {
    const plan = planTown(input(11));
    expect(plan.lots.length).toBeGreaterThanOrEqual(roofs(5000));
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
