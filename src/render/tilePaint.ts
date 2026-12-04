// The tile town as pixels (pure: no DOM). One pixel per 1 m tile for the lab and the RPG view, or the whole town
// shrunk to fit a texture for the strategy map. Colours come from the ground codes and the BUILDING_TYPES registry,
// so a new building type shows everywhere once it has a row there.
import { BUILDING_TYPES, farmedAt, STONE_KINDS, T, tileWindow, type Raster, type RoofKind, type TileKind, type TileTown, type TownStyle } from "./townTiles";

export const GROUND_RGB: Record<number, number> = {
  [T.GRASS]: 0xa9bd7e, [T.WATER]: 0x6f9dc0, [T.ROAD]: 0xd9c9a1, [T.STREET]: 0xded1ae, [T.ALLEY]: 0xcbbd98, [T.PLAZA]: 0xe6dabb,
  [T.YARD]: 0xbfb886, [T.GARDEN]: 0x98b46c, [T.FIELD]: 0xcdc27c, [T.FIELD2]: 0xb5c070, [T.HEDGE]: 0x6b8748, [T.WALL]: 0x80838a,
  [T.DITCH]: 0x5f8ca8, [T.BRIDGE]: 0xa08058, [T.QUAY]: 0xcbbf9f, [T.BUILDING]: 0x885544, [T.CHURCHYARD]: 0xa1b97b, [T.LANE]: 0xd5c8a4,
  [T.DIRT]: 0xc4ad7f, [T.TRACK]: 0xb9a57a, [T.WELL]: 0x5d7f9c, [T.FOUNTAIN]: 0x7aa6c8, [T.FALLOW]: 0xb7b27a, [T.WOODBRIDGE]: 0x9a7550,
};
const ROOF_RGB = Object.fromEntries(Object.entries(BUILDING_TYPES).map(([k, v]) => [k, v.roof])) as Record<TileKind, number>;
const ROOF_TINT: Record<RoofKind, number | null> = { tile: null, thatch: 0xb8995a, slate: 0x6b7280, shingle: 0x7d6a52 };

/** Roof colour by kind, in the town's roofing: masonry stays grey; timber houses take the region's roof. */
export function roofOf(kind: TileKind, style?: TownStyle): number {
  const base = ROOF_RGB[kind], tint = style ? ROOF_TINT[style.roof] : null;
  if (tint === null || STONE_KINDS.has(kind) || kind === "windmill") return base;
  const mix = (a: number, b: number) => Math.round(a * 0.35 + b * 0.65);
  return (mix(base >> 16, tint >> 16) << 16) | (mix((base >> 8) & 255, (tint >> 8) & 255) << 8) | mix(base & 255, tint & 255);
}

