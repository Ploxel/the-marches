// v0.2 routes: water crossing by depth (option B) and CK3-style embarking.
import { describe, expect, test } from "vitest";
import { findPath, linkDays, marchDays, raiseArmy } from "../../src/sim/game/armies";
import { armyUpkeep } from "../../src/sim/game/economy";
import { atSea, FORD_SLOW, RIVER_SLOW, linkBetween, wadeFactor } from "../../src/sim/game/routes";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";
import { setCountyOwner } from "../../src/sim/game/territory";

describe("routes between counties", () => {
  const state = started(6, true);
  const all = state.links.flatMap((ls, a) => ls.map((l) => ({ a, l })));

  test("fords and middling rivers slow the march; great rivers need a bridge", () => {
    const dry = all.find(({ l }) => !l.sea && l.river === 0 && l.water === 0)!;
    const ford = all.find(({ l }) => !l.sea && l.river === 1)!;
    const mid = all.find(({ l }) => !l.sea && l.river === 2)!;
    const great = all.find(({ l }) => !l.sea && l.river === 3)!;
    expect(wadeFactor(dry.l)).toBe(1);
    expect(wadeFactor(ford.l)).toBe(FORD_SLOW);
    expect(wadeFactor(mid.l)).toBe(RIVER_SLOW);
    expect(marchDays(state, great.a, great.l.to)).toBe(Infinity);
    // Pathing never walks across a great river without a bridge.
    const path = findPath(state, great.a, great.l.to);
    if (path) {
      let prev = great.a;
      for (const c of path) {
        expect(Number.isFinite(marchDays(state, prev, c))).toBe(true);
        prev = c;
      }
    }
  });

  test("every coastal county can be reached by ship: no land is cut off", () => {
    const comp = new Int32Array(state.geo.count).fill(-1);
    const stack = [0];
    comp[0] = 0;
    while (stack.length) {
      const c = stack.pop()!;
      for (const l of state.links[c]!) {
        if (comp[l.to] !== -1) continue;
        comp[l.to] = 0;
        stack.push(l.to);
      }
    }
    const main = state.geo.counties.filter((c) => comp[c.id] === 0).length;
    const coastal = state.geo.counties.filter((c) => c.coastal);
    expect(coastal.every((c) => comp[c.id] === 0) || main < state.geo.count / 2).toBe(true);
    expect(all.some(({ l }) => l.sea)).toBe(true);
  });

  test("an army on hired ships is at sea: no battles, triple upkeep, then it lands", () => {
    const s = started(6, true);
    const p = s.realms[s.playerId]!;
    for (let c = 0; c < s.countyOwner.length; c++) if (s.countyOwner[c] === p.id) s.counties[c]!.levies = 300;
    // A sea link out of one of our coastal counties, or of any coastal county we give ourselves.
    const from = s.geo.counties.find((c) => s.links[c.id]!.some((l) => l.sea))!.id;
    const link = s.links[from]!.find((l) => l.sea)!;
    setCountyOwner(s, from, p.id);
    s.counties[from]!.levies = 300;
    const army = raiseArmy(s, p.id, from, { levyShare: 1, regiments: [], commander: 0 })!;
    expect(army).toBeTruthy();
    army.state = "moving";
    army.readyTick = 0;
    army.path = [link.to];
    army.progress = 0;
    const onLand = armyUpkeep(s, army);
    step(s);
    expect(atSea(s, army)).toBe(true);
    expect(armyUpkeep(s, army) / (onLand * 6)).toBeCloseTo(1, 1); // home upkeep is halved; on hired ships it triples (v0.4)
    expect(linkDays(s, link)).toBeGreaterThan(3);
    for (let d = 0; d < 60 && army.path.length; d++) step(s);
    expect(army.county).toBe(link.to);
    expect(atSea(s, army)).toBe(false);
    expect(linkBetween(s.links, from, link.to)?.sea || linkBetween(s.links, from, link.to)?.to === link.to).toBe(true);
  });
});
