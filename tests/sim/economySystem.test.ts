import { describe, it, expect } from "vitest";
import { applyEconomyTick } from "../../src/sim/systems/economySystem";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { Realm } from "../../src/sim/state/components/Realm";
import type { EntityId } from "../../src/sim/state/EntityId";

const REALM_A = "e0" as EntityId;

function makeTile(x: number, y: number, owner?: EntityId, isCity = false): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity };
}

function makeRealm(id: EntityId, gold: number, population: number, army: number): Realm {
  return { id, ownerCharacterId: id, color: 0x000000, gold, population, army };
}

function makeState(tiles: Tile[], realms: Map<EntityId, Realm>): GameState {
  return {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms,
    rulers: new Map(),
    influenceSources: [],
    attitudes: new Map(),
    realmCreationOrder: [REALM_A],
  };
}

describe("economySystem.applyEconomyTick", () => {
  it("increases gold/population/army by exactly tickEconomy's deltas for a realm owning 4 tiles (1 isCity)", () => {
    const tiles = [
      makeTile(0, 0, REALM_A, true),
      makeTile(1, 0, REALM_A),
      makeTile(0, 1, REALM_A),
      makeTile(1, 1, REALM_A),
    ];
    const realm = makeRealm(REALM_A, 0, 0, 0);
    const state = makeState(tiles, new Map([[REALM_A, realm]]));

    applyEconomyTick(state, REALM_A);

    // territoryTileCount=4, cityCount=1, connectedCityPairs=0 (only one city)
    // goldDelta = 4*0.5 + 0*0.3 = 2.0
    // populationCap = 4*1 + 1*10 = 14 -> populationDelta = 1
    // levyCap = 4*2 = 8, currentArmy(0) < levyCap -> free levy armyDelta = 1
    expect(realm.gold).toBeCloseTo(2.0, 10);
    expect(realm.population).toBeCloseTo(1, 10);
    expect(realm.army).toBeCloseTo(1, 10);
  });

  it("D-06 upkeep passthrough: reduces realm.gold by the continuous-upkeep-inclusive goldDelta when no raise occurs", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0, REALM_A)];
    const realm = makeRealm(REALM_A, 3, 0, 5);
    const state = makeState(tiles, new Map([[REALM_A, realm]]));

    applyEconomyTick(state, REALM_A);

    // territoryTileCount=2 -> levyCap=4; currentArmy=5 is above cap, currentGold=3 < raise cost (5)
    // goldDelta = 2*0.5 - upkeep(1 paid troop above cap * 0.1) = 1.0 - 0.1 = 0.9
    expect(realm.gold).toBeCloseTo(3 + 0.9, 10);
    expect(realm.army).toBe(5); // armyDelta=0: no free levy room, no affordable raise
  });
});
