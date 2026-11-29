import { describe, it, expect } from "vitest";
import { tickEconomy } from "../../src/sim/economy/economyModule";

describe("tickEconomy", () => {
  it("gold accrues from territory tiles + trade-connected city pairs", () => {
    const delta = tickEconomy({
      territoryTileCount: 4,
      cityCount: 0,
      connectedCityPairs: 1,
      currentGold: 0,
      currentPopulation: 0,
      currentArmy: 0,
    });
    expect(delta.goldDelta).toBeCloseTo(2.3, 10);
  });

  it("population cap = tiles + per-city bonus", () => {
    const delta = tickEconomy({
      territoryTileCount: 4,
      cityCount: 1,
      connectedCityPairs: 0,
      currentGold: 0,
      currentPopulation: 0,
      currentArmy: 0,
    });
    expect(delta.populationCap).toBe(14);
  });

  it("population grows by 1/tick toward cap, stops at cap", () => {
    const base = {
      territoryTileCount: 4,
      cityCount: 1,
      connectedCityPairs: 0,
      currentGold: 0,
      currentArmy: 0,
    };
    const underCap = tickEconomy({ ...base, currentPopulation: 10 });
    expect(underCap.populationDelta).toBe(1);

    const atCap = tickEconomy({ ...base, currentPopulation: 14 });
    expect(atCap.populationDelta).toBe(0);
  });

  it("army: free levy regen when below the territory-based cap, no gold cost", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 50,
      currentPopulation: 0,
      currentArmy: 0,
    });
    expect(delta.armyDelta).toBe(1);
    expect(delta.goldDelta).toBeCloseTo(0.5, 10);
  });

  it("army: paid growth beyond the levy cap costs gold when affordable", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 50,
      currentPopulation: 0,
      currentArmy: 2,
    });
    expect(delta.armyDelta).toBe(1);
    expect(delta.goldDelta).toBeCloseTo(0.5 - 5, 10);
  });

  it("army: insufficient gold blocks paid growth beyond the levy cap", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 3,
      currentPopulation: 0,
      currentArmy: 2,
    });
    expect(delta.armyDelta).toBe(0);
    expect(delta.goldDelta).toBeCloseTo(0.5, 10);
  });

  it("army: continuous upkeep drains gold every tick for paid troops above the cap, independent of raise attempts", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 3,
      currentPopulation: 0,
      currentArmy: 5,
    });
    expect(delta.armyDelta).toBe(0);
    expect(delta.goldDelta).toBeCloseTo(0.2, 10);
  });

  it("army: does not raise a paid troop whose upkeep would wipe out the realm's net income", () => {
    const delta = tickEconomy({
      territoryTileCount: 1, // gross income 0.5
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 50,
      currentPopulation: 0,
      currentArmy: 4, // levy cap 2 -> 2 paid already; a 3rd would leave 0.5 - 0.3 = 0.2 < 0.25
    });
    expect(delta.armyDelta).toBe(0);
    expect(delta.goldDelta).toBeCloseTo(0.5 - 0.2, 10);
  });

  it("army: paid troops desert while the treasury is negative, so the realm recovers", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: -5,
      currentPopulation: 0,
      currentArmy: 6, // 4 paid above the levy cap of 2
    });
    expect(delta.armyDelta).toBe(-1);
  });

  it("army: levy troops never desert, even when bankrupt", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: -5,
      currentPopulation: 0,
      currentArmy: 2, // exactly at the levy cap, nothing paid
    });
    expect(delta.armyDelta).toBe(0);
  });

  it("army: upkeep can exceed territory income, driving goldDelta negative under an overextended paid army", () => {
    const delta = tickEconomy({
      territoryTileCount: 1,
      cityCount: 0,
      connectedCityPairs: 0,
      currentGold: 3,
      currentPopulation: 0,
      currentArmy: 10,
    });
    expect(delta.armyDelta).toBe(0);
    expect(delta.goldDelta).toBeCloseTo(-0.3, 10);
  });
});
