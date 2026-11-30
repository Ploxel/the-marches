import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { HOLDING_DAYS, HOLDING_MIN_SPACING, bestHoldingCell, foundHolding, holdingBlocker } from "../../src/sim/game/actions";
import { countyTax } from "../../src/sim/game/economy";
import { startClaim } from "../../src/sim/game/territory";
import { started } from "./helpers";
import { seedRealmPopulation } from "../../src/sim/game/counties";

describe("settlements are founded, not spawned", () => {
  test("claimed counties start rural; founding takes gold, a spot and time", () => {
    const state = started(7, true);
    const p = state.realms[state.playerId]!;
    p.gold = 2000;
    seedRealmPopulation(state, p.id, 4000);
    const target = state.geo.counties[p.capital]!.neighbors.find((c) => state.countyOwner[c] === 0)!;
    startClaim(state, p, target);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.countyOwner[target]).toBe(p.id);
    expect(state.counties[target]!.holdings.length).toBe(0); // no town appears by itself
    const ruralTax = countyTax(state, state.counties[target]!);

    // Too close to the capital's castle is refused.
    const capSeat = state.geo.counties[p.capital]!.seat;
    const tooClose = state.geo.counties[target]!.cells.find((c) =>
      Math.hypot(state.world.cx[c]! - state.world.cx[capSeat]!, state.world.cy[c]! - state.world.cy[capSeat]!) < HOLDING_MIN_SPACING);
    if (tooClose !== undefined) expect(holdingBlocker(state, p, target, tooClose)).toMatch(/Too close/);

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
    const all: number[] = [];
    for (const c of state.counties) for (const h of c.holdings) all.push(h.cell);
    const kingdomsHoldings = state.counties.filter((c, i) => {
      const o = state.countyOwner[i]!;
      return o && state.realms[o]!.kind === "kingdom" && c.holdings.length > 0;
    }).length;
    expect(kingdomsHoldings).toBeGreaterThan(20);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const d = Math.hypot(state.world.cx[all[i]!]! - state.world.cx[all[j]!]!, state.world.cy[all[i]!]! - state.world.cy[all[j]!]!);
        expect(d).toBeGreaterThanOrEqual(HOLDING_MIN_SPACING - 0.01);
      }
    }
  });
});
