// Bakes the whole terrain into one canvas, one texel per tile (D-12):
// muted khaki/olive/forest palette, slate sea with a lighter shelf,
// NW-lit hillshade from elevation, thin rivers. Drawn once per match.
import { Terrain, SEA_LEVEL, type MapData } from "../sim/map/generateMap";

type RGB = [number, number, number];

const PALETTE: Record<number, RGB> = {
  [Terrain.DeepSea]: [58, 86, 110],
  [Terrain.Shelf]: [84, 117, 140],
  [Terrain.Sand]: [206, 192, 146],
  [Terrain.Plains]: [196, 182, 128],
  [Terrain.Grassland]: [164, 164, 106],
  [Terrain.Forest]: [108, 124, 74],
  [Terrain.Hills]: [160, 142, 100],
  [Terrain.Mountains]: [140, 128, 112],
};
const RIVER: RGB = [88, 122, 148];
const PEAK: RGB = [214, 208, 196];

function hash(i: number): number {
  let h = (i * 374761393) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function bakeTerrain(map: MapData): HTMLCanvasElement {
  const { width: w, height: h, terrain, elevation, river } = map;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const px = img.data;
  const elev = (x: number, y: number) =>
    elevation[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const t = terrain[i]!;
      let c: RGB = river[i] ? RIVER : PALETTE[t]!;
      let shade = 1;
      if (t === Terrain.DeepSea || t === Terrain.Shelf) {
        // Deeper water is darker.
        const depth = Math.max(0, SEA_LEVEL - elevation[i]!);
        shade = 1 - Math.min(0.28, depth * 1.6);
      } else if (!river[i]) {
        // Hillshade: light from the north-west.
        const slope = (elev(x - 1, y - 1) - elev(x + 1, y + 1)) * 7;
        shade = 1 + Math.max(-0.3, Math.min(0.3, slope));
        if (t === Terrain.Mountains && elevation[i]! > map.peakLevel) c = PEAK;
        shade *= 0.97 + hash(i) * 0.06;
      }
      const o = i * 4;
      px[o] = Math.min(255, c[0] * shade);
      px[o + 1] = Math.min(255, c[1] * shade);
      px[o + 2] = Math.min(255, c[2] * shade);
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
