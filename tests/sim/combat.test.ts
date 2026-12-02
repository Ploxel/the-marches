// v0.4 army rework: quality over numbers, within reason. A knight is worth about five or six levies;
// professionals pay for themselves but levies are still an army; spears hold horse.
import { addDistrict } from "../../src/sim/game/districts";
import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { raiseArmy } from "../../src/sim/game/armies";
import { forceWar, started } from "./helpers";
import type { GameState, RegimentType } from "../../src/sim/game/types";
import { UNITS } from "../../src/sim/game/units";

function side(state: GameState, realm: number, county: number, levies: number, regs: [RegimentType, number][]) {
  for (const c of state.counties) if (state.countyOwner[c.id] === realm) c.levies = 0;
  state.counties[county]!.levies = levies;
  const ids: number[] = [];
  for (const [t, men] of regs) for (let k = 0; k < Math.round(men / UNITS[t].size); k++) {
    const id = state.nextRegimentId++;
    state.regiments.push({ id, owner: realm, type: t, size: UNITS[t].size, army: 0, experience: 0 });
    ids.push(id);
  }
  return raiseArmy(state, realm, county, { levyShare: 1, regiments: ids, commander: 0 })!;
}

function fight(a: [number, [RegimentType, number][]], b: [number, [RegimentType, number][]], seed = 31) {
  const state = started(seed, true);
  const p = state.realms[state.playerId]!;
  const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
  forceWar(state, enemy.id, p.id);
  for (const r of state.regiments) r.army = -1; // keep the starting regiments out
  const A = side(state, p.id, p.capital, ...a);
  const B = side(state, enemy.id, enemy.capital, ...b);
  A.readyTick = 0;
  B.readyTick = 0;
  B.county = A.county; // B arrives and attacks; A defends
  B.path = [A.county];
  B.state = "moving";
  const men = [A.size, B.size];
  for (let t = 0; t < 200 && !state.reports.length; t++) step(state);
  const r = state.reports[0]!;
  return { aWins: r.winner === p.id, aLost: r.losses[1] / men[0]!, bLost: r.losses[0] / men[1]! };
}

describe("quality over numbers", () => {
  test("3,000 knights beat 10,000 levies, but it costs them", () => {
    const r = fight([0, [["knights", 3000]]], [10000, []]);
    expect(r.aWins).toBe(true);
    expect(r.aLost).toBeGreaterThan(0.04);
    expect(r.aLost).toBeLessThan(0.25);
    expect(r.bLost).toBeGreaterThan(r.aLost);
  });
  test("1,000 knights are swallowed by 5,000 levies", () => {
    expect(fight([0, [["knights", 1000]]], [5000, []]).aWins).toBe(false);
  });
  test("spearmen bleed as many knights white, though on open ground the charge may still break them", () => {
    // v0.5: one terrain per casilla — on open grassland the shock can rout the spears, but the knights pay double.
    const rs = [31, 32, 33].map((seed) => fight([0, [["spearmen", 1000]]], [0, [["knights", 1000]]], seed));
    for (const r of rs) expect(r.bLost).toBeGreaterThan(0.2); // a quarter of the knights or more fall
    for (const r of rs) expect(r.aLost).toBeLessThan(0.7); // the spears are beaten, not wiped out
  });
  test("between levies, numbers still win", () => {
    expect(fight([10000, []], [4000, []]).aWins).toBe(true);
  });
  test("a narrow field (mountains) lets fewer men fight", async () => {
    const { combatWidth, BASE_WIDTH } = await import("../../src/sim/game/battles");
    const s = started(31, true);
    const widths = s.geo.counties.map((c) => combatWidth(s, c.id));
    expect(Math.min(...widths)).toBeLessThan(BASE_WIDTH * 0.6);
    expect(Math.max(...widths)).toBe(BASE_WIDTH);
  });
});

describe("CK3-style sieges", () => {
  test("siege engines breach walls; without them a fort only falls to time or hunger", async () => {
    const { fortLevel, dailySiege } = await import("../../src/sim/game/armies");
    const state = started(31, true);
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    forceWar(state, p.id, enemy.id);
    const goal = enemy.capital;
    addDistrict(state.counties[goal]!, "walls");
    expect(fortLevel(state, goal)).toBeGreaterThanOrEqual(3);
    const army = side(state, p.id, p.capital, 3000, [["spearmen", 1000], ["siegeEngines", 100]]);
    army.county = goal;
    army.readyTick = 0;
    army.state = "idle";
    for (const r of state.realms) if (r && r.id !== p.id) r.nextThinkTick = Infinity;
    state.armies = state.armies.filter((a) => a.owner !== enemy.id);
    step(state);
    expect(army.state).toBe("siege");
    const withEngines = dailySiege(state, army).rate;
    // Without the engines the same host besieges more slowly…
    const engineIds = army.regiments.filter((id) => state.regiments.find((r) => r.id === id)!.type === "siegeEngines");
    army.regiments = army.regiments.filter((id) => !engineIds.includes(id));
    expect(dailySiege(state, army).rate).toBeLessThan(withEngines);
    // …and cannot storm unbreached walls.
    const { assaultBlocker } = await import("../../src/sim/game/armies");
    expect(assaultBlocker(state, army)).toMatch(/walls hold/);
  });
});

describe("v0.5 fixes: no armies vanishing", () => {
  test("a bigger army of levies and knights beats a smaller one, and the loser retreats instead of vanishing", () => {
    for (const seed of [31, 32, 33, 34]) {
      const r = fight([1100, [["knights", 200]]], [700, []], seed);
      expect(r.aWins).toBe(true);
      expect(r.bLost).toBeLessThan(0.8); // the beaten 700 lose many, but they run — not wiped out
    }
  });
  test("losing 1,300 against 2,000 is a defeat, not annihilation", () => {
    const r = fight([1300, []], [2000, []]);
    expect(r.aWins).toBe(false);
    expect(r.aLost).toBeLessThan(0.8);
  });
});
