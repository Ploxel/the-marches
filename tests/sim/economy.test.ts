import { hasDistrict } from "../../src/sim/game/districts";
import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { raiseArmy } from "../../src/sim/game/armies";
import { armyUpkeep, grossIncome } from "../../src/sim/game/economy";
import { formatDate } from "../../src/sim/game/calendar";
import { onCountyCaptured, seedRealmPopulation } from "../../src/sim/game/counties";
import { startBuilding } from "../../src/sim/game/actions";
import { claimBlocker, startClaim } from "../../src/sim/game/territory";
import { started } from "./helpers";

describe("calendar", () => {
  test("one tick is one day", () => {
    expect(formatDate(0)).toBe("1 Deepfrost 1100 AC");
    expect(formatDate(31)).toBe("1 Thawing 1100 AC");
    expect(formatDate(365)).toBe("1 Deepfrost 1101 AC");
  });
});

describe("counties and claims", () => {
  test("realm area and fertility match the counties they own", () => {
    const state = started(5);
    for (let t = 0; t < 400; t++) step(state);
    const area = new Map<number, number>();
    state.countyOwner.forEach((o, c) => o && area.set(o, (area.get(o) ?? 0) + state.geo.counties[c]!.area));
    for (const r of state.realms) if (r?.id) expect(r.area).toBeCloseTo(area.get(r.id) ?? 0, 0);
  });

  test("settling an unclaimed neighbour takes gold, settlers and time", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    p.gold = 1000;
    seedRealmPopulation(state, p.id, 3000);
    const ring = state.geo.counties[p.capital]!.neighbors.flatMap((c) => state.geo.counties[c]!.neighbors);
    const target = ring.find((c) => !claimBlocker(state, p, c));
    expect(target).toBeDefined();
    expect(startClaim(state, p, target!)).toBe(true);
    expect(p.gold).toBeLessThan(1000);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.countyOwner[target!]).toBe(p.id);
  });

  test("a conquered county starts at low control and recovers", () => {
    const state = started(5);
    const county = state.counties[state.realms[state.playerId]!.capital]!;
    onCountyCaptured(county);
    expect(county.control).toBe(30);
    for (let t = 0; t < 100; t++) step(state);
    expect(county.control).toBeGreaterThan(40);
  });

  test("buildings take gold and time", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    p.gold = 1000;
    expect(startBuilding(state, p, p.capital, "market")).toBe(true);
    for (let t = 0; t < 200; t++) step(state);
    expect(hasDistrict(state.counties[p.capital]!, "market")).toBe(true);
  });
});

describe("economy", () => {
  test("armies cost more far from home, and debt makes them desert", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    state.counties[p.capital]!.levies = 3000;
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    const home = armyUpkeep(state, army);
    let far = -1;
    for (let c = 0; c < state.geo.count; c++) {
      if (state.countyOwner[c] && state.countyOwner[c] !== p.id && Math.abs(state.geo.counties[c]!.x - state.geo.counties[p.capital]!.x) > 600) {
        far = c;
        break;
      }
    }
    army.county = far;
    expect(armyUpkeep(state, army)).toBeGreaterThan(home * 2);
    p.gold = -100;
    army.county = p.capital;
    const before = army.size;
    for (let t = 0; t < 30; t++) step(state);
    expect(army.size).toBeLessThan(before);
  });

  test("income grows as the realm grows", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const early = grossIncome(state, p);
    seedRealmPopulation(state, p.id, 5000);
    for (const nb of state.geo.counties[p.capital]!.neighbors) {
      p.gold = 400;
      startClaim(state, p, nb);
    }
    p.gold = 0;
    for (let t = 0; t < 400; t++) step(state);
    expect(grossIncome(state, p)).toBeGreaterThan(early);
  });
});
