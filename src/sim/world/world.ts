// The fixed world (Phase 01.35): physical geography imported from Azgaar by
// tools/import-azgaar.mjs. Cells (Azgaar pack cells, ~265 km² each) are the
// simulation's atomic land units; tiles (4 km map pixels) exist only for
// rendering. Pure data — the loader that fetches/decompresses lives in
// src/render/loadWorld.ts so sim/ stays free of browser APIs.
import { Terrain } from "./terrain";
import { rasterizeRivers, waterDepth } from "./subcells";

export interface WorldJson {
  format: number;
  name: string;
  width: number;
  height: number;
  kmPerTile: number;
  biomes: { name: string; habitability: number; cost: number }[];
  cells: {
    x: number[]; y: number[]; h: number[]; biome: number[]; area: number[];
    water: number[]; lake: number[]; coast: number[]; river: number[]; flux: number[]; pop: number[];
    nbOffset: number[]; nb: number[];
  };
  rivers: WorldRiver[];
  features?: WorldFeature[];
  tilesSha256: string;
}

export interface WorldRiver {
  name: string;
  discharge: number;
  cells: number[];
}

/** Named Azgaar features (oceans, islands, lakes) with their area-weighted centroid. */
export interface WorldFeature {
  type: string;
  group: string;
  name: string;
  cells: number;
  x: number;
  y: number;
}

export interface World {
  name: string;
  width: number;
  height: number;
  kmPerTile: number;
  cellCount: number;
  cx: Float32Array;
  cy: Float32Array;
  h: Uint8Array;
  biome: Uint8Array;
  area: Float32Array;
  water: Uint8Array;
  lake: Uint8Array;
  coast: Uint8Array;
  river: Uint16Array;
  pop: Float32Array;
  nbOffset: Int32Array;
  nb: Int32Array;
  /** Our coarse terrain class per cell (movement, defence). */
  terrain: Uint8Array;
  /** Per-cell fertility, already scaled by area (D-31). */
  fertility: Float32Array;
  biomes: WorldJson["biomes"];
  rivers: WorldRiver[];
  features: WorldFeature[];
  landCells: number;
  landArea: number;
  hash: string;
}

export interface WorldTiles {
  /** Cell index under each map pixel. */
  cell: Uint16Array;
  /** Smoothed Azgaar height ×2.5 (0..250; sea level ≈ 50). */
  height: Uint8Array;
  /** River size class per tile (0 = none, 1 small .. 3 great), one tile wide (v0.2). */
  river: Uint8Array;
  /** Sides each river tile's course crosses (LINK_* bits in subcells.ts). */
  riverLinks: Uint8Array;
  /** Water depth class per tile (DEPTH_* in subcells.ts): sea, lakes and rivers; 0 on land. */
  depth: Uint8Array;
  /** Continuous water depth per tile, 0 (shore) .. 255 (deepest), for the map colours (v0.3). */
  shade: Uint8Array;
}

export const SEA_H = 20;
const FOREST_BIOMES = new Set([5, 6, 7, 8, 9, 12]);
const DESERT_BIOMES = new Set([1, 2]);
const GRASS_BIOMES = new Set([3, 4]);
const GLACIER = 11;
/** Fertility per px² of land at habitability 100. */
const FERTILITY_PER_AREA = 0.06;

export function terrainOf(h: number, biome: number, water: boolean, coast: boolean): Terrain {
  if (water) return coast ? Terrain.Shelf : Terrain.DeepSea;
  if (h >= 67 || biome === GLACIER) return Terrain.Mountains;
  if (h >= 50) return Terrain.Hills;
  if (DESERT_BIOMES.has(biome)) return Terrain.Sand;
  if (FOREST_BIOMES.has(biome)) return Terrain.Forest;
  if (GRASS_BIOMES.has(biome)) return Terrain.Grassland;
  return Terrain.Plains;
}

export function buildWorld(json: WorldJson): World {
  const c = json.cells;
  const n = c.x.length;
  const w: World = {
    name: json.name,
    width: json.width,
    height: json.height,
    kmPerTile: json.kmPerTile,
    cellCount: n,
    cx: Float32Array.from(c.x),
    cy: Float32Array.from(c.y),
    h: Uint8Array.from(c.h),
    biome: Uint8Array.from(c.biome),
    area: Float32Array.from(c.area),
    water: Uint8Array.from(c.water),
    lake: Uint8Array.from(c.lake),
    coast: Uint8Array.from(c.coast),
    river: Uint16Array.from(c.river),
    pop: Float32Array.from(c.pop),
    nbOffset: Int32Array.from(c.nbOffset),
    nb: Int32Array.from(c.nb),
    terrain: new Uint8Array(n),
    fertility: new Float32Array(n),
    biomes: json.biomes,
    rivers: json.rivers,
    features: json.features ?? [],
    landCells: 0,
    landArea: 0,
    hash: json.tilesSha256,
  };
  for (let i = 0; i < n; i++) {
    const water = w.water[i] === 1;
    w.terrain[i] = terrainOf(w.h[i]!, w.biome[i]!, water, w.coast[i] === 1);
    if (water) continue;
    w.landCells++;
    w.landArea += w.area[i]!;
    const hab = (json.biomes[w.biome[i]!]?.habitability ?? 20) / 100;
    const bonus = (w.river[i] ? 0.35 : 0) + (w.coast[i] ? 0.15 : 0);
    w.fertility[i] = w.area[i]! * FERTILITY_PER_AREA * (hab + bonus);
  }
  return w;
}

export function decodeTiles(world: Pick<World, "width" | "height" | "water" | "lake" | "rivers" | "cx" | "cy">, raw: ArrayBuffer): WorldTiles {
  const n = world.width * world.height;
  const cell = new Uint16Array(raw, 0, n);
  // v0.2: rivers are tiles — one tile wide along each Azgaar course, joined through tile sides
  // (replaces the imported 2-3 tile wide raster). The value is the river's size class.
  const { river, links } = rasterizeRivers(world, cell);
  const height = new Uint8Array(raw, n * 2, n);
  const { depth, shade } = waterDepth(world, cell, height, river);
  return { cell, height, river, riverLinks: links, depth, shade };
}

export function neighborsOf(world: World, cell: number): Int32Array {
  return world.nb.subarray(world.nbOffset[cell]!, world.nbOffset[cell + 1]!);
}

export function isLandCell(world: World, cell: number): boolean {
  return world.water[cell] === 0;
}
