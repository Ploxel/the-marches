// v0.2: population lives in each county and moves with the land.
import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { addCountyPop, countyPopCap, seedRealmPopulation } from "../../src/sim/game/counties";
import { grantCounty } from "../../src/sim/game/vassals";
import { setCountyOwner } from "../../src/sim/game/territory";
import { characterById } from "../../src/sim/game/characters";
import { applyLosses } from "../../src/sim/game/armyUnits";
import { disbandArmy, raiseArmy } from "../../src/sim/game/armies";
import type { GameState } from "../../src/sim/game/types";
import { nearestCountyOfKind, started } from "./helpers";

function sumOf(state: GameState, realm: number): number {
  let s = 0;
  for (let i = 0; i < state.countyOwner.length; i++) if (state.countyOwner[i] === realm) s += state.counties[i]!.population;
  return s;
}

function ownCounties(state: GameState, realm: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < state.countyOwner.length; i++) if (state.countyOwner[i] === realm) out.push(i);
  return out;
}

describe("population per county", () => {
  test("every realm starts with its people spread over its counties", () => {
    const state = started(3, true);
    for (const r of state.realms) {
      if (!r || !r.alive || !r.id) continue;
      expect(r.population).toBeGreaterThan(0);
      expect(Math.abs(sumOf(state, r.id) - r.population)).toBeLessThan(1e-6);
      for (const c of ownCounties(state, r.id)) expect(state.counties[c]!.population).toBeGreaterThan(0);
    }
  });

  test("a county grows toward its cap and declines above it", () => {
    const state = started(3, true);
    const p = state.realms[state.playerId]!;
    const c = state.counties[p.capital]!;
    const start = c.population;
    for (let d = 0; d < 365; d++) step(state);
    expect(c.population).toBeGreaterThan(start);
    expect(c.population).toBeLessThanOrEqual(countyPopCap(state, c) + 1);
    addCountyPop(state, c.id, countyPopCap(state, c) * 2);
    const over = c.population;
    for (let d = 0; d < 30; d++) step(state);
    expect(c.population).toBeLessThan(over);
  });

  test("conquest moves the people with the land", () => {
    const state = started(3, true);
    const p = state.realms[state.playerId]!;
    const target = nearestCountyOfKind(state, "kingdom");
    const loser = state.realms[state.countyOwner[target]!]!;
    const people = state.counties[target]!.population;
    const before = [p.population, loser.population];
    setCountyOwner(state, target, p.id);
    expect(state.counties[target]!.population).toBe(people);
    expect(p.population).toBeCloseTo(before[0]! + people, 6);
    expect(loser.population).toBeCloseTo(before[1]! - people, 6);
  });

  test("a granted county keeps its people and the vassal can grow them (v0.1 bug)", () => {
    const state = started(3, true);
    const p = state.realms[state.playerId]!;
    const c = ownCounties(state, p.id).find((x) => x !== p.capital && state.counties[x]!.worked)!;
    const knight = state.characters.find((k) => k.realm === p.id && k.role === "knight")!;
    const people = state.counties[c]!.population;
    expect(people).toBeGreaterThan(0);
    const lord = grantCounty(state, p, c, knight.id)!;
    expect(lord).not.toBeNull();
    expect(characterById(state, knight.id)!.realm).toBe(lord.id);
    expect(lord.population).toBeCloseTo(people, 6);
    expect(state.counties[c]!.population).toBe(people);
    // A vassal's land holds as many people as the liege's would.
    for (let d = 0; d < 365 * 2; d++) step(state);
    expect(state.counties[c]!.population).toBeGreaterThan(people * 0.9);
    expect(countyPopCap(state, state.counties[c]!)).toBeGreaterThan(people);
  });

  test("raised levies leave their fields; only survivors come home (v0.4)", () => {
    const state = started(3, true);
    const p = state.realms[state.playerId]!;
    seedRealmPopulation(state, p.id, 6000);
    for (const c of ownCounties(state, p.id)) state.counties[c]!.levies = Math.min(500, state.counties[c]!.population * 0.3);
    const total = p.population;
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    expect(army).toBeTruthy();
    const raised = army.levies;
    expect(p.population).toBeCloseTo(total - raised, 6);
    applyLosses(state, army, army.levies / 2);
    expect(p.population).toBeCloseTo(total - raised, 6); // the dead were already gone from home
    army.county = p.capital;
    army.state = "idle";
    expect(disbandArmy(state, army)).toBe(true);
    expect(p.population).toBeCloseTo(total - raised / 2, 0);
    expect(Math.abs(sumOf(state, p.id) - p.population)).toBeLessThan(1e-6);
  });

  test("settlers only move the border: the new casilla is empty until you build or work it (v0.5)", () => {
    const state = started(3, true);
    const p = state.realms[state.playerId]!;
    seedRealmPopulation(state, p.id, 4000);
    p.gold = 2000;
    const target = ownCounties(state, p.id)
      .flatMap((c) => state.geo.counties[c]!.neighbors)
      .find((c) => state.countyOwner[c] === 0)!;
    state.commands.push({ kind: "claim", county: target });
    const before = p.population;
    step(state);
    expect(p.population).toBeCloseTo(before, 0);
    for (let d = 0; d < 60; d++) step(state);
    expect(state.countyOwner[target]).toBe(p.id);
    expect(state.counties[target]!.population).toBe(0);
  });
});
