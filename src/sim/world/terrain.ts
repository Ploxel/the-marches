// Coarse terrain classes used by movement, defence and county growth.
export const enum Terrain {
  DeepSea = 0,
  Shelf = 1,
  Sand = 2,
  Plains = 3,
  Grassland = 4,
  Forest = 5,
  Hills = 6,
  Mountains = 7,
}

export function isLandTerrain(t: number): boolean {
  return t >= Terrain.Sand;
}
