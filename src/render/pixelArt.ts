// Our own small pixel-art sprite kit (Phase 01.36), drawn from character
// grids at runtime into canvases and scaled with nearest-neighbour so the
// pixels stay crisp. Forests only since v0.2: towns are drawn top-down as
// plain shapes (markers.ts).
// Each grid row is one pixel row; '.' is transparent.
import { Texture } from "pixi.js";

const PALETTE: Record<string, string> = {
  t: "#5f7d3c", // tree light
  T: "#43602b", // tree mid
  u: "#2f4720", // tree dark
  n: "#5b3f28", // trunk
};

const SPRITES = {
  tree: [
    "..TTt..",
    ".TTttt.",
    "uTTTtt.",
    "uuTTTT.",
    ".uuTT..",
    "...n...",
  ],
  treeSmall: [
    ".Tt.",
    "uTTt",
    ".uT.",
    "..n.",
  ],
  pine: [
    "...T...",
    "..TTt..",
    ".uTTtt.",
    "..TTt..",
    ".uTTTt.",
    "uuTTTtt",
    "...n...",
  ],
} as const;

export type SpriteName = keyof typeof SPRITES;

const cache = new Map<SpriteName, Texture>();

/** Crisp nearest-neighbour texture for a named sprite (1 texel per art pixel). */
export function spriteTexture(name: SpriteName): Texture {
  const hit = cache.get(name);
  if (hit) return hit;
  const rows = SPRITES[name];
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === "." || !PALETTE[ch]) continue;
      ctx.fillStyle = PALETTE[ch]!;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  cache.set(name, tex);
  return tex;
}

/** Art pixel size of a sprite, for placing and scaling. */
export function spriteSize(name: SpriteName): { w: number; h: number } {
  const rows = SPRITES[name];
  return { w: Math.max(...rows.map((r) => r.length)), h: rows.length };
}