export function shadeRGB(c: number, d: number): number {
  const f = (x: number) => Math.max(0, Math.min(255, x + d));
  return (f(c >> 16) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
}

/**
 * A window of tiles into RGBA pixels (row stride R.w), one per tile: grounds, roofs with a ridge and an outline,
 * towers, bridge parapets, furrows, trees. `alpha(ground, x, y)` may make ground see-through (0..255).
 */
export function paintRaster(R: Raster, px: Uint8ClampedArray, style?: TownStyle, alpha?: (g: number, x: number, y: number) => number): void {
  const x0 = R.x0, y0 = R.y0, CW = R.w, CH = R.h;
  const put = (i: number, rgb: number, a = 255) => {
    px[i * 4] = rgb >> 16;
    px[i * 4 + 1] = (rgb >> 8) & 255;
    px[i * 4 + 2] = rgb & 255;
    px[i * 4 + 3] = a;
  };
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const c2 = j * CW + i, gr = R.g[c2]!, bi = R.b[c2]!;
    if (bi >= 0) {
      const b = R.bs[bi]!, x = x0 + i, y = y0 + j;
      let col = roofOf(b.kind, style);
      const of = (a: number, b2: number) => {
        for (let q = 0; q < b.rects.length; q += 4) if (a >= b.rects[q]! && b2 >= b.rects[q + 1]! && a < b.rects[q]! + b.rects[q + 2]! && b2 < b.rects[q + 1]! + b.rects[q + 3]!) return true;
        return false;
      };
      // Outline only round the whole building, not between its parts.
      const edge = !of(x - 1, y) || !of(x + 1, y) || !of(x, y - 1) || !of(x, y + 1);
      // Later parts on top (a hall's tower over its roof).
      for (let q = b.rects.length - 4; q >= 0; q -= 4) {
        const rx = b.rects[q]!, ry = b.rects[q + 1]!, rw = b.rects[q + 2]!, rh = b.rects[q + 3]!;
        if (x < rx || y < ry || x >= rx + rw || y >= ry + rh) continue;
        // Ridge along the long side; light from the north-west.
        const along = rw >= rh;
        const p = along ? y - ry : x - rx, n = along ? rh : rw, mid = (n - 1) / 2;
        const d = Math.abs(p - mid) < 0.6 ? 18 : p < mid ? 6 : -14;
        // A small square part of a bigger building is a tower: darker, its own outline.
        const tower = q > 0 && rw === rh && rw <= 8 && STONE_KINDS.has(b.kind);
        const rimT = tower && (x === rx || y === ry || x === rx + rw - 1 || y === ry + rh - 1);
        col = edge || rimT ? shadeRGB(col, -42) : tower ? shadeRGB(col, -14 + (Math.abs(x - rx - (rw - 1) / 2) + Math.abs(y - ry - (rh - 1) / 2) < 1.2 ? 16 : 0)) : shadeRGB(col, d + (STONE_KINDS.has(b.kind) ? 0 : ((rx * 7 + ry * 13) % 5) * 3 - 6));
        break;
      }
      put(c2, col);
    } else {
      let col = GROUND_RGB[gr] ?? 0xff00ff;
      // Bridge parapets, and a faint tile texture on paving.
      if (gr === T.BRIDGE || gr === T.WOODBRIDGE) {
        const nb = (a: number, b2: number) => (a < 0 || b2 < 0 || a >= CW || b2 >= CH ? gr : R.g[b2 * CW + a]!);
        const deck = (v: number) => v === gr || v === T.ROAD || v === T.DIRT;
        if ([nb(i - 1, j), nb(i + 1, j), nb(i, j - 1), nb(i, j + 1)].some((v) => !deck(v))) col = gr === T.BRIDGE ? 0x8a8a86 : 0x6e5536;
        else if (gr === T.BRIDGE) col = 0xb3aa98;
        else if ((x0 + i + y0 + j) % 2) col = shadeRGB(col, -8);
      } else if (gr === T.FIELD || gr === T.FIELD2) col = shadeRGB(col, (x0 + i + y0 + j) % 3 === 0 ? -9 : 0);
      else if (gr === T.FOUNTAIN || gr === T.WELL) {
        const nb = (a: number, b2: number) => (a < 0 || b2 < 0 || a >= CW || b2 >= CH ? gr : R.g[b2 * CW + a]!);
        if ([nb(i - 1, j), nb(i + 1, j), nb(i, j - 1), nb(i, j + 1)].some((v) => v !== gr)) col = 0x8f8c84;
      } else if (gr === T.PLAZA || gr === T.ROAD || gr === T.STREET) col = shadeRGB(col, ((x0 + i + y0 + j) & 3) === 0 ? -5 : 0);
      put(c2, col, alpha ? alpha(gr, x0 + i, y0 + j) : 255);
    }
  }
  for (let q = 0; q < R.trees.length; q += 2) {
    const i = R.trees[q]! - x0, j = R.trees[q + 1]! - y0;
    const a = alpha ? alpha(T.GARDEN, x0 + i, y0 + j) : 255;
    if (!a) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const u = i + di, v = j + dj;
      if (u < 0 || v < 0 || u >= CW || v >= CH || R.b[v * CW + u]! >= 0) continue;
      if (Math.abs(di) + Math.abs(dj) === 2) continue;
      put(v * CW + u, di === 0 && dj === 0 ? 0x4f6e35 : 0x5f8040, a);
    }
  }
}

/** The whole town shrunk to an image: `f` tiles (metres) per pixel, its top-left at tile (x0, y0). */
export interface TownImage {
  x0: number;
  y0: number;
  f: number;
  w: number;
  h: number;
  /** RGBA, premultiplied by nothing: straight alpha. */
  data: Uint8ClampedArray;
}

/** Tiles of the town that `townImage` would build at most (bigger towns keep the old drawing). */
export const TOWN_IMAGE_TILES = 16e6;

/**
 * The town for the strategy map: its built-up land and farmland, `f` metres per pixel (the smallest whole number
 * that fits `maxPx`), its ground tinted toward the map's `land` colour, each pixel the average of its tiles. Open country (meadow, woods) and water are left see-through,
 * so the map shows its own terrain and rivers round the town; the farmland ends on whole furlongs. Null if too big to build.
 */
/** Grass as the painter draws it: the land colour a town's ground is tinted relative to. */
const GRASS_REF = GROUND_RGB[T.GRASS]!;
/** How much each ground takes the region's colour: soil and green fully, paving and quays a little. */
const TINT: Record<number, number> = {
  [T.FIELD]: 0.85, [T.FIELD2]: 0.85, [T.FALLOW]: 0.85, [T.HEDGE]: 0.85, [T.GARDEN]: 0.85, [T.CHURCHYARD]: 0.85, [T.YARD]: 0.7,
  [T.TRACK]: 0.6, [T.DIRT]: 0.6, [T.ALLEY]: 0.35, [T.LANE]: 0.35, [T.STREET]: 0.25, [T.ROAD]: 0.25, [T.PLAZA]: 0.2, [T.QUAY]: 0.2,
};

