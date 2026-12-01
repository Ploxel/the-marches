import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { holdingBlocker, holdingCost } from "../../src/sim/game/actions";
import { CASTLE_COST, castleCover, holdingZone } from "../../src/sim/game/castles";
import { dailySiege, raiseArmy } from "../../src/sim/game/armies";
import { realmUpkeep } from "../../src/sim/game/economy";
import { forceWar, started } from "./helpers";

describe("v0.5 castles: a cost that shields the land around it", () => {
  test("towns keep their distance; a castle may stand beside a town and costs upkeep", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    p.gold = 5000;
    const nb = state.geo.counties[p.capital]!.neighbors.find((c) => state.countyOwner[c] === p.id)!;
    const seat = state.geo.counties[nb]!.seat;
    expect(holdingBlocker(state, p, nb, seat, "city")).toMatch(/Too close/);
    expect(holdingBlocker(state, p, nb, seat, "castle")).toBeNull();
    expect(holdingCost(state, p, "castle")).toBe(CASTLE_COST);
    const before = realmUpkeep(state, p);
    state.counties[nb]!.holdings.push({ id: state.nextHoldingId++, cell: seat, kind: "castle", name: "Keep", daysLeft: 0 });
    expect(realmUpkeep(state, p)).toBeGreaterThan(before);
    // No second castle right next to it.
    const nb2 = state.geo.counties[nb]!.neighbors.find((c) => state.countyOwner[c] === p.id && c !== p.capital);
    if (nb2 !== undefined) expect(holdingBlocker(state, p, nb2, state.geo.counties[nb2]!.seat, "castle")).toMatch(/castle/);
  });

  test("enemies can't take casillas within two steps of a standing castle", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    forceWar(state, enemy.id, p.id);
    const nb = state.geo.counties[p.capital]!.neighbors.find((c) => state.countyOwner[c] === p.id && !state.counties[c]!.holdings.length)!;
    const castleAt = state.geo.counties[nb]!.neighbors.find((c) => state.countyOwner[c] === p.id && c !== p.capital && !state.counties[c]!.holdings.length) ?? p.capital;
    if (castleAt !== p.capital) state.counties[castleAt]!.holdings.push({ id: state.nextHoldingId++, cell: state.geo.counties[castleAt]!.seat, kind: "castle", name: "Keep", daysLeft: 0 });
    else state.counties[p.capital]!.holdings[0]!.kind = "castle";
    expect(castleCover(state, nb)).toBe(castleAt);
    for (const c of state.counties) c.levies = 0;
    state.counties[enemy.capital]!.levies = 2000;
    const army = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    army.county = nb;
    army.readyTick = 0;
    army.state = "idle";
    for (let d = 0; d < 20; d++) step(state);
    expect(dailySiege(state, army).rate).toBe(0);
    expect(state.counties[nb]!.occupier).toBe(0);
    // Once the castle is occupied, the land falls in days.
    state.counties[castleAt]!.occupier = enemy.id;
    for (let d = 0; d < 12; d++) step(state);
    expect(state.counties[nb]!.occupier).toBe(enemy.id);
  });

  test("taking a castle takes the casillas it shields", () => {
    const state = started(5, true);
    const p = state.realms[state.playerId]!;
    const enemy = state.realms.find((r) => r?.kind === "kingdom" && r.alive)!;
    forceWar(state, enemy.id, p.id);
    const castleAt = state.geo.counties[p.capital]!.neighbors.find((c) => state.countyOwner[c] === p.id && !state.counties[c]!.holdings.length)!;
    state.counties[castleAt]!.holdings.push({ id: state.nextHoldingId++, cell: state.geo.counties[castleAt]!.seat, kind: "castle", name: "Keep", daysLeft: 0 });
    const zone = holdingZone(state, castleAt);
    expect(zone.length).toBeGreaterThan(0);
    for (const c of state.counties) c.levies = 0;
    state.counties[enemy.capital]!.levies = 3000;
    const army = raiseArmy(state, enemy.id, enemy.capital, { levyShare: 1, regiments: [], commander: 0 })!;
    army.county = castleAt;
    army.readyTick = 0;
    army.state = "idle";
    step(state);
    army.siege = 0.999;
    army.siegeWalls = 2;
    for (let d = 0; d < 3 && !state.counties[castleAt]!.occupier; d++) step(state);
    expect(state.counties[castleAt]!.occupier).toBe(enemy.id);
    expect(zone.some((c) => state.counties[c]!.occupier === enemy.id)).toBe(true);
  });
});
