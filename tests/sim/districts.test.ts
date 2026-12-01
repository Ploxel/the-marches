import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { buildBlocker, startBuilding, upgradeBlocker, upgradeHolding } from "../../src/sim/game/actions";
import { districtLevel, districtSlots, levelOf, migrateCounty } from "../../src/sim/game/districts";
import { fortLevel } from "../../src/sim/game/armies";
import { started } from "./helpers";

describe("settlements after CK3: holding levels and districts", () => {
  test("a district cannot rise above its holding's level; raising the holding opens it", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    p.gold = 10_000;
    expect(startBuilding(state, p, p.capital, "market", seat.id)).toBe(true);
    expect(buildBlocker(state, p, p.capital, "farms", seat.id)).toMatch(/Already building/);
    for (let t = 0; t < 200; t++) step(state);
    expect(districtLevel(county, "market")).toBe(1);
    expect(buildBlocker(state, p, p.capital, "market", seat.id)).toMatch(/Raise .* to level 2/);
    county.population = 50_000; // a big town
    expect(upgradeBlocker(state, p, p.capital, seat.id)).toBeNull();
    expect(upgradeHolding(state, p, p.capital, seat.id)).toBe(true);
    for (let t = 0; t < 400; t++) step(state);
    expect(levelOf(seat)).toBe(2);
    expect(buildBlocker(state, p, p.capital, "market", seat.id)).toBeNull();
  });

  test("slots grow with the settlement and the capital has one more", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    county.population = 100;
    const small = districtSlots(state, county, seat);
    county.population = 50_000;
    const big = districtSlots(state, county, seat);
    expect(small).toBe(2); // 1 + capital
    expect(big).toBe(7); // 6 + capital
  });

  test("castle level and walls raise the fort", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    const seat = county.holdings.find((h) => h.daysLeft <= 0)!;
    county.kind = seat.kind = "castle";
    seat.districts = []; // v0.5 seats start with walls
    const base = fortLevel(state, p.capital);
    seat.level = 3;
    expect(fortLevel(state, p.capital)).toBe(base + 2);
    seat.districts = [{ id: "walls", level: 2 }];
    expect(fortLevel(state, p.capital)).toBe(base + 2 + 3);
  });

  test("old saves move county buildings onto the principal settlement", () => {
    const state = started(5);
    const p = state.realms[state.playerId]!;
    const county = state.counties[p.capital]!;
    Object.assign(county, { buildings: ["market", "walls"], construction: { id: "farms", daysLeft: 30 } });
    migrateCounty(county);
    expect(districtLevel(county, "market")).toBe(1);
    expect(districtLevel(county, "walls")).toBe(1);
    expect(county.holdings[0]!.works?.what).toBe("farms");
    expect("buildings" in county).toBe(false);
  });
});

describe("v0.5 settlement sites and where people live", () => {
  test("only a few casillas are sites, never side by side, and towns hold most of the people", async () => {
    const { SITE } = await import("../../src/sim/game/sites");
    const { landUse } = await import("../../src/sim/game/counties");
    const state = started(5);
    const sites = state.counties.filter((c) => state.sites[c.id]! & SITE).map((c) => c.id);
    expect(sites.length).toBeGreaterThan(state.geo.count * 0.05);
    expect(sites.length).toBeLessThan(state.geo.count * 0.2);
    const set = new Set(sites);
    for (const c of sites) for (const nb of state.geo.counties[c]!.neighbors) if (set.has(nb)) expect(state.counties[c]!.holdings.length + state.counties[nb]!.holdings.length).toBeGreaterThan(0); // only forced seats may touch
    for (let d = 0; d < 360 * 2; d++) step(state);
    let town = 0, rest = 0;
    for (const c of state.counties) if (state.countyOwner[c.id]) (landUse(state, c) === "town" ? (town += c.population) : (rest += c.population));
    expect(town).toBeGreaterThan(rest * 3);
  });

  test("people move to a new town along the land from a fuller connected one", async () => {
    const { migrationTick } = await import("../../src/sim/game/migration");
    const { setCountyOwner } = await import("../../src/sim/game/territory");
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    // A new town two casillas from the capital.
    const ring = new Set(state.geo.counties[p.capital]!.neighbors);
    const b = [...ring].flatMap((c) => state.geo.counties[c]!.neighbors).find((c) => c !== p.capital && !ring.has(c) && state.links[c]!.some((l) => !l.sea && ring.has(l.to)))!;
    setCountyOwner(state, b, p.id);
    state.counties[b]!.holdings.push({ id: state.nextHoldingId++, cell: state.geo.counties[b]!.seat, kind: "city", name: "New Town", daysLeft: 0 });
    state.counties[b]!.population = 0;
    state.counties[p.capital]!.population = 5000;
    while (state.tick % 7 !== 0) state.tick++;
    const before = state.counties[p.capital]!.population;
    migrationTick(state);
    expect(state.counties[b]!.population).toBeGreaterThan(10);
    expect(state.counties[p.capital]!.population).toBeLessThan(before);
  });
});
