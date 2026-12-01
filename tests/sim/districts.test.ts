import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { buildBlocker, startBuilding, upgradeBlocker, upgradeHolding } from "../../src/sim/game/actions";
import { districtLevel, districtSlots, levelOf, migrateCounty } from "../../src/sim/game/districts";
import { fortLevel } from "../../src/sim/game/armies";
import { started } from "./helpers";

describe("settlements after CK3: holding levels and districts", () => {
  test("a district cannot rise above its holding's level; raising the holding opens it", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    p.gold = 10_000;
    expect(startBuilding(state, p, p.capital, "market", seat.id)).toBe(true);
    expect(buildBlocker(state, p, p.capital, "farms", seat.id)).toMatch(/Already building/);
    for (let t = 0; t < 200; t++) step(state);
    expect(districtLevel(county, "market")).toBe(1);
    expect(buildBlocker(state, p, p.capital, "market", seat.id)).toMatch(/Raise .* to level 2/);
    county.population = 50_000; // a big town
    expect(upgradeBlocker(state, p, p.capital, seat.id)).toBeNull();
    expect(upgradeHolding(state, p, p.capital, seat.id)).toBe(true);
    for (let t = 0; t < 400; t++) step(state);
    expect(levelOf(seat)).toBe(2);
    expect(buildBlocker(state, p, p.capital, "market", seat.id)).toBeNull();
  });

  test("slots grow with the settlement and the capital has one more", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    county.population = 100;
    const small = districtSlots(state, county, seat);
    county.population = 50_000;
    const big = districtSlots(state, county, seat);
    expect(small).toBe(2); // 1 + capital
    expect(big).toBe(7); // 6 + capital
  });

  test("castle level and walls raise the fort", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    county.kind = seat.kind = "castle";
    const base = fortLevel(state, p.capital);
    seat.level = 3;
    expect(fortLevel(state, p.capital)).toBe(base + 2);
    seat.districts = [{ id: "walls", level: 2 }];
    expect(fortLevel(state, p.capital)).toBe(base + 2 + 3);
  });

  test("old saves move county buildings onto the principal settlement", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    Object.assign(county, { buildings: ["market", "walls"], construction: { id: "farms", daysLeft: 30 } });
    migrateCounty(county);
    expect(districtLevel(county, "market")).toBe(1);
    expect(districtLevel(county, "walls")).toBe(1);
    expect(county.holdings[0]!.works?.what).toBe("farms");
    expect("buildings" in county).toBe(false);
  });
});
