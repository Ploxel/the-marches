// v0.7 urban sprawl: a baked town over several cells (Rochmont, Vellmar's capital, in the 534 scenario).
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { countyPopCap, holdingStats, landUse, realmPopCap } from "../../src/sim/game/counties";
import { fieldBlocker, fieldsOf } from "../../src/sim/game/fields";
import { holdingBlocker, settlementNearby } from "../../src/sim/game/actions";
import { designIssues, townPeople, urbanCellsOf, urbanSeat } from "../../src/sim/game/sprawl";
import { setCountyOwner } from "../../src/sim/game/territory";
import { loadGame, saveGame } from "../../src/sim/game/save";
import { blankDesign, type TownDesign } from "../../src/sim/world/townDesign";
import { loadTestWorld } from "../worldFixture";
import type { GameState } from "../../src/sim/game/types";

const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;
const ROCHMONT = 18586; // world cell of Vellmar's capital

function rochmontDesign(): { towns: TownDesign[]; outer: number[] } {
  const { world, tiles } = loadTestWorld();
  const plain = createGame(world, { seed: 534, tiles, scenario: data });
  const seat = plain.geo.cellCounty[ROCHMONT]!;
  const outer = plain.geo.counties[seat]!.neighbors
    .filter((c) => plain.countyOwner[c] === plain.countyOwner[seat] && !plain.counties[c]!.holdings.length)
    .slice(0, 3);
  const d = blankDesign(ROCHMONT, world.cx[ROCHMONT]!, world.cy[ROCHMONT]!, 1);
  d.cells = [ROCHMONT, ...outer.map((c) => plain.geo.counties[c]!.seat)];
  d.name = "Rochmont-le-Grand";
  return { towns: [d], outer };
}

describe("urban sprawl", () => {
  const { world, tiles } = loadTestWorld();
  const { towns, outer } = rochmontDesign();
  const plain = createGame(world, { seed: 534, tiles, scenario: data });
  const s = createGame(world, { seed: 534, tiles, scenario: data, towns });
  const seat = s.geo.cellCounty[ROCHMONT]!;

  it("lays the design's outer cells onto the town, with its name", () => {
    expect(outer.length).toBe(3);
    expect(s.sprawl).toEqual([{ seat, cells: outer }]);
    for (const c of outer) {
      expect(urbanSeat(s, c)).toBe(seat);
      expect(landUse(s, s.counties[c]!)).toBe("urban");
      expect(s.counties[c]!.worked).toBe(false);
    }
    expect(urbanCellsOf(s, seat)).toEqual(outer);
    expect(s.counties[seat]!.holdings[0]!.name).toBe("Rochmont-le-Grand");
    expect(plain.sprawl).toBeUndefined();
  });

  it("caps and people come from all its cells; outer cells pay at the seat's rates", () => {
    const urbanCap = outer.reduce((a, c) => a + countyPopCap(s, s.counties[c]!), 0);
    for (const c of outer) {
      expect(countyPopCap(s, s.counties[c]!)).toBeGreaterThan(countyPopCap(plain, plain.counties[c]!));
      expect(holdingStats(s.counties[c]!, s)).toEqual(holdingStats(s.counties[seat]!));
    }
    expect(urbanCap).toBeGreaterThan(1500);
    const people = townPeople(s, seat);
    expect(people.population).toBeCloseTo(s.counties[seat]!.population + outer.reduce((a, c) => a + s.counties[c]!.population, 0), 6);
    expect(people.population).toBeGreaterThan(plain.counties[seat]!.population * 1.2);
    // The town holds more than the seat and its old fields did (the outer cells were its fields).
    const before = [seat, ...outer].reduce((a, c) => a + countyPopCap(plain, plain.counties[c]!), 0);
    const after = [seat, ...outer].reduce((a, c) => a + countyPopCap(s, s.counties[c]!), 0);
    expect(after).toBeGreaterThan(before * 1.25);
    expect(realmPopCap(s, s.countyOwner[seat]!)).toBeGreaterThan(realmPopCap(plain, plain.countyOwner[seat]!));
  });

  it("outer cells are nobody's fields and count as town for spacing", () => {
    for (const c of outer) {
      expect(fieldBlocker(s, s.realms[s.countyOwner[c]!]!, c)).toMatch(/Part of a town/);
      expect(settlementNearby(s, c)).toBe(true);
      expect(holdingBlocker(s, s.realms[s.countyOwner[c]!]!, c, s.geo.counties[c]!.seat)).toMatch(/part of a town/);
    }
    expect(fieldsOf(s, seat).some((f) => outer.includes(f))).toBe(false);
    // A free cell two steps from the seat but next to an outer cell is too close for a new town.
    const near = s.geo.counties[outer[0]!]!.neighbors.find((c) => c !== seat && !outer.includes(c) && !s.geo.counties[seat]!.neighbors.includes(c) && !s.counties[c]!.holdings.length);
    if (near !== undefined) {
      const r = s.realms[s.countyOwner[near]!]!;
      r.gold = 1e6;
      expect(holdingBlocker(s, r, near, s.geo.counties[near]!.seat)).toMatch(/Too close/);
    }
  });

  it("the seat decides: a cell taken by another realm drops out until reunited", () => {
    const g = createGame(world, { seed: 534, tiles, scenario: data, towns });
    const c = outer[0]!;
    const owner = g.countyOwner[seat]!;
    const other = g.realms.find((r) => r && r.alive && r.id !== owner && r.id > 1)!;
    setCountyOwner(g, c, other.id);
    expect(urbanSeat(g, c)).toBe(-1);
    expect(landUse(g, g.counties[c]!)).not.toBe("urban");
    expect(urbanCellsOf(g, seat)).not.toContain(c);
    setCountyOwner(g, c, owner);
    expect(urbanSeat(g, c)).toBe(seat);
  });

  it("checks designs against the game", () => {
    const bad = blankDesign(ROCHMONT, 0, 0, 1);
    const far = s.counties.findIndex((k, i) => i !== seat && !k.holdings.length && s.countyOwner[i] !== s.countyOwner[seat]);
    bad.cells = [ROCHMONT, s.geo.counties[far]!.seat];
    const msgs = designIssues(s, bad).filter((i) => i.level === "error").map((i) => i.msg).join(" | ");
    expect(msgs).toMatch(/not joined/);
    expect(msgs).toMatch(/not held by the seat's lord/);
    expect(designIssues(s, towns[0]!, [{ ...towns[0]!, id: "cell:other" }]).some((i) => /Overlaps/.test(i.msg))).toBe(true);
    expect(designIssues(s, towns[0]!).filter((i) => i.level === "error")).toEqual([]);
  });

  it("saves and loads the sprawl; old saves (without it) load as single-cell towns", () => {
    const back = loadGame(JSON.parse(JSON.stringify(saveGame(s, "test"))), world, tiles);
    expect(back.sprawl).toEqual(s.sprawl);
    expect(urbanSeat(back, outer[0]!)).toBe(seat);
    const file = JSON.parse(JSON.stringify(saveGame(s, "test")));
    delete file.state.sprawl;
    const old: GameState = loadGame(file, world, tiles);
    expect(old.sprawl).toBeUndefined();
    expect(urbanSeat(old, outer[0]!)).toBe(-1);
    expect(landUse(old, old.counties[outer[0]!]!)).not.toBe("urban");
  });
});
