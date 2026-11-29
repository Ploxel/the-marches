// Our own small pixel-art sprite kit (Phase 01.36), drawn from character
// grids at runtime into canvases and scaled with nearest-neighbour so the
// pixels stay crisp — a simple, readable style for towns and forests.
// Each grid row is one pixel row; '.' is transparent.
import { Texture } from "pixi.js";

const PALETTE: Record<string, string> = {
  R: "#c2553b", // roof light
  r: "#9e3f2b", // roof shade
  q: "#7c2f22", // roof edge
  B: "#b5683f", // brown roof light
  b: "#8d4f2f", // brown roof shade
  G: "#8b8f96", // slate roof light
  g: "#6a6e75", // slate roof shade
  w: "#efe2c4", // plaster wall
  W: "#d8c7a2", // wall shade
  d: "#5a4330", // door / window / timber
  s: "#bdb3a2", // stone light
  S: "#968c7d", // stone shade
  k: "#3a3229", // dark outline
  t: "#5f7d3c", // tree light
  T: "#43602b", // tree mid
  u: "#2f4720", // tree dark
  n: "#5b3f28", // trunk
  o: "#00000044", // soft shadow
  f: "#d9cfb8", // sail cloth
  y: "#e2b04a", // banner / gold
};

const SPRITES = {
  // Gabled house, ridge running left–right.
  house: [
    "..qRRRRRRq..",
    ".qRRRRRRRRq.",
    "qRRRRRRRRRRq",
    "qrrrrrrrrrrq",
    ".wwwwwwwwww.",
    ".wdwwwdwwdw.",
    ".WWWWWWWWWW.",
  ],
  houseBrown: [
    "..bBBBBBBb..",
    ".bBBBBBBBBb.",
    "bBBBBBBBBBBb",
    "bbbbbbbbbbbb",
    ".wwwwwwwwww.",
    ".wdwwdwwwdw.",
    ".WWWWWWWWWW.",
  ],
  // Small cottage.
  cottage: [
    ".qRRRRq.",
    "qRRRRRRq",
    "qrrrrrrq",
    ".wwwwww.",
    ".wdwwdw.",
    ".WWWWWW.",
  ],
  // Stone town house with slate roof.
  stone: [
    "..gGGGGGGGGg..",
    ".gGGGGGGGGGGg.",
    "gGGGGGGGGGGGGg",
    "gggggggggggggg",
    ".ssssssssssss.",
    ".sdssdssdssds.",
    ".ssssssssssss.",
    ".SSSSSSSSSSSS.",
  ],
  church: [
    "......kk......",
    ".....kGGk.....",
    ".....GggG.....",
    ".....ssss.....",
    "..gGGsdssGGg..",
    ".gGGGssssGGGg.",
    "gggggssssggggg",
    ".sssssssssss..",
    ".sdsssdsssds..",
    ".SSSSSSSSSSS..",
  ],
  keep: [
    "s.s.s.s.s.",
    "ssssssssss",
    "sSssssssSs",
    "ssssddssss",
    "sSssssssSs",
    "ssssddssss",
    "ssssssssss",
    "SSSSSSSSSS",
  ],
  hall: [
    "...qRRRRRRRRq...",
    "..qRRRRRRRRRRq..",
    ".qRRRRRRRRRRRRq.",
    "qrrrrrrrrrrrrrrq",
    ".wwwwwwwwwwwwww.",
    ".wdwwdwwddwwdww.",
    ".wwwwwwwddwwwww.",
    ".WWWWWWWWWWWWWW.",
  ],
  windmill: [
    "f.......f",
    ".f.....f.",
    "..f...f..",
    "...fnf...",
    "....n....",
    "...fnf...",
    "..fBBBf..",
    ".f.bBb.f.",
    "f..wdw..f",
    "...WWW...",
  ],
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
