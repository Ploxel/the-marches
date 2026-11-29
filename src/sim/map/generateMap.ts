// Procedural continent (D-11): elevation + moisture fBm with an edge falloff
// so the map is ringed by sea, a coastal shelf, relief and a few rivers.
// Output is flat typed arrays indexed by y * width + x.
import { createRng } from "../rng";
import { createValueNoise, fbm } from "./noise";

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

export interface MapData {
  width: number;
  height: number;
  terrain: Uint8Array;
  /** 0..1, sea level at SEA_LEVEL; used for hillshade. */
  elevation: Float32Array;
  /** 1 where a river runs. River tiles stay land. */
  river: Uint8Array;
  landCount: number;
  /** Elevation above which mountains get snow caps. */
  peakLevel: number;
  /** Per-tile fertility (D-31): feeds population caps and land income. */
  fertility: Float32Array;
}

const TERRAIN_FERTILITY: Record<number, number> = {
  [Terrain.Sand]: 0.45,
  [Terrain.Plains]: 1.0,
  [Terrain.Grassland]: 1.2,
  [Terrain.Forest]: 0.7,
  [Terrain.Hills]: 0.5,
  [Terrain.Mountains]: 0.15,
};

function computeFertility(terrain: Uint8Array, river: Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const t = terrain[i]!;
    if (!isLand(t)) continue;
    let f = TERRAIN_FERTILITY[t] ?? 0.5;
    if (river[i]) f += 0.6;
    const x = i % w;
    const y = (i / w) | 0;
    const coastal =
      (x > 0 && !isLand(terrain[i - 1]!)) ||
      (x < w - 1 && !isLand(terrain[i + 1]!)) ||
      (y > 0 && !isLand(terrain[i - w]!)) ||
      (y < h - 1 && !isLand(terrain[i + w]!));
    if (coastal) f += 0.2;
    out[i] = f;
  }
  return out;
}

export const SEA_LEVEL = 0.4;
const LAND_FROM_QUANTILE = 0.5;
const SHELF_RANGE = 3;

export function isLand(t: number): boolean {
  return t >= Terrain.Sand;
}

export function generateMap(width: number, height: number, seed: number): MapData {
  const elevNoise = createValueNoise(seed);
  const warpNoise = createValueNoise(seed + 101);
  const moistNoise = createValueNoise(seed + 202);
  const ridgeNoise = createValueNoise(seed + 303);
  const n = width * height;
  const elevation = new Float32Array(n);
  const moisture = new Float32Array(n);
  const scale = 1 / 38;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // Domain warp for organic coastlines.
      const wx = x * scale + (fbm(warpNoise, x * scale, y * scale, 3) - 0.5) * 1.6;
      const wy = y * scale + (fbm(warpNoise, x * scale + 9.1, y * scale + 4.7, 3) - 0.5) * 1.6;
      let e = fbm(elevNoise, wx, wy, 6);
      // Ridged component for mountain chains.
      const r = 1 - Math.abs(fbm(ridgeNoise, wx * 1.3, wy * 1.3, 4) * 2 - 1);
      e = e * 0.86 + r * r * r * 0.26;
      // Edge falloff: elliptical distance from centre.
      const nx = (x / (width - 1)) * 2 - 1;
      const ny = (y / (height - 1)) * 2 - 1;
      const d = Math.max(Math.abs(nx) ** 1.0, Math.abs(ny) ** 1.0);
      const falloff = Math.min(1, Math.max(0, (d - 0.62) / 0.38));
      e = e - falloff * falloff * 0.8 + 0.06;      elevation[i] = e;
      moisture[i] = fbm(moistNoise, x * scale * 1.4, y * scale * 1.4, 4);
    }
  }

  // Thresholds by quantile so every seed gets the same proportions:
  // ~half the map is sea, ~8 % of land mountains, ~14 % hills.
  const sorted = Float32Array.from(elevation).sort();
  const q = (p: number) => sorted[Math.min(n - 1, Math.floor(p * n))]!;
  const shift = SEA_LEVEL - q(LAND_FROM_QUANTILE);
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i / width) | 0;
    const edge = x < 3 || y < 3 || x >= width - 3 || y >= height - 3;
    elevation[i] = edge ? Math.min(SEA_LEVEL - 0.05, elevation[i]! + shift) : elevation[i]! + shift;
  }
  const landQ = (p: number) => q(LAND_FROM_QUANTILE + (1 - LAND_FROM_QUANTILE) * p) + shift;
  const hillLevel = landQ(0.78);
  const mountainLevel = landQ(0.92);
  const sandLevel = landQ(0.03);

  const terrain = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const e = elevation[i]!;
    const m = moisture[i]!;
    if (e < SEA_LEVEL) terrain[i] = Terrain.DeepSea;
    else if (e < sandLevel) terrain[i] = Terrain.Sand;
    else if (e > mountainLevel) terrain[i] = Terrain.Mountains;
    else if (e > hillLevel) terrain[i] = Terrain.Hills;
    else if (m > 0.56) terrain[i] = Terrain.Forest;
    else if (m > 0.44) terrain[i] = Terrain.Grassland;
    else terrain[i] = Terrain.Plains;
  }

  removeSmallIslands(terrain, width, height, 40);
  markShelf(terrain, width, height);
  const river = carveRivers(terrain, elevation, width, height, seed);

  let landCount = 0;
  for (let i = 0; i < n; i++) if (isLand(terrain[i]!)) landCount++;
  return {
    width,
    height,
    terrain,
    elevation,
    river,
    landCount,
    peakLevel: landQ(0.975),
    fertility: computeFertility(terrain, river, width, height),
  };
}

