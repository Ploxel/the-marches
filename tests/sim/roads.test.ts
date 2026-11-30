// v0.2 roads: built by hand, four levels, bridges over great rivers.
import { describe, expect, test } from "vitest";
import { marchDays } from "../../src/sim/game/armies";
import { countyTax } from "../../src/sim/game/economy";
import { MAX_ROAD, ROAD_SPEED, roadBlocker, roadCost, roadLevel, roadTrade, roadUpkeep } from "../../src/sim/game/roads";
import { linkBetween } from "../../src/sim/game/routes";
import { step } from "../../src/sim/game/step";
import { setCountyOwner } from "../../src/sim/game/territory";
import { started } from "./helpers";

/** Give the player both ends of a land link matching `pick`. */
function ownLink(pick: (river: number) => boolean) {
  const s = started(8, true);
  const p = s.realms[s.playerId]!;
  let a = -1, b = -1;
  for (let c = 0; c < s.geo.count && a < 0; c++) {
    const l = s.links[c]!.find((x) => !x.sea && pick(x.river));
    if (l) {
      a = c;
      b = l.to;
    }
  }
  setCountyOwner(s, a, p.id);
  setCountyOwner(s, b, p.id);
  p.gold = 100000;
  return { s, p, a, b };
}

const finish = (s: ReturnType<typeof started>, a: number, b: number) => {
  for (let d = 0; d < 2000 && s.roads[`${Math.min(a, b)}-${Math.max(a, b)}`]?.building; d++) step(s);
};

describe("roads", () => {
  test("a road bridges a great river that armies could not cross", () => {
    const { s, a, b } = ownLink((r) => r === 3);
    expect(marchDays(s, a, b)).toBe(Infinity);
    s.commands.push({ kind: "buildRoad", a, b });
    step(s);
    expect(s.roads[`${Math.min(a, b)}-${Math.max(a, b)}`]?.building).toBeTruthy();
    finish(s, a, b);
    expect(roadLevel(s, a, b)).toBe(1);
    expect(Number.isFinite(marchDays(s, a, b))).toBe(true);
  });

  test("each level costs more, takes longer and marches faster", () => {
    const { s, p, a, b } = ownLink((r) => r === 0);
    const link = linkBetween(s.links, a, b)!;
    const dry = marchDays(s, a, b);
    let lastGold = 0;
    for (let level = 1; level <= MAX_ROAD; level++) {
      const cost = roadCost(s, link, a, level);
      expect(cost.gold).toBeGreaterThan(lastGold);
      lastGold = cost.gold;
      const gold = p.gold;
      s.commands.push({ kind: "buildRoad", a, b });
      step(s);
      expect(p.gold).toBeLessThan(gold);
      finish(s, a, b);
      expect(roadLevel(s, a, b)).toBe(level);
      expect(marchDays(s, a, b)).toBeCloseTo(dry / ROAD_SPEED[level]!, 6);
    }
    expect(roadBlocker(s, p, a, b)).toMatch(/royal road/);
    expect(roadUpkeep(s, p.id)).toBeGreaterThan(0);
    expect(roadTrade(s, a)).toBeGreaterThan(1);
  });

  test("roads bring trade to the counties they reach", () => {
    const { s, a, b } = ownLink((r) => r === 0);
    const before = countyTax(s, s.counties[a]!);
    s.commands.push({ kind: "buildRoad", a, b });
    step(s);
    finish(s, a, b);
    expect(countyTax(s, s.counties[a]!)).toBeGreaterThan(before);
  });

  test("only inside your own realm", () => {
    const s = started(8, true);
    const p = s.realms[s.playerId]!;
    const foreign = s.countyOwner.findIndex((o) => o && o !== p.id);
    const l = s.links[foreign]!.find((x) => !x.sea)!;
    expect(roadBlocker(s, p, foreign, l.to)).toMatch(/your realm/);
  });
});

describe("AI roads", () => {
  test("kingdoms build a few roads over the years, one project at a time", () => {
    const s = started(8);
    for (let d = 0; d < 365 * 6; d++) {
      step(s);
      for (const r of s.realms) if (r && r.alive && r.kind === "kingdom") {
        const busy = Object.values(s.roads).filter((x) => x.owner === r.id && x.building).length;
        expect(busy).toBeLessThanOrEqual(1);
      }
    }
    const ai = Object.values(s.roads).filter((r) => r.owner !== s.playerId && r.level > 0);
    expect(ai.length).toBeGreaterThan(5);
    expect(ai.every((r) => r.level <= 3)).toBe(true);
  });
});
