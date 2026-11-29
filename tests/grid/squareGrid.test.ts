import { describe, expect, it } from "vitest";
import type { Tile } from "../../src/sim/state/GameState";
import type { TileCoord } from "../../src/sim/state/components/InfluenceSource";
import type { EntityId } from "../../src/sim/state/EntityId";
import {
  neighbors,
  chebyshevDistance,
  isAdjacent,
  sharedBorderTiles,
  tilesInRange,
  toPixel,
  fromPixel,
  tilesReachable,
  candidateBorderTiles,
} from "../../src/grid/squareGrid";

const REALM_A = "e0" as EntityId;
const REALM_B = "e1" as EntityId;

function makeTile(coord: TileCoord, owner?: EntityId): Tile {
  return { coord, owner, terrain: "plains", isCity: false };
}

describe("squareGrid", () => {
  it("neighbors returns the 4 orthogonal coords (no diagonals)", () => {
    const result = neighbors({ x: 1, y: 1 });
    expect(result).toHaveLength(4);
    const expected = [
      { x: 0, y: 1 },
      { x: 2, y: 1 },
      { x: 1, y: 0 },
      { x: 1, y: 2 },
    ];
    for (const e of expected) {
      expect(result).toContainEqual(e);
    }
  });

  it("chebyshevDistance returns the max of abs differences", () => {
    expect(chebyshevDistance({ x: 0, y: 0 }, { x: 2, y: 1 })).toBe(2);
  });

  it("isAdjacent is true only when chebyshevDistance === 1", () => {
    expect(isAdjacent({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(true);
    expect(isAdjacent({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(true);
    expect(isAdjacent({ x: 0, y: 0 }, { x: 2, y: 0 })).toBe(false);
    expect(isAdjacent({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(false);
  });

  it("sharedBorderTiles returns realm-owned tiles adjacent to the target, empty if none", () => {
    const tiles: Tile[] = [
      makeTile({ x: 0, y: 0 }, REALM_A),
      makeTile({ x: 1, y: 0 }, REALM_A),
      makeTile({ x: 5, y: 5 }, REALM_A),
    ];
    const result = sharedBorderTiles(tiles, REALM_A, { x: 1, y: 1 });
    expect(result).toEqual([makeTile({ x: 1, y: 0 }, REALM_A)]);

    const noneResult = sharedBorderTiles(tiles, REALM_A, { x: 20, y: 20 });
    expect(noneResult).toEqual([]);
  });

  it("tilesInRange returns all coords within chebyshevDistance <= radius", () => {
    const result = tilesInRange({ x: 0, y: 0 }, 1);
    // 3x3 block = 9 tiles
    expect(result).toHaveLength(9);
    expect(result).toContainEqual({ x: 1, y: 1 });
    expect(result).toContainEqual({ x: -1, y: -1 });
  });

  it("toPixel/fromPixel round-trip for a given tileSizePx", () => {
    const tileSizePx = 32;
    const coord: TileCoord = { x: 3, y: 5 };
    const pixel = toPixel(coord, tileSizePx);
    const back = fromPixel(pixel.x, pixel.y, tileSizePx);
    expect(back).toEqual(coord);
  });

  it("tilesReachable does a BFS flood-fill over 4-directional neighbors matching predicate", () => {
    const tiles: Tile[] = [
      makeTile({ x: 0, y: 0 }, REALM_A),
      makeTile({ x: 1, y: 0 }, REALM_A),
      makeTile({ x: 2, y: 0 }, REALM_B), // blocks the path
      makeTile({ x: 1, y: 1 }, REALM_A),
    ];
    const reachable = tilesReachable(tiles, { x: 0, y: 0 }, (t) => t.owner === REALM_A);
    const reachableCoords = new Set(reachable.map((c) => `${c.x},${c.y}`));
    expect(reachableCoords).toEqual(new Set(["0,0", "1,0", "1,1"]));
    expect(reachableCoords.has("2,0")).toBe(false);
  });

  it("candidateBorderTiles returns non-owned tiles adjacent to at least one owned tile", () => {
    const tiles: Tile[] = [
      makeTile({ x: 0, y: 0 }, REALM_A),
      makeTile({ x: 1, y: 0 }), // unowned, adjacent to REALM_A
      makeTile({ x: 5, y: 5 }), // unowned, not adjacent
      makeTile({ x: 0, y: 1 }, REALM_B), // owned by someone else, adjacent
    ];
    const result = candidateBorderTiles(tiles, REALM_A);
    const resultCoords = new Set(result.map((t) => `${t.coord.x},${t.coord.y}`));
    expect(resultCoords).toEqual(new Set(["1,0", "0,1"]));
  });
});
