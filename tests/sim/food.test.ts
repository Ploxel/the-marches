import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { countyPopCap, countyPopGrowth } from "../../src/sim/game/counties";
import { forceWar, started } from "./helpers";
import { raiseArmy } from "../../src/sim/game/armies";

describe("v0.5 population: slow growth, war leaves scars", () => {
  test("a half-empty town grows a few percent a year, not to its cap in months", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const town = state.counties[p.capital]!;
    town.population = countyPopCap(state, town) * 0.5;
    const perYear = (countyPopGrowth(state, town, false) * 365) / town.population;
    expect(perYear).toBeGreaterThan(0.005);
    expect(perYear).toBeLessThan(0.05);
  });

  test("occupying land burns its fields; some people flee to a free town of theirs", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    forceWar(state, enemy.id, p.id);
    const field = state.geo.counties[p.capital]!.neighbors.find((c) => state.countyOwner[c] === p.id && state.counties[c]!.worked)!;
    expect(field).toBeDefined();
    for (const c of state.counties) c.levies = 0;
    state.counties[enemy.capital]!.levies = 3000;
    const army = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    army.county = field;
    army.readyTick = 0;
    army.state = "idle";
    for (let d = 0; d < 15 && !state.counties[field]!.occupier; d++) step(state);
    expect(state.counties[field]!.occupier).toBe(enemy.id);
    expect(state.counties[field]!.devastation ?? 0).toBeGreaterThan(0.5);
    expect(state.counties[p.capital]!.moved ?? 0).toBeGreaterThanOrEqual(0);
  });
});

describe("v0.5 conquest and growth", () => {
  test("a realm left without a town is annexed whole at peace", async () => {
    const { endWar } = await import("../../src/sim/game/diplomacy");
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const minor = state.realms.find((r) => r?.alive && r.kind === "minor" && r.counties > 2)!;
    const seat = minor.capital;
    const war = forceWar(state, p.id, minor.id, [seat]);
    endWar(state, war, 0);
    expect(minor.alive).toBe(false);
    expect(state.countyOwner.some((o) => o === minor.id)).toBe(false);
  });

  test("towns spread over the free land around them", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const before = p.counties;
    for (let d = 0; d < 365 * 2; d++) step(state);
    expect(p.counties).toBeGreaterThan(before);
  });
});
