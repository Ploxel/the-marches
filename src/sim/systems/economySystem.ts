/**
 * Mutating wrapper around the pure economyModule (01-03) that gathers real
 * GameState-derived inputs and applies tickEconomy()'s deltas directly onto
 * a realm's gold/population/army fields.
 *
 * connectedCityPairs is computed via tilesReachable() BFS over the realm's
 * own owned tiles (never "same realm id" equality alone — 01-RESEARCH.md
 * Pitfall 4): pick any one of the realm's owned city tiles as the BFS
 * start, walk every owned tile reachable from it, and count how many OTHER
 * owned city tiles fall in that reachable set.
 *
 * D-06's continuous upkeep: tickEconomy()'s goldDelta already nets together
 * territory income, trade bonus, the one-time paid-raise cost, AND the
 * continuous per-tick upkeep for army held above the levy cap. This system
 * applies goldDelta verbatim — no decomposing or conditionally skipping any
 * portion of it (that would silently drop the upkeep term at the wiring
 * layer, the exact gap D-06 closes).
 */
import type { EntityId } from "../state/EntityId";
import type { GameState, Tile } from "../state/GameState";
import { tilesReachable } from "../../grid/squareGrid";
import { tickEconomy } from "../economy/economyModule";

function coordKey(coord: { x: number; y: number }): string {
  return `${coord.x},${coord.y}`;
}

function computeConnectedCityPairs(ownedTiles: Tile[], realmId: EntityId): number {
  const ownedCityTiles = ownedTiles.filter((tile) => tile.isCity);
  if (ownedCityTiles.length === 0) return 0;

  const start = ownedCityTiles[0]!;
  const rest = ownedCityTiles.slice(1);
  const reachable = tilesReachable(ownedTiles, start.coord, (tile) => {
    const { owner } = tile;
    return owner === realmId;
  });
  const reachableKeys = new Set(reachable.map(coordKey));

  let connectedCityPairs = 0;
  for (const cityTile of rest) {
    if (reachableKeys.has(coordKey(cityTile.coord))) connectedCityPairs++;
  }
  return connectedCityPairs;
}

export function applyEconomyTick(state: GameState, realmId: EntityId): void {
  const realm = state.realms.get(realmId);
  if (!realm) return;

  const ownedTiles = state.tiles.filter((tile) => {
    const { owner } = tile;
    return owner === realmId;
  });
  const territoryTileCount = ownedTiles.length;
  const cityCount = ownedTiles.filter((tile) => tile.isCity).length;
  const connectedCityPairs = computeConnectedCityPairs(ownedTiles, realmId);

  const delta = tickEconomy({
    territoryTileCount,
    cityCount,
    connectedCityPairs,
    currentGold: realm.gold,
    currentPopulation: realm.population,
    currentArmy: realm.army,
  });

  realm.gold += delta.goldDelta;
  realm.population += delta.populationDelta;
  realm.army += delta.armyDelta;
}
