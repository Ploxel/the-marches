import { describe, it, expect } from "vitest";
import { recomputeOwnership } from "../../src/sim/systems/territorySystem";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { EntityId } from "../../src/sim/state/EntityId";
import type { InfluenceSource } from "../../src/sim/state/components/InfluenceSource";

const REALM_A = "e0" as EntityId;
const REALM_B = "e1" as EntityId;

function makeTile(x: number, y: number, owner?: EntityId): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity: false };
}

function makeGrid(width: number, height: number): Tile[] {
  const tiles: Tile[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles.push(makeTile(x, y));
    }
  }
  return tiles;
}

function findTile(tiles: Tile[], x: number, y: number): Tile {
  return tiles.find((t) => t.coord.x === x && t.coord.y === y)!;
}

function makeState(
  tiles: Tile[],
  influenceSources: InfluenceSource[],
): GameState {
  return {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms: new Map(),
    rulers: new Map(),
    influenceSources,
    attitudes: new Map(),
    realmCreationOrder: [REALM_A, REALM_B],
  };
}

describe("territorySystem.recomputeOwnership", () => {
  it("two realms each with one capital InfluenceSource: capitals owned by their realm, tiles outside both radii unowned", () => {
    const tiles = makeGrid(5, 5);
    const sources: InfluenceSource[] = [
      { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
      { realmId: REALM_B, tile: { x: 4, y: 4 }, strength: 1.0, radius: 1 },
    ];
    const state = makeState(tiles, sources);

    recomputeOwnership(state);

    expect(findTile(tiles, 0, 0).owner).toBe(REALM_A);
    expect(findTile(tiles, 4, 4).owner).toBe(REALM_B);
    // (2,2) is Chebyshev distance 2 from both capitals - outside both radii
    expect(findTile(tiles, 2, 2).owner).toBeUndefined();
  });

  it("GRID-02: adding a second InfluenceSource for realm A changes exactly the tiles within its radius, with zero code changes to territorySystem.ts", () => {
    const tiles = makeGrid(5, 5);
    const sources: InfluenceSource[] = [
      { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
      { realmId: REALM_B, tile: { x: 4, y: 4 }, strength: 1.0, radius: 1 },
      // Second source for A, added purely as data - no territorySystem.ts edit required
      { realmId: REALM_A, tile: { x: 2, y: 2 }, strength: 1.0, radius: 1 },
    ];
    const state = makeState(tiles, sources);

    recomputeOwnership(state);

    expect(findTile(tiles, 2, 2).owner).toBe(REALM_A);
    expect(findTile(tiles, 1, 2).owner).toBe(REALM_A);
    expect(findTile(tiles, 2, 1).owner).toBe(REALM_A);
    // Still unaffected far corner
    expect(findTile(tiles, 4, 4).owner).toBe(REALM_B);
  });

  it("overlapping equal-strength influence with no prior owner falls back to realm creation order (A wins over B)", () => {
    const tiles = makeGrid(5, 1);
    const sources: InfluenceSource[] = [
      { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
      { realmId: REALM_B, tile: { x: 2, y: 0 }, strength: 1.0, radius: 1 },
    ];
    const state = makeState(tiles, sources);

    recomputeOwnership(state);

    // (1,0) is distance 1 from both sources: tied total of 1.0 each.
    // No prior owner -> tie-break falls to realmCreationOrder (A before B).
    expect(findTile(tiles, 1, 0).owner).toBe(REALM_A);
  });

  it("overlapping equal-strength influence on a tile that already had an owner stays that owner (stability tie-break)", () => {
    const tiles = makeGrid(5, 1);
    // Simulate tile (1,0) already owned by B from a previous tick's sweep.
    findTile(tiles, 1, 0).owner = REALM_B;
    const sources: InfluenceSource[] = [
      { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
      { realmId: REALM_B, tile: { x: 2, y: 0 }, strength: 1.0, radius: 1 },
    ];
    const state = makeState(tiles, sources);

    recomputeOwnership(state);

    expect(findTile(tiles, 1, 0).owner).toBe(REALM_B);
  });

  it("running recomputeOwnership twice with no state changes produces an identical owner assignment (idempotent)", () => {
    const tiles = makeGrid(5, 5);
    const sources: InfluenceSource[] = [
      { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
      { realmId: REALM_B, tile: { x: 4, y: 4 }, strength: 1.0, radius: 1 },
    ];
    const state = makeState(tiles, sources);

    recomputeOwnership(state);
    const firstPass = tiles.map((t) => t.owner);
    recomputeOwnership(state);
    const secondPass = tiles.map((t) => t.owner);

    expect(secondPass).toEqual(firstPass);
  });
});
