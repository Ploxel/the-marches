import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { HOLDING_DAYS, bestHoldingCell, foundHolding, holdingBlocker } from "../../src/sim/game/actions";
import { countyTax } from "../../src/sim/game/economy";
import { startClaim } from "../../src/sim/game/territory";
import { started } from "./helpers";
import { setCountyOwner } from "../../src/sim/game/territory";
import { SITE, isSite } from "../../src/sim/game/sites";
import { seedRealmPopulation } from "../../src/sim/game/counties";

describe("settlements are founded, not spawned", () => {
  test("claimed counties start rural; founding takes gold, a spot and time", () => {
    const state = started(7, true);
    const p = state.realms[state.playerId]!;
    p.gold = 2000;
    seedRealmPopulation(state, p.id, 4000);
    // v0.5: towns keep two casillas apart — settle outward until a casilla three steps from the capital is ours.
    const dist = new Map<number, number>([[p.capital, 0]]);
    const q = [p.capital];
    for (let i = 0; i < q.length; i++) for (const nb of state.geo.counties[q[i]!]!.neighbors) if (!dist.has(nb)) {
      dist.set(nb, dist.get(q[i]!)! + 1);
      if (dist.get(nb)! <= 3) q.push(nb);
    }
    // (and room for a town: no other town too close)
    const target = q.find((c) => dist.get(c) === 3 && !state.countyOwner[c] && bestHoldingCell(state, c) >= 0 && state.links[c]!.some((l) => !l.sea && dist.get(l.to) === 2))!;
    const step2 = state.links[target]!.find((l) => !l.sea && dist.get(l.to) === 2)!.to;
    if (!state.countyOwner[step2]) setCountyOwner(state, step2, p.id);
    startClaim(state, p, target);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.countyOwner[target]).toBe(p.id);
    expect(state.counties[target]!.holdings.length).toBe(0); // no town appears by itself
    const ruralTax = countyTax(state, state.counties[target]!);

    // Next to the capital's town a town is refused.
    expect(holdingBlocker(state, p, step2, state.geo.counties[step2]!.seat)).toMatch(/Too close/);

    const cell = bestHoldingCell(state, target);
    expect(cell).toBeGreaterThanOrEqual(0);
    expect(foundHolding(state, p, target, cell, "city")).toBe(true);
    expect(state.counties[target]!.holdings[0]!.daysLeft).toBe(HOLDING_DAYS);
    for (let t = 0; t < HOLDING_DAYS + 2; t++) step(state);
    expect(state.counties[target]!.holdings[0]!.daysLeft).toBe(0);
    expect(state.counties[target]!.kind).toBe("city");
    expect(countyTax(state, state.counties[target]!)).toBeGreaterThan(ruralTax);
  });

  test("the AI founds its own settlements, always well apart", () => {
    const state = started(13);
    for (let t = 0; t < 2500 && state.phase === "play"; t++) step(state);
    const kingdomsHoldings = state.counties.filter((c, i) => {
      const o = state.countyOwner[i]!;
      return o && state.realms[o]!.kind === "kingdom" && c.holdings.length > 0;
    }).length;
    expect(kingdomsHoldings).toBeGreaterThan(15);
    // One settlement per casilla; towns keep two casillas apart; castles never side by side (v0.5).
    const town = (c: number) => state.counties[c]!.holdings.some((h) => h.kind !== "castle");
    for (const c of state.counties) {
      expect(c.holdings.length).toBeLessThanOrEqual(1);
      if (!c.holdings.length) continue;
      const ring1 = state.geo.counties[c.id]!.neighbors;
      if (town(c.id)) {
        for (const x of [...ring1, ...ring1.flatMap((n) => state.geo.counties[n]!.neighbors)]) if (x !== c.id) expect(town(x)).toBe(false);
      } else {
        for (const nb of ring1) expect(state.counties[nb]!.holdings.some((h) => h.kind === "castle")).toBe(false);
      }
    }
  });
});
