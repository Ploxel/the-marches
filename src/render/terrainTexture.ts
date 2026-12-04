// Bakes the imported world into one canvas, one texel per 4 km tile (D-12):
// muted biome palette in the Crownage spirit, rock and snow by height,
// NW-lit hillshade from the smoothed height field, ocean darkening with
// depth, lighter lakes and thin rivers. Drawn once per match.
import type { World, WorldTiles } from "../sim/world/world";

type RGB = [number, number, number];

const BIOME: RGB[] = [
  [58, 86, 110], // 0 marine (unused for land)
  [222, 204, 150], // 1 hot desert
  [192, 186, 150], // 2 cold desert
  [204, 194, 130], // 3 savanna
  [186, 188, 122], // 4 grassland
  [156, 170, 98], // 5 tropical seasonal forest
  [118, 142, 82], // 6 temperate deciduous forest
  [102, 138, 76], // 7 tropical rainforest
  [90, 122, 74], // 8 temperate rainforest
  [100, 114, 84], // 9 taiga
  [170, 162, 142], // 10 tundra
  [232, 236, 238], // 11 glacier
  [114, 134, 98], // 12 wetland
];
const FOREST_BIOMES = new Set([5, 6, 7, 8, 9, 12]);
const ROCK: RGB = [150, 140, 126];
const SNOW: RGB = [236, 236, 232];
/** v0.2 depth colour code, per tile (pixel bands): shallow (wadeable), medium, deep. */
const SEA: RGB[] = [[0, 0, 0], [104, 142, 162], [74, 104, 130], [50, 74, 100]];
const LAKE: RGB[] = [[0, 0, 0], [112, 150, 170], [88, 122, 148], [66, 96, 124]];

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function hash(i: number): number {
  let h = (i * 374761393) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Separable box blur, `passes` times, on a byte field. */
function blur(src: Uint8Array, W: number, H: number, passes: number): Float32Array {
  let a = Float32Array.from(src);
  let b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        b[i] = (a[x > 0 ? i - 1 : i]! + a[i]! + a[x < W - 1 ? i + 1 : i]!) / 3;
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        a[i] = (b[y > 0 ? i - W : i]! + b[i]! + b[y < H - 1 ? i + W : i]!) / 3;
      }
    }
  }
  b = a;
  return b;
}

/** Smooth value noise on a 24-tile lattice, for parchment blotches. */
function grain(x: number, y: number): number {
  const S = 24;
  const gx = Math.floor(x / S);
  const gy = Math.floor(y / S);
  const fx = x / S - gx;
  const fy = y / S - gy;
  const v = (a: number, b: number) => hash(a * 73856093 ^ b * 19349663);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = v(gx, gy) + (v(gx + 1, gy) - v(gx, gy)) * sx;
  const bot = v(gx, gy + 1) + (v(gx + 1, gy + 1) - v(gx, gy + 1)) * sx;
  return top + (bot - top) * sy;
}

/**
 * v0.8: the map's land colour round a point (tiles), as the baked terrain shows it before shading: biome, rock and
 * snow by height, averaged over a few tiles. Towns tint their ground with it, so they sit in their region.
 */
export function landColour(world: World, tiles: WorldTiles, x: number, y: number, r = 2): number {
  const W = world.width, H = world.height;
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let ty = Math.floor(y) - r; ty <= Math.floor(y) + r; ty++) for (let tx = Math.floor(x) - r; tx <= Math.floor(x) + r; tx++) {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
    const i = ty * W + tx, cell = tiles.cell[i]!;
    if (world.water[cell]) continue;
    const h = tiles.height[i]! / 2.5;
    let c = BIOME[world.biome[cell]!] ?? BIOME[4]!;
    if (h > 55) c = mix(c, ROCK, Math.min(1, (h - 55) / 25));
    if (h > 82) c = mix(c, SNOW, Math.min(1, (h - 82) / 10));
    sr += c[0];
    sg += c[1];
    sb += c[2];
    n++;
  }
  if (!n) return 0xbabc7a;
  return (Math.round(sr / n) << 16) | (Math.round(sg / n) << 8) | Math.round(sb / n);
}

export function bakeTerrain(world: World, tiles: WorldTiles): HTMLCanvasElement {
  const W = world.width;
  const H = world.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const px = img.data;
  const hgt = blur(tiles.height, W, H, 2);
  const at = (x: number, y: number) => hgt[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))]!;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const cell = tiles.cell[i]!;
      const h = hgt[i]! / 2.5; // back to Azgaar 0..100
      let c: RGB;
      if (world.water[cell]) {
        // Depth bands, tile by tile: light where it can be waded, dark where it is deep.
        // Within a band, a gentle slope with the continuous depth so the bands read as one sea floor.
        const band = (world.lake[cell] ? LAKE : SEA)[tiles.depth[i]!]!;
        const n = (1.04 - (tiles.shade[i]! / 255) * 0.1) * (1 + (hash(i) - 0.5) * 0.03);
        c = [band[0] * n, band[1] * n, band[2] * n];
      } else {
        // Pixel patchwork: sample the biome a little off-tile so biome edges
        // dither into patches, and speckle forests with darker crowns.
        const jx = Math.min(W - 1, Math.max(0, x + Math.round((hash(i * 13) - 0.5) * 4)));
        const jy = Math.min(H - 1, Math.max(0, y + Math.round((hash(i * 17) - 0.5) * 4)));
        const jc = tiles.cell[jy * W + jx]!;
        const biome = world.water[jc] ? world.biome[cell]! : world.biome[jc]!;
        c = BIOME[biome] ?? BIOME[4]!;
        if (FOREST_BIOMES.has(biome) && hash(i * 29) < 0.35) c = [c[0] * 0.84, c[1] * 0.86, c[2] * 0.84];
        if (h > 55) c = mix(c, ROCK, Math.min(1, (h - 55) / 25));
        if (h > 82) c = mix(c, SNOW, Math.min(1, (h - 82) / 10));
        // Hillshade: light from the north-west, stronger on high ground.
        const slope = (at(x - 1, y - 1) - at(x + 1, y + 1)) / 2.5;
        const shade = 1 + Math.max(-0.35, Math.min(0.35, slope * (0.05 + h / 900))) + (hash(i) - 0.5) * 0.04;
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
      }
      // Parchment finish: soft blotches, fine grain, darker toward the edges.
      const paper = 1 + (grain(x, y) - 0.5) * 0.07 + (hash(i * 31) - 0.5) * 0.025;
      const ex = Math.min(x, W - 1 - x) / W;
      const ey = Math.min(y, H - 1 - y) / H;
      const vignette = 1 - 0.22 * Math.max(0, 1 - Math.min(ex, ey) / 0.12) ** 2;
      const k = paper * vignette;
      c = [c[0] * k, c[1] * k, c[2] * k];
      const o = i * 4;
      px[o] = Math.min(255, c[0]);
      px[o + 1] = Math.min(255, c[1]);
      px[o + 2] = Math.min(255, c[2]);
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
