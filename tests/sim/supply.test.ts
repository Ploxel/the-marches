import { describe, expect, test } from "vitest";
import { raiseArmy } from "../../src/sim/game/armies";
import { supplyMax, supplyTick } from "../../src/sim/game/supply";
import { realmUpkeep, upkeepParts } from "../../src/sim/game/economy";
import { forceWar, nearestCountyOfKind, started } from "./helpers";

describe("army supply", () => {
  test("at home an army refills from the realm's stores", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    p.food = 100000;
    a.supplies = 0;
    supplyTick(s);
    expect(a.supplyState).toBe("home");
    expect(a.supplies!).toBeGreaterThan(0);
    expect(p.food).toBeLessThan(100000);
  });

  test("cut off far from home it lives off its wagons, then starves", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    // Far away, on someone else's land and not at war with them: no line, no forage.
    const far = nearestCountyOfKind(s, "kingdom");
    a.county = far;
    a.supplies = supplyMax(a);
    supplyTick(s);
    expect(a.supplyState).toBe("cut");
    expect(a.supplies!).toBeLessThan(supplyMax(a));
    a.supplies = 0;
    const men = a.size;
    supplyTick(s);
    expect(a.supplyState).toBe("starving");
    expect(a.size).toBeLessThan(men);
  });

  test("in enemy land it forages and burns the land", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    const far = nearestCountyOfKind(s, "kingdom");
    forceWar(s, p.id, s.countyOwner[far]!);
    a.county = far;
    a.supplies = 0;
    const before = s.counties[far]!.devastation ?? 0;
    supplyTick(s);
    expect(["forage", "line"]).toContain(a.supplyState);
    if (a.supplyState === "forage") expect(s.counties[far]!.devastation!).toBeGreaterThan(before);
  });

  test("courts, garrisons and buildings cost upkeep", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    const labels = upkeepParts(s, p).map((x) => x.label);
    expect(labels).toContain("Court");
    expect(realmUpkeep(s, p)).toBeGreaterThan(0);
  });
});