/**
 * Tint a ground colour toward the region: each channel scaled by land / grass (so stripes and furrows keep their
 * contrast), by the ground's share. A desert town's fields go sandy, a tundra town's pale.
 */
export function tintGround(rgb: number, g: number, land: number): number {
  const w = TINT[g];
  if (!w) return rgb;
  const ch = (s: number) => {
    const c = (rgb >> s) & 255, ratio = Math.min(1.6, Math.max(0.6, ((land >> s) & 255) / Math.max(1, (GRASS_REF >> s) & 255)));
    return Math.max(0, Math.min(255, Math.round(c * (1 + (ratio - 1) * w))));
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Farmland past the town is drawn this opaque (0..255): the map's own ground shows through, so it sits in the land. */
const FARM_ALPHA = 185;

export function townImage(t: TileTown, maxPx = 2048, minF = 1, land?: number, clearAt?: (x: number, y: number) => boolean): TownImage | null {
  if (!Number.isFinite(t.k) || !Number.isFinite(t.fields)) return null;
  // The farmland reaches at most two map tiles past the town (a hamlet's plan is small, so its metres per tile are
  // few: its fields would otherwise spread over many map tiles).
  const reach = Math.ceil(Math.min(t.fields, t.radius + 2 * t.k) + 24);
  const F0 = reach - 24;
  const x0 = Math.max(t.x0, -reach), y0 = Math.max(t.y0, -reach), x1 = Math.min(t.x1, reach), y1 = Math.min(t.y1, reach);
  if ((x1 - x0) * (y1 - y0) > TOWN_IMAGE_TILES) return null;
  const f = Math.max(minF, Math.ceil(Math.max(x1 - x0, y1 - y0) / maxPx));
  const w = Math.ceil((x1 - x0) / f), h = Math.ceil((y1 - y0) / f);
  const sum = new Float64Array(w * h * 4);
  const R0 = t.radius;
  // Grass and water are the map's own (the town's water is the map's subcells), so its meadows, rivers and shores run on
  // unbroken. Past the town, the farmed furlongs show whole (their tracks and hedges too), up to the reach.
  const alpha = (g: number, x: number, y: number) => {
    if (g === T.WATER || g === T.GRASS) return 0;
    const farm = g === T.FIELD || g === T.FIELD2 || g === T.FALLOW || g === T.HEDGE || g === T.TRACK;
    if (x * x + y * y <= (R0 + 40) ** 2) return farm ? FARM_ALPHA : 255;
    // Out of town, nothing is drawn on the map's river tiles (the map shows a river as whole tiles from afar).
    if (clearAt?.(x, y)) return 0;
    const f = farmedAt(t, x, y);
    return f.farmed && f.d <= F0 ? FARM_ALPHA : 0;
  };
  const C = 256;
  const buf = new Uint8ClampedArray(C * C * 4);
  for (let cy = y0; cy < y1; cy += C) for (let cx = x0; cx < x1; cx += C) {
    const R = tileWindow(t, cx, cy, Math.min(x1, cx + C), Math.min(y1, cy + C));
    paintRaster(R, buf, t.style, alpha);
    for (let j = 0; j < R.h; j++) {
      const oy = Math.floor((cy + j - y0) / f) * w;
      for (let i = 0; i < R.w; i++) {
        const s = (j * R.w + i) * 4, a = buf[s + 3]!;
        if (land !== undefined && a && R.b[j * R.w + i]! < 0) {
          const c = tintGround((buf[s]! << 16) | (buf[s + 1]! << 8) | buf[s + 2]!, R.g[j * R.w + i]!, land);
          buf[s] = c >> 16;
          buf[s + 1] = (c >> 8) & 255;
          buf[s + 2] = c & 255;
        }
        const o = (oy + Math.floor((cx + i - x0) / f)) * 4;
        // Weighted by alpha, so see-through tiles do not grey the colour.
        sum[o] = sum[o]! + buf[s]! * a;
        sum[o + 1] = sum[o + 1]! + buf[s + 1]! * a;
        sum[o + 2] = sum[o + 2]! + buf[s + 2]! * a;
        sum[o + 3] = sum[o + 3]! + a;
      }
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  const n = f * f;
  for (let p = 0; p < w * h; p++) {
    const a = sum[p * 4 + 3]!;
    if (!a) continue;
    data[p * 4] = sum[p * 4]! / a;
    data[p * 4 + 1] = sum[p * 4 + 1]! / a;
    data[p * 4 + 2] = sum[p * 4 + 2]! / a;
    data[p * 4 + 3] = a / n;
  }
  return { x0, y0, f, w, h, data };
}