// Drop land specks: they can't be reached without fleets and look noisy.
function removeSmallIslands(terrain: Uint8Array, w: number, h: number, minSize: number): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !isLand(terrain[start]!)) continue;
    const region: number[] = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      region.push(i);
      const x = i % w;
      const y = (i / w) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && !seen[j] && isLand(terrain[j]!)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (region.length < minSize) for (const i of region) terrain[i] = Terrain.DeepSea;
  }
}

// Water within SHELF_RANGE tiles of land becomes the lighter coastal shelf.
function markShelf(terrain: Uint8Array, w: number, h: number): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (terrain[i] !== Terrain.DeepSea) continue;
      let near = false;
      for (let dy = -SHELF_RANGE; dy <= SHELF_RANGE && !near; dy++) {
        for (let dx = -SHELF_RANGE; dx <= SHELF_RANGE && !near; dx++) {
          if (dx * dx + dy * dy > SHELF_RANGE * SHELF_RANGE) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          if (isLand(terrain[yy * w + xx]!)) near = true;
        }
      }
      if (near) terrain[i] = Terrain.Shelf;
    }
  }
}

// Rivers run downhill from high ground to the sea by steepest descent.
function carveRivers(
  terrain: Uint8Array,
  elevation: Float32Array,
  w: number,
  h: number,
  seed: number,
): Uint8Array {
  const rng = createRng(seed + 404);
  const river = new Uint8Array(w * h);
  const sources: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const t = terrain[i]!;
    if ((t === Terrain.Hills || t === Terrain.Mountains) && rng() < 0.012) sources.push(i);
  }
  const maxRivers = Math.max(4, Math.round((w * h) / 4500));
  let made = 0;
  for (let k = 0; sources.length > 0 && k < maxRivers * 6 && made < maxRivers; k++) {
    let i = sources[Math.floor(rng() * sources.length)]!;
    const path: number[] = [];
    const visited = new Set<number>();
    for (let steps = 0; steps < 400; steps++) {
      if (!isLand(terrain[i]!)) break;
      path.push(i);
      visited.add(i);
      const x = i % w;
      const y = (i / w) | 0;
      let best = -1;
      let bestE = Infinity;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (visited.has(j)) continue;
        const e = elevation[j]! + rng() * 0.004;
        if (e < bestE) {
          bestE = e;
          best = j;
        }
      }
      if (best < 0) break;
      i = best;
    }
    // Keep only rivers that actually reach the sea and are long enough.
    if (!isLand(terrain[i]!) && path.length > 12) {
      for (const p of path) river[p] = 1;
      made++;
    }
  }
  return river;
}
