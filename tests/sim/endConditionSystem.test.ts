import { describe, it, expect } from "vitest";
import { checkEndCondition, DOMINANCE_THRESHOLD_PCT } from "../../src/sim/systems/endConditionSystem";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { Realm } from "../../src/sim/state/components/Realm";
import type { EntityId } from "../../src/sim/state/EntityId";

const REALM_A = "e0" as EntityId;
const REALM_B = "e1" as EntityId;

function makeTile(x: number, owner?: EntityId): Tile {
  return { coord: { x, y: 0 }, owner, terrain: "plains", isCity: false };
}

function makeRealm(id: EntityId): Realm {
  return { id, ownerCharacterId: id, color: 0x000000, gold: 0, population: 0, army: 0 };
}

function makeState(tiles: Tile[], realmIds: EntityId[]): GameState {
  const realms = new Map<EntityId, Realm>();
  for (const id of realmIds) realms.set(id, makeRealm(id));
  return {
    tick: 0,
    tiles,
    width: 10,
    height: 1,
    realms,
    rulers: new Map(),
    influenceSources: [],
    attitudes: new Map(),
    realmCreationOrder: realmIds,
  };
}

describe("endConditionSystem.checkEndCondition", () => {
  it("DOMINANCE_THRESHOLD_PCT is 70", () => {
    expect(DOMINANCE_THRESHOLD_PCT).toBe(70);
  });

  it("one realm owning >=70% of tiles ends the match with reason dominance", () => {
    const tiles = [
      ...Array.from({ length: 7 }, (_, i) => makeTile(i, REALM_A)),
      ...Array.from({ length: 3 }, (_, i) => makeTile(i + 7, REALM_B)),
    ];
    const state = makeState(tiles, [REALM_A, REALM_B]);

    expect(checkEndCondition(state)).toEqual({ ended: true, winnerId: REALM_A, reason: "dominance" });
  });

  it("only one realm owning any tiles at all ends the match with reason elimination", () => {
    const tiles = [
      ...Array.from({ length: 5 }, (_, i) => makeTile(i, REALM_A)),
      ...Array.from({ length: 5 }, (_, i) => makeTile(i + 5)), // unowned, not REALM_B
    ];
    const state = makeState(tiles, [REALM_A, REALM_B]); // REALM_B registered but owns 0 tiles

    expect(checkEndCondition(state)).toEqual({ ended: true, winnerId: REALM_A, reason: "elimination" });
  });

  it("neither dominance nor elimination reached returns ended:false", () => {
    const tiles = [
      ...Array.from({ length: 4 }, (_, i) => makeTile(i, REALM_A)),
      ...Array.from({ length: 4 }, (_, i) => makeTile(i + 4, REALM_B)),
      ...Array.from({ length: 2 }, (_, i) => makeTile(i + 8)), // unowned
    ];
    const state = makeState(tiles, [REALM_A, REALM_B]);

    expect(checkEndCondition(state)).toEqual({ ended: false });
  });
});
