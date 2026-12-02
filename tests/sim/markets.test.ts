import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { foodTick, foodStored } from "../../src/sim/game/food";
import { marketHolder, marketOf, updatePrices, PRICE_MAX } from "../../src/sim/game/markets";
import { RESOURCES } from "../../src/sim/game/resources";
import { forceWar, started } from "./helpers";
import { raiseArmy } from "../../src/sim/game/armies";
import { countyPopCap } from "../../src/sim/game/counties";
import type { GameState } from "../../src/sim/game/types";

/** Run the food reckoning for the next month. */
function nextMonth(state: GameState): void {
  state.foodMonth = (state.foodMonth ?? 0) - 1;
  foodTick(state);
}

describe("v0.5 food in three layers", () => {
  test("a realm starts with food in store and nobody starves in a normal first year", () => {
    const state = started(21, true);
    const p = state.realms[state.playerId]!;
    for (let d = 0; d < 365; d++) step(state);
    expect(foodStored(state, p.id)).toBeGreaterThan(0);
    const famished = state.counties.filter((c) => state.countyOwner[c.id] === p.id && (c.hunger ?? 0) > 0.05);
    expect(famished.length).toBe(0);
  });

  test("a town cut off with an empty granary goes hungry and loses people", () => {
    const state = started(22, true);
    const p = state.realms[state.playerId]!;
    step(state);
    const town = state.counties[p.capital]!;
    const enemy = state.realms.find((r) => r?.alive && r.kind === "kingdom" && r.id !== p.id)!;
    // An enemy army in the town: besieged, cut off from the realm's stores and the market.
    state.counties[enemy.capital]!.levies = 2000;
    const army = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    army.county = p.capital;
    forceWar(state, enemy.id, p.id); // v0.4.1: only an enemy at war besieges (B2)
    town.food = 0;
    const before = town.population;
    nextMonth(state);
    expect(town.hunger ?? 0).toBeGreaterThan(0.3);
    expect(town.population).toBeLessThan(before);
  });

  test("burned fields can't feed a full town: the stores are drawn down", () => {
    const state = started(23, true);
    const p = state.realms[state.playerId]!;
    step(state);
    const town = state.counties[p.capital]!;
    // A full town: its people need all the land it has.
    for (const c of state.counties) if (state.countyOwner[c.id] === p.id) c.population = countyPopCap(state, c);
    nextMonth(state);
    const fed = town.foodAcc!.grown;
    for (const c of state.counties) if (state.countyOwner[c.id] === p.id) c.devastation = 1;
    nextMonth(state);
    expect(town.foodAcc!.grown).toBeLessThan(fed);
  });
});

describe("v0.5 markets", () => {
  test("every cell belongs to a market, and its centre is a town", () => {
    const state = started(24, true);
    expect(state.markets!.length).toBeGreaterThan(5);
    expect(state.cellMarket!.every((m) => m >= 0)).toBe(true);
    for (const m of state.markets!) expect(state.counties[m.centre]!.holdings.length).toBeGreaterThan(0);
  });

  test("a good is dearer where it is scarce; profit is shared by influence", () => {
    const state = started(25, true);
    for (let d = 0; d < 120; d++) step(state);
    updatePrices(state);
    const prices = RESOURCES.map((r) => state.markets!.map((m) => m.prices[r.id]!));
    const spread = prices.filter((row) => Math.max(...row) > 1.2 && Math.min(...row) < 0.9);
    expect(spread.length).toBeGreaterThan(3); // unequal land, unequal prices
    for (const row of prices) for (const v of row) expect(v).toBeLessThanOrEqual(PRICE_MAX);
    const m = marketOf(state, state.realms[state.playerId]!.capital)!;
    const shares = Object.values(m.influence ?? {});
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    // The holder of the market town has the boosted share; everyone with people there has some.
    const holder = marketHolder(state, m);
    if (holder) expect(m.influence![holder]!).toBeGreaterThan(0.09);
    expect(m.influence![state.playerId] ?? 0).toBeGreaterThan(0);
  });
});

