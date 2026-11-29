// Square-grid math shared by sim/ and render/ — pure functions over a flat
// Tile[] (y*width+x indexed array model), no class hierarchy, no randomness.
// Kept top-level (not nested in sim/) since render/ also needs
// toPixel/fromPixel for hit-testing (01-RESEARCH.md Recommended Project
// Structure).

import type { EntityId } from "../sim/state/EntityId";
import type { Tile } from "../sim/state/GameState";
import type { TileCoord } from "../sim/state/components/InfluenceSource";

function coordKey(coord: TileCoord): string {
  return `${coord.x},${coord.y}`;
}

// 4-directional orthogonal neighbors — no diagonals. (chebyshevDistance
// includes diagonals for influence-radius checks, but neighbors() itself
// is 4-directional for adjacency/border checks.)
export function neighbors(coord: TileCoord): TileCoord[] {
  return [
    { x: coord.x - 1, y: coord.y },
    { x: coord.x + 1, y: coord.y },
    { x: coord.x, y: coord.y - 1 },
    { x: coord.x, y: coord.y + 1 },
  ];
}

export function chebyshevDistance(a: TileCoord, b: TileCoord): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function isAdjacent(a: TileCoord, b: TileCoord): boolean {
  return chebyshevDistance(a, b) === 1;
}

// Every tile in `tiles` owned by `realmId` that is isAdjacent to
// `targetTile` — empty array if none.
export function sharedBorderTiles(
  tiles: Tile[],
  realmId: EntityId,
  targetTile: TileCoord,
): Tile[] {
  return tiles.filter(
    (tile) => tile.owner === realmId && isAdjacent(tile.coord, targetTile),
  );
}

// All coords within chebyshevDistance <= radius of coord.
export function tilesInRange(coord: TileCoord, radius: number): TileCoord[] {
  const result: TileCoord[] = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      result.push({ x: coord.x + dx, y: coord.y + dy });
    }
  }
  return result;
}

export function toPixel(coord: TileCoord, tileSizePx: number): { x: number; y: number } {
  return { x: coord.x * tileSizePx, y: coord.y * tileSizePx };
}

export function fromPixel(x: number, y: number, tileSizePx: number): TileCoord {
  return { x: Math.floor(x / tileSizePx), y: Math.floor(y / tileSizePx) };
}

// BFS/flood-fill over 4-directional neighbors where predicate(tile) is true,
// returning the connected coord set from startCoord. Used for ECON-04's
// "actually reachable through owned tiles" check, not "same realm id"
// equality (01-RESEARCH.md Pitfall 4).
export function tilesReachable(
  tiles: Tile[],
  startCoord: TileCoord,
  predicate: (tile: Tile) => boolean,
): TileCoord[] {
  const byKey = new Map<string, Tile>();
  for (const tile of tiles) {
    byKey.set(coordKey(tile.coord), tile);
  }

  const startTile = byKey.get(coordKey(startCoord));
  if (!startTile || !predicate(startTile)) return [];

  const visited = new Set<string>([coordKey(startCoord)]);
  const queue: TileCoord[] = [startCoord];
  const result: TileCoord[] = [startCoord];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of neighbors(current)) {
      const key = coordKey(neighbor);
      if (visited.has(key)) continue;
      const neighborTile = byKey.get(key);
      if (!neighborTile || !predicate(neighborTile)) continue;
      visited.add(key);
      queue.push(neighbor);
      result.push(neighbor);
    }
  }

  return result;
}

// Every tile NOT owned by `realmId` that is isAdjacent to at least one tile
// owned by `realmId` — the AI driver's expansion-candidate scan (AI-01).
export function candidateBorderTiles(tiles: Tile[], realmId: EntityId): Tile[] {
  const ownedCoords = tiles
    .filter((tile) => tile.owner === realmId)
    .map((tile) => tile.coord);

  return tiles.filter((tile) => {
    if (tile.owner === realmId) return false;
    return ownedCoords.some((ownedCoord) => isAdjacent(ownedCoord, tile.coord));
  });
}
