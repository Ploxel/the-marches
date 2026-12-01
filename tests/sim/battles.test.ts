import { addDistrict } from "../../src/sim/game/districts";
import { describe, expect, test } from "vitest";
import { step, stepHour } from "../../src/sim/game/step";
import { assault, assaultBlocker, garrison, mergeArmies, raiseArmy, splitArmy, supplyLimit } from "../../src/sim/game/armies";
import { advantageTotal } from "../../src/sim/game/battles";
import { forceWar, started, nearestCountyOfKind } from "./helpers";
import type { GameState } from "../../src/sim/game/types";

function twoArmies(state: GameState, mine: number, theirs: number) {
  const p = state.realms[state.playerId]!;
  const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
  forceWar(state, enemy.id, p.id);
  for (const c of state.counties) c.levies = 0;
  state.counties[p.capital]!.levies = mine;
  state.counties[enemy.capital]!.levies = theirs;
  const a = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
  const b = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
  b.county = a.county;
  b.path = [a.county]; // b is the one arriving: it attacks
  b.state = "moving";
  return { p, enemy, a, b };
}

describe("phased battles", () => {
  test("manoeuvre → main → pursuit, then the loser routs", () => {
    const state = started(31, true);
    const { a, b } = twoArmies(state, 3000, 1200);
    const phases = new Set<string>();
    // v0.4: battles run hour by hour; watch them hour by hour.
    for (let t = 0; t < 120 * 24; t++) {
      stepHour(state);
      for (const bt of state.battles) phases.add(bt.phase);
      if (!state.battles.length && t > 3 * 24) break;
    }
    expect([...phases]).toEqual(expect.arrayContaining(["maneuver", "main", "pursuit"]));
    expect(state.battles.length).toBe(0);
    expect(b.state === "routed" || !state.armies.includes(b)).toBe(true);
    expect(a.battle).toBe(0);
  });

  test("advantage is broken down into named factors including the dice", () => {
    const state = started(31, true);
    const { p } = twoArmies(state, 2000, 2000);
    const knight = state.characters.find((c) => c.realm === p.id)!;
    state.armies.find((x) => x.owner === p.id)!.commander = knight.id;
    for (let h = 0; h < 6; h++) stepHour(state); // a few hours in: the battle is on
    const bt = state.battles[0]!;
    const defending = bt.advantage[1];
    expect(defending.some((f) => f.label.startsWith("Commander"))).toBe(true);
    expect(defending.some((f) => f.label.startsWith("Fortune"))).toBe(true);
    expect(advantageTotal(defending)).toBeGreaterThanOrEqual(knight.martial);
  });
});

describe("retreat", () => {
  test("an army beaten in its own county falls back and regroups instead of staying routed", () => {
    const state = started(31, true);
    // Player defends at home and loses badly.
    const { a, b } = twoArmies(state, 400, 3000);
    for (let t = 0; t < 150; t++) step(state);
    expect(state.armies.includes(a) ? a.state !== "routed" : true).toBe(true);
    expect(b.battle).toBe(0);
    expect(state.reports.some((r) => r.owners.includes(state.playerId))).toBe(true);
  });
});

describe("supply and sieges", () => {
  test("armies above the supply limit suffer attrition, below it they don't", () => {
    const state = started(31, true);
    const p = state.realms[state.playerId]!;
    for (const c of state.counties) c.levies = 0;
    const limit = supplyLimit(state, p.capital, p.id);
    state.counties[p.capital]!.levies = limit * 3;
    const big = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    big.readyTick = 0;
    const before = big.size;
    for (let t = 0; t < 30; t++) step(state);
    expect(big.size).toBeLessThan(before * 0.95);
    // A small army at home loses nothing to attrition.
    const state2 = started(31, true);
    const p2 = state2.realms[state2.playerId]!;
    for (const c of state2.counties) c.levies = 0;
    state2.counties[p2.capital]!.levies = 300;
    const small = raiseArmy(state2, p2.id, p2.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    const s0 = small.size;
    for (let t = 0; t < 30; t++) step(state2);
    expect(small.size).toBeCloseTo(s0, 0);
  });

  test("assault needs a breach, then occupies the county at a price", () => {
    const state = started(31, true);
    const p = state.realms[state.playerId]!;
    const goal = nearestCountyOfKind(state, "minor");
    forceWar(state, p.id, state.countyOwner[goal]!, [goal]);
    for (const c of state.counties) c.levies = 0;
    state.counties[p.capital]!.levies = 6000;
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    army.county = goal;
    army.readyTick = 0;
    army.state = "idle";
    // Keep the minor from fielding a defence for this test.
    state.realms[state.countyOwner[goal]!]!.nextThinkTick = Infinity;
    addDistrict(state.counties[goal]!, "walls"); // v0.4: walled → fort level ≥ 2, needs a breach
    step(state);
    expect(army.state).toBe("siege");
    expect(assaultBlocker(state, army)).toMatch(/walls hold/);
    army.siegeWalls = 1; // engines breached them
    army.siege = 0.5;
    const before = army.size;
    const gar = garrison(state, goal);
    expect(assault(state, army)).toBe(true);
    expect(state.counties[goal]!.occupier).toBe(p.id);
    expect(before - army.size).toBeGreaterThan(gar);
  });

  test("merge and split conserve men, levies and regiments", () => {
    const state = started(31, true);
    const p = state.realms[state.playerId]!;
    for (const c of state.counties) c.levies = 0;
    state.counties[p.capital]!.levies = 2000;
    const regs = state.regiments.filter((r) => r.owner === p.id).map((r) => r.id);
    const a = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: regs, commander: 0 })!;
    const total = a.size;
    const half = splitArmy(state, a)!;
    expect(half).not.toBeNull();
    expect(a.size + half.size).toBeCloseTo(total, 5);
    expect(mergeArmies(state, half, a)).toBe(true);
    expect(a.size).toBeCloseTo(total, 5);
    expect(state.armies.includes(half)).toBe(false);
    expect(a.regiments.length).toBe(regs.length);
  });
});
