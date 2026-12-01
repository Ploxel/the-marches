import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { disbandArmy, findPath, orderMove, raiseArmy } from "../../src/sim/game/armies";
import { endWar } from "../../src/sim/game/diplomacy";
import { forceWar, started, nearestCountyOfKind } from "./helpers";

describe("armies on the county graph", () => {
  test("raising draws levies from counties and regiments from home", () => {
    const state = started(21);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    county.levies = 600;
    const regs = state.regiments.filter((r) => r.owner === p.id).map((r) => r.id);
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 0.5, regiments: regs, commander: 0 })!;
    expect(army.levies).toBeGreaterThanOrEqual(300);
    expect(army.state).toBe("gathering");
    expect(army.size).toBe(army.levies + 100 * regs.length);
  });

  test("disbanding sends surviving levies home and frees the commander", () => {
    const state = started(21);
    const p = state.realms[state.playerId]!;
    for (const c of state.counties) c.levies = 0;
    state.counties[p.capital]!.levies = 400;
    const knight = state.characters.find((c) => c.realm === p.id)!;
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: knight.id })!;
    expect(knight.army).toBe(army.id);
    expect(disbandArmy(state, army)).toBe(true);
    expect(state.counties[p.capital]!.levies).toBeCloseTo(400);
    expect(knight.army).toBe(0);
  });

  test("an army marches across counties, occupies a minor county by siege, and peace hands it over", () => {
    const state = started(21, true);
    const p = state.realms[state.playerId]!;
    const goal = nearestCountyOfKind(state, "minor");
    expect(goal).toBeGreaterThanOrEqual(0);
    const war = forceWar(state, p.id, state.countyOwner[goal]!, [goal]);
    expect(findPath(state, p.capital, goal, p.id)).not.toBeNull();
    state.counties[p.capital]!.levies = 3000;
    const army = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    expect(orderMove(state, army, goal)).toBe(true);
    const before = p.counties;
    for (let t = 0; t < 1500 && state.counties[goal]!.occupier !== p.id; t++) step(state);
    expect(state.counties[goal]!.occupier).toBe(p.id);
    expect(state.countyOwner[goal]).not.toBe(p.id); // occupied, not yet ours
    endWar(state, war, 0);
    expect(state.countyOwner[goal]).toBe(p.id);
    expect(state.counties[goal]!.occupier).toBe(0);
    expect(p.counties).toBeGreaterThan(before);
  });

  test("two hostile armies in one county fight until one breaks", () => {
    const state = started(21, true);
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    state.counties[p.capital]!.levies = 3000;
    state.counties[enemy.capital]!.levies = 1000;
    forceWar(state, p.id, enemy.id);
    const a = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    const b = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    b.county = a.county;
    for (let t = 0; t < 300 && state.armies.includes(b) && b.state !== "routed"; t++) step(state);
    expect(b.state === "routed" || !state.armies.includes(b)).toBe(true);
    expect(a.size).toBeGreaterThan(1000);
  });

  test("spearmen take far fewer losses against heavy cavalry than levies do", () => {
    function duel(spears: boolean): number {
      const state = started(21, true);
      const p = state.realms[state.playerId]!;
      const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
      forceWar(state, p.id, enemy.id);
      state.regiments = [{ id: 900, owner: enemy.id, type: "heavyCavalry", size: 100, army: 0 }];
      for (const c of state.counties) c.levies = 0;
      if (spears) {
        state.regiments.push({ id: 901, owner: p.id, type: "spearmen", size: 100, army: 0 }, { id: 902, owner: p.id, type: "spearmen", size: 100, army: 0 });
      } else state.counties[p.capital]!.levies = 400;
      const a = raiseArmy(state, p.id, p.capital, { levyShare: 1, regiments: spears ? [901, 902] : [], commander: 0 })!;
      const b = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [900], commander: 0 })!;
      b.county = a.county;
      const start = a.size;
      for (let t = 0; t < 20 && (state.armies.includes(a) && a.state === "battle" || t < 2); t++) step(state);
      return (start - a.size) / start;
    }
    // v0.4 tuning: spears lose about a third fewer men than peasants against armoured horse.
    expect(duel(true)).toBeLessThan(duel(false) * 0.75);
  });

  test("a long AI match keeps ownership bookkeeping exact and AI wages war", () => {
    const state = started(13);
    let armies = 0;
    let samples = 0;
    for (let t = 0; t < 3650 && state.phase === "play"; t++) {
      step(state);
      if (t > 365 && t % 100 === 0) {
        samples++;
        armies += state.armies.filter((a) => state.realms[a.owner]!.kind === "kingdom").length;
      }
    }
    const counts = new Map<number, number>();
    for (const o of state.countyOwner) if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
    for (const r of state.realms) if (r && r.id) expect(r.counties).toBe(counts.get(r.id) ?? 0);
    expect(armies / samples).toBeGreaterThan(3);
    const claimed = [...state.countyOwner].filter((o) => o).length;
    console.log(`after 10y: claimed ${claimed}/${state.geo.count}, kingdom armies avg ${(armies / samples).toFixed(1)}, kingdoms ${state.realms.filter((r) => r?.alive && r.kind === "kingdom").length}, minors ${state.realms.filter((r) => r?.alive && r.kind === "minor").length}`);
  }, 120_000);
});