describe("v0.5 caravans", () => {
  test("neighbouring markets are joined by routes, by land or sea, that carry goods from cheap to dear", async () => {
    const { buildTradeRoutes } = await import("../../src/sim/game/caravans");
    const state = started(26, true);
    buildTradeRoutes(state);
    const routes = state.tradeRoutes!;
    expect(routes.length).toBeGreaterThanOrEqual(state.markets!.length - 1);
    for (const r of routes.filter((x) => x.kind === "land")) {
      expect(r.path[0]).toBe(state.markets![r.a]!.centre);
      expect(r.path[r.path.length - 1]).toBe(state.markets![r.b]!.centre);
      // Land routes never take ship.
      for (let i = 0; i + 1 < r.path.length; i++) expect(state.links[r.path[i]!]!.some((l) => l.to === r.path[i + 1] && !l.sea)).toBe(true);
    }
    expect(routes.some((r) => r.kind === "sea")).toBe(true);
    expect(routes.some((r) => r.kind === "land")).toBe(true);
    // The AI is frozen here: give every pair of market-town holders a trade agreement.
    const holders = [...new Set(state.markets!.map((m) => state.countyOwner[m.centre]!))].filter((x) => x);
    for (const a of holders) for (const b of holders) if (a < b) state.pacts.push({ a, b, kind: "trade", until: 1e9 });
    for (let d = 0; d < 200; d++) step(state);
    const busy = routes.filter((r) => r.goods.length);
    expect(busy.length).toBeGreaterThan(0);
    // Goods leave the cheaper market: on the whole, they arrive where they still sell dearer.
    const ratios: number[] = [];
    for (const r of busy) for (const g of r.goods) {
      const to = g.from === r.a ? r.b : r.a;
      ratios.push(state.markets![to]!.prices[g.id]! / state.markets![g.from]!.prices[g.id]!);
    }
    expect(ratios.reduce((a, b) => a + b, 0) / ratios.length).toBeGreaterThanOrEqual(1);
    expect(busy.every((r) => r.value > 0)).toBe(true);
  });

  test("an occupied cell on the way closes the route", async () => {
    const { buildTradeRoutes } = await import("../../src/sim/game/caravans");
    const state = started(27, true);
    buildTradeRoutes(state);
    const r = state.tradeRoutes!.find((x) => x.kind === "land" && x.path.length > 2)!;
    state.counties[r.path[1]!]!.occupier = state.playerId;
    updatePrices(state);
    expect(r.open).toBe(false);
    expect(r.goods.length).toBe(0);
  });
});

describe("v0.5 trade needs dealings, and wears its own roads", () => {
  test("without any pact between the market towns' rulers a route stays shut; with one it opens and tracks appear", async () => {
    const { buildTradeRoutes } = await import("../../src/sim/game/caravans");
    const state = started(28, true);
    buildTradeRoutes(state);
    const r = state.tradeRoutes!.find((x) => x.kind === "land" && state.countyOwner[state.markets![x.a]!.centre] !== state.countyOwner[state.markets![x.b]!.centre])!;
    expect(r).toBeDefined();
    updatePrices(state);
    expect(r.open).toBe(false);
    expect(r.closed).toBe("relations");
    const a = state.countyOwner[state.markets![r.a]!.centre]!, b = state.countyOwner[state.markets![r.b]!.centre]!;
    state.pacts.push({ a, b, kind: "trade", until: 1e9 });
    const roadsBefore = Object.keys(state.roads).length;
    for (let d = 0; d < 100; d++) step(state);
    expect(r.open).toBe(true);
    expect(Object.values(state.roads).filter((x) => x.auto).length).toBeGreaterThan(0);
    expect(Object.keys(state.roads).length).toBeGreaterThan(roadsBefore);
  });
});
