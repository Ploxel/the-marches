// v0.2: houses cap a county's population; the player lays them out, the steward builds for the AI.
import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { countyLandCap, countyPopCap, seedRealmPopulation } from "../../src/sim/game/counties";
import {
  HOUSE_COST, HOUSE_DAYS, HOUSE_POP, HOUSE_RADIUS, HOUSE_SPACING, RURAL_HOUSING,
  cellAtPoint, houseAnchors, houseSpotBlocker, housingCap, standingHouses,
} from "../../src/sim/game/houses";
import { loadTestWorld } from "../worldFixture";
import { started } from "./helpers";

/** A free spot `d` tiles from the capital's centre, scanning around it. */
function freeSpot(state: ReturnType<typeof started>, county: number, d: number): { x: number; y: number } {
  const p = state.realms[state.playerId]!;
  const a = houseAnchors(state, state.counties[county]!)[0]!;
  for (let k = 0; k < 64; k++) {
    const ang = (k / 64) * Math.PI * 2;
    const x = a.x + Math.cos(ang) * d;
    const y = a.y + Math.sin(ang) * d;
    if (!houseSpotBlocker(state, p, county, x, y)) return { x, y };
  }
  throw new Error("no free spot");
}

describe("houses", () => {
  test("point → cell matches the nearest cell centre", () => {
    const { world } = loadTestWorld();
    for (const i of [0, 100, 5000, 20000, 40000]) {
      expect(cellAtPoint(world, world.cx[i]! + 0.01, world.cy[i]! - 0.01)).toBe(i);
    }
    expect(cellAtPoint(world, -1, 5)).toBe(-1);
  });

  test("every realm starts with homes for its people", () => {
    const state = started(4, true);
    for (let c = 0; c < state.countyOwner.length; c++) {
      if (!state.countyOwner[c]) continue;
      const county = state.counties[c]!;
      expect(housingCap(county)).toBeGreaterThanOrEqual(county.population);
    }
  });

  test("population stops growing when the homes are full, and grows again with new houses", () => {
    const state = started(4, true);
    const p = state.realms[state.playerId]!;
    const cap = state.counties[p.capital]!;
    expect(countyLandCap(state, cap)).toBeGreaterThan(housingCap(cap) + HOUSE_POP * 4);
    for (let d = 0; d < 365 * 2; d++) step(state);
    expect(cap.population).toBeLessThanOrEqual(housingCap(cap) + 1e-6);
    expect(cap.population).toBeGreaterThan(housingCap(cap) - 1);
    const full = cap.population;
    p.gold = 1000;
    const spots = [0.6, 0.9, 1.2, 1.5].map((d) => ({ ...freeSpot(state, p.capital, d), rot: 0 }));
    state.commands.push({ kind: "buildHouses", county: p.capital, spots });
    step(state);
    expect(cap.houses.length - standingHouses(cap)).toBe(4);
    expect(p.gold).toBeLessThanOrEqual(1000 - 4 * HOUSE_COST + 50); // + a day of income
    for (let d = 0; d < HOUSE_DAYS + 120; d++) step(state);
    expect(cap.population).toBeGreaterThan(full + HOUSE_POP * 2);
    expect(countyPopCap(state, cap)).toBe(Math.min(countyLandCap(state, cap), RURAL_HOUSING + standingHouses(cap) * HOUSE_POP));
  });

  test("placement rules: own land, near a settlement, spaced, not on the market square", () => {
    const state = started(4, true);
    const p = state.realms[state.playerId]!;
    const a = houseAnchors(state, state.counties[p.capital]!)[0]!;
    expect(houseSpotBlocker(state, p, p.capital, a.x, a.y)).toMatch(/market square/);
    expect(houseSpotBlocker(state, p, p.capital, a.x + HOUSE_RADIUS + 3, a.y)).not.toBeNull();
    const s = freeSpot(state, p.capital, 1);
    expect(houseSpotBlocker(state, p, p.capital, s.x, s.y)).toBeNull();
    const placed = [{ x: s.x, y: s.y, rot: 0, daysLeft: 1 }];
    expect(houseSpotBlocker(state, p, p.capital, s.x + HOUSE_SPACING / 2, s.y, placed)).toMatch(/Too close/);
    const foreign = state.countyOwner.findIndex((o) => o && o !== p.id);
    expect(houseSpotBlocker(state, p, foreign, s.x, s.y)).toMatch(/own counties/);
  });

  test("a dragged row stops when the gold runs out", () => {
    const state = started(4, true);
    const p = state.realms[state.playerId]!;
    p.gold = HOUSE_COST * 3;
    const s = freeSpot(state, p.capital, 1.5);
    const row = Array.from({ length: 10 }, (_, k) => ({ x: s.x + Math.cos(0.3) * HOUSE_SPACING * 1.2 * k, y: s.y + Math.sin(0.3) * HOUSE_SPACING * 1.2 * k, rot: 0.3 }));
    const before = state.counties[p.capital]!.houses.length;
    state.commands.push({ kind: "buildHouses", county: p.capital, spots: row });
    step(state);
    expect(state.counties[p.capital]!.houses.length - before).toBeLessThanOrEqual(3);
    expect(p.gold).toBeLessThan(HOUSE_COST + 1);
  });

  test("the steward builds for AI realms (and for the player only when asked)", () => {
    const state = started(4);
    const p = state.realms[state.playerId]!;
    seedRealmPopulation(state, p.id, p.population); // keep
    const aiHouses = () => state.counties.reduce((s, c, i) => s + (state.countyOwner[i] && state.countyOwner[i] !== p.id ? c.houses.length : 0), 0);
    const mine = () => state.counties.reduce((s, c, i) => s + (state.countyOwner[i] === p.id ? c.houses.length : 0), 0);
    const ai0 = aiHouses();
    const me0 = mine();
    p.gold = 5000;
    for (let d = 0; d < 365 * 2; d++) step(state);
    expect(aiHouses()).toBeGreaterThan(ai0);
    expect(mine()).toBe(me0);
    state.commands.push({ kind: "setAutoHouses", county: p.capital, on: true });
    for (let d = 0; d < 120; d++) step(state);
    expect(mine()).toBeGreaterThan(me0);
  });
});
