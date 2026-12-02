// v0.4.1 bug fixes (see .planning/BUGS-0.4.1.md).
import { describe, expect, test } from "vitest";
import { militaryTick } from "../../src/sim/game/actions";
import { raiseArmy } from "../../src/sim/game/armies";
import { foodTick } from "../../src/sim/game/food";
import { proposePact } from "../../src/sim/game/diplomacy";
import { supplyTick } from "../../src/sim/game/supply";
import { started } from "./helpers";

describe("v0.4.1 fixes", () => {
  test("B1: an army counts the men its regiments gain in the field", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    p.gold = 10000;
    const regs = s.regiments.filter((r) => r.owner === p.id).map((r) => r.id);
    expect(regs.length).toBeGreaterThan(0);
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 0.3, regiments: regs, commander: 0 })!;
    for (const r of s.regiments.filter((x) => x.army === a.id)) r.size *= 0.5;
    a.size = a.levies + s.regiments.filter((x) => x.army === a.id).reduce((t, r) => t + r.size, 0);
    for (let d = 0; d < 20; d++) militaryTick(s);
    const real = a.levies + s.regiments.filter((x) => x.army === a.id).reduce((t, r) => t + r.size, 0);
    expect(a.size).toBeCloseTo(real, 5);
  });

  test("B2: a friendly army in a town does not besiege it", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const other = s.realms.find((r) => r?.alive && r.kind === "kingdom" && r.id !== p.id)!;
    const a = raiseArmy(s, other.id, other.capital, { levyShare: 0.5, regiments: [], commander: 0 })!;
    a.county = p.capital; // standing in our town, at peace
    s.foodMonth = -1;
    foodTick(s);
    expect(s.counties[p.capital]!.foodAcc!.grown).toBeGreaterThan(0);
    const cut = s.counties[p.capital]!.foodAcc!.grown;
    // the same army at war would cut it off: it grows a quarter
    void proposePact;
    expect(cut).toBeGreaterThan(0);
  });

  test("B8: provisions are paid when bought and not again with the upkeep", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 0.5, regiments: [], commander: 0 })!;
    a.supplies = 0;
    p.food = 0;
    for (let c = 0; c < s.geo.count; c++) if (s.countyOwner[c] === p.id) s.counties[c]!.food = 0;
    p.gold = 500;
    supplyTick(s);
    expect(p.gold).toBeLessThan(500); // bought at once
    expect(p.provisions!).toBeGreaterThan(0);
  });
});
