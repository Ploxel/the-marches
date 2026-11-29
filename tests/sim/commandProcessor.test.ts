import { describe, it, expect } from "vitest";
import { resolve, NO_OP } from "../../src/sim/commands/CommandProcessor";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { EntityId } from "../../src/sim/state/EntityId";

const REALM_A = "e0" as EntityId;
const REALM_B = "e1" as EntityId;

function makeTile(x: number, y: number, owner?: EntityId): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity: false };
}

function makeState(tiles: Tile[], attitudes: Map<EntityId, number> = new Map()): GameState {
  return {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms: new Map(),
    rulers: new Map(),
    influenceSources: [],
    attitudes,
    realmCreationOrder: [REALM_A, REALM_B],
  };
}

describe("CommandProcessor.resolve", () => {
  it("BroadAttack targeting a tile adjacent to realmId's territory returns ResolveBroadAttack with non-empty border", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0), makeTile(4, 4)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "BroadAttack",
      realmId: REALM_A,
      targetTile: { x: 1, y: 0 },
      commitPct: 50,
    });
    expect(execution).toEqual({
      kind: "ResolveBroadAttack",
      realmId: REALM_A,
      targetTile: { x: 1, y: 0 },
      commitPct: 50,
      border: [tiles[0]],
    });
  });

  it("BroadAttack targeting a tile NOT adjacent to any realmId-owned tile returns NO_OP", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(4, 4)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "BroadAttack",
      realmId: REALM_A,
      targetTile: { x: 4, y: 4 },
      commitPct: 50,
    });
    expect(execution).toEqual(NO_OP);
  });

  it("DirectedOffensive from an owned, adjacent tile returns ResolveDirectedOffensive", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "DirectedOffensive",
      realmId: REALM_A,
      fromTile: { x: 0, y: 0 },
      targetTile: { x: 1, y: 0 },
      commitPct: 30,
    });
    expect(execution).toEqual({
      kind: "ResolveDirectedOffensive",
      realmId: REALM_A,
      fromTile: { x: 0, y: 0 },
      targetTile: { x: 1, y: 0 },
      commitPct: 30,
    });
  });

  it("DirectedOffensive where fromTile is NOT owned by realmId returns NO_OP even if adjacent", () => {
    const tiles = [makeTile(0, 0, REALM_B), makeTile(1, 0)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "DirectedOffensive",
      realmId: REALM_A,
      fromTile: { x: 0, y: 0 },
      targetTile: { x: 1, y: 0 },
      commitPct: 30,
    });
    expect(execution).toEqual(NO_OP);
  });

  it("SetAttitudeContact for a realmId registered in state.attitudes returns ResolveAttitudeContact", () => {
    const state = makeState([], new Map([[REALM_B, 10]]));
    const execution = resolve(state, {
      kind: "SetAttitudeContact",
      realmId: REALM_B,
      event: "attacked",
    });
    expect(execution).toEqual({
      kind: "ResolveAttitudeContact",
      realmId: REALM_B,
      event: "attacked",
    });
  });

  it("SetAttitudeContact for a realmId NOT in state.attitudes (e.g. the player's own realm) returns NO_OP", () => {
    const state = makeState([], new Map());
    const execution = resolve(state, {
      kind: "SetAttitudeContact",
      realmId: REALM_A,
      event: "turnPassedPeaceful",
    });
    expect(execution).toEqual(NO_OP);
  });

  it("commitPct outside [0,100] returns NO_OP regardless of adjacency (BroadAttack)", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0)];
    const state = makeState(tiles);
    expect(
      resolve(state, {
        kind: "BroadAttack",
        realmId: REALM_A,
        targetTile: { x: 1, y: 0 },
        commitPct: 150,
      }),
    ).toEqual(NO_OP);
    expect(
      resolve(state, {
        kind: "BroadAttack",
        realmId: REALM_A,
        targetTile: { x: 1, y: 0 },
        commitPct: -5,
      }),
    ).toEqual(NO_OP);
  });

  it("commitPct outside [0,100] returns NO_OP regardless of adjacency (DirectedOffensive)", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0)];
    const state = makeState(tiles);
    expect(
      resolve(state, {
        kind: "DirectedOffensive",
        realmId: REALM_A,
        fromTile: { x: 0, y: 0 },
        targetTile: { x: 1, y: 0 },
        commitPct: 101,
      }),
    ).toEqual(NO_OP);
  });

  it("CR-01: BroadAttack targeting a tile already owned by the attacking realm returns NO_OP even though it is adjacent to another owned tile", () => {
    // Mirrors the real-world shape: an interior tile of a realm's own
    // contiguous territory has a same-realm neighbor, so sharedBorderTiles
    // alone would be non-empty for it.
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0, REALM_A)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "BroadAttack",
      realmId: REALM_A,
      targetTile: { x: 1, y: 0 },
      commitPct: 50,
    });
    expect(execution).toEqual(NO_OP);
  });

  it("CR-01: DirectedOffensive from an owned tile into another owned, adjacent tile returns NO_OP (no self-attack)", () => {
    const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0, REALM_A)];
    const state = makeState(tiles);
    const execution = resolve(state, {
      kind: "DirectedOffensive",
      realmId: REALM_A,
      fromTile: { x: 0, y: 0 },
      targetTile: { x: 1, y: 0 },
      commitPct: 30,
    });
    expect(execution).toEqual(NO_OP);
  });
});
