// v0.4 navy: shipyards, fleets on sea routes, carrying armies, naval battles, blockades.
import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { raiseArmy } from "../../src/sim/game/armies";
import { blockadeFactor, boardBlocker, carried, fleetCapacity, findSeaPath, isPort, newFleet, shipCount } from "../../src/sim/game/navy";
import { setCountyOwner } from "../../src/sim/game/territory";
import { forceWar, started } from "./helpers";

function portPair(s: ReturnType<typeof started>) {
  for (let a = 0; a < s.geo.count; a++) {
    if (!isPort(s, a)) continue;
    for (const l of s.links[a]!) if (l.sea) return { a, b: l.to };
  }
  throw new Error("no ports");
}

describe("navy", () => {
  test("a shipyard launches a ship into a fleet in its port", () => {
    const s = started(6, true);
    const p = s.realms[s.playerId]!;
    const { a } = portPair(s);
    setCountyOwner(s, a, p.id);
    s.counties[a]!.holdings.push({ id: 999, name: "Port", kind: "city", cell: s.geo.counties[a]!.seat, daysLeft: 0 } as never);
    p.gold = 1000;
    s.commands.push({ kind: "buildShip", county: a, ship: "warship" });
    for (let d = 0; d < 200; d++) step(s);
    const f = (s.fleets ?? []).find((x) => x.owner === p.id && x.county === a);
    expect(f?.ships.warship).toBe(1);
  });

  test("an army boards a fleet, sails, and lands on its own at the end of the course", () => {
    const s = started(6, true);
    const p = s.realms[s.playerId]!;
    const { a, b } = portPair(s);
    setCountyOwner(s, a, p.id);
    for (const c of s.counties) c.levies = 0;
    s.counties[a]!.levies = 300;
    const army = raiseArmy(s, p.id, a, { levyShare: 1, regiments: [], commander: 0 })!;
    army.readyTick = 0;
    army.state = "idle";
    const fleet = newFleet(s, p.id, a);
    fleet.ships.transport = 1;
    expect(boardBlocker(s, army, fleet)).toBeNull();
    s.commands.push({ kind: "boardFleet", army: army.id, fleet: fleet.id });
    s.commands.push({ kind: "moveFleet", fleet: fleet.id, county: b });
    expect(findSeaPath(s, a, b)).toEqual([b]);
    for (let d = 0; d < 60 && (fleet.path.length || army.fleet || d < 2); d++) step(s);
    expect(fleet.county).toBe(b);
    expect(army.fleet ?? 0).toBe(0);
    expect(army.county).toBe(b);
  });

  test("a stronger fleet sinks a weaker one; men aboard drown; ports are blockaded", () => {
    const s = started(6, true);
    const p = s.realms[s.playerId]!;
    const enemy = s.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    forceWar(s, enemy.id, p.id);
    const { a } = portPair(s);
    setCountyOwner(s, a, p.id);
    const mine = newFleet(s, p.id, a);
    mine.ships.transport = 2;
    mine.ships.cog = 1;
    for (const c of s.counties) c.levies = 0;
    s.counties[a]!.levies = 500;
    const army = raiseArmy(s, p.id, a, { levyShare: 1, regiments: [], commander: 0 })!;
    army.readyTick = 0;
    army.state = "idle";
    army.fleet = mine.id;
    const theirs = newFleet(s, enemy.id, a);
    theirs.ships.warship = 6;
    const men = army.size;
    for (let d = 0; d < 20 && shipCount(mine) > 0; d++) step(s);
    expect(shipCount(mine)).toBeLessThan(3);
    expect(army.size).toBeLessThan(men);
    expect(blockadeFactor(s, a)).toBeLessThan(1);
    expect(fleetCapacity(theirs)).toBeGreaterThan(0);
    expect(carried(s, theirs).length).toBe(0);
  });
});
