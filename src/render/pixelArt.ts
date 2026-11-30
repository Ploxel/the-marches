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
  A: "#c8443a", // awning red
  c: "#efe6d2", // awning / canvas light
  e: "#2e2a26", // iron
  x: "#ff9a3c", // forge glow
  h: "#6b5a3e", // dark wood
  v: "#5f86a6", // vat water
  V: "#8a6a3a", // tanning liquor
  p: "#a8763e", // thatch light
  P: "#7f5a2e", // thatch shade
  K: "#b9573a", // kiln brick
  L: "#3f6f95", // water
  l: "#6f9cc0", // water light
  m: "#5d7f45", // garden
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
  // v0.2 living towns: trades and street furniture.
  // Shop: brown roof over a striped awning.
  shop: [
    "..bBBBBBBb..",
    ".bBBBBBBBBb.",
    "bbbbbbbbbbbb",
    ".wwwwwwwwww.",
    "AcAcAcAcAcAc",
    ".wdwwdwwwdw.",
    ".WWWWWWWWWW.",
  ],
  // Tavern: long hall with a hanging sign.
  tavern: [
    "...qRRRRRRRRRq..",
    "..qRRRRRRRRRRRq.",
    ".qRRRRRRRRRRRRRq",
    "qrrrrrrrrrrrrrrq",
    ".wwwwwwwwwwwwww.",
    ".wdwwdwwdwwdwwwh",
    ".wwwwwwddwwwwwyy",
    ".WWWWWWddWWWWWyy",
  ],
  // Smithy: slate roof, chimney, glowing forge, anvil outside.
  smithy: [
    "........kk..",
    "..gGGGGGkkg.",
    ".gGGGGGGGGGg",
    "gggggggggggg",
    ".SSSSSSSSSS.",
    ".SdxxdSSSdS.",
    ".SSxxSSSSSS.",
    ".ee.........",
  ],
  // Tannery: open vats by a shed.
  tannery: [
    "..hhhhhh...",
    ".hBBBBBBh..",
    ".WWWWWWWW..",
    "hhh.hhh.hhh",
    "hVh.hvh.hVh",
    "hhh.hhh.hhh",
  ],
  // Chapel: small, with a bell gable.
  chapel: [
    "...k....",
    "..sGs...",
    ".gGGGg..",
    "gGGGGGg.",
    "ggggggg.",
    ".sssss..",
    ".sdsds..",
    ".SSSSS..",
  ],
  // Watch tower at the town's entrances.
  tower: [
    "s.s.s.",
    "ssssss",
    ".sdss.",
    ".ssss.",
    ".sSss.",
    ".ssds.",
    ".SSSS.",
  ],
  // Market stall.
  stall: [
    "AcAcAc",
    "AcAcAc",
    "h....h",
    "hyyVyh",
  ],
  // Village well.
  well: [
    ".hhhh.",
    ".h..h.",
    "ssvvss",
    "SSSSSS",
  ],
  // Brewery: barn with a malt-kiln vent and barrels.
  brewery: [
    "......kk......",
    "..bBBBBkkBBb..",
    ".bBBBBBBBBBBb.",
    "bbbbbbbbbbbbbb",
    ".wwwwwwwwwwww.",
    ".wdwwwddwwwdw.",
    ".WWWWWddWWWWW.",
    "hh.hh.........",
  ],
  // Potter's kiln: a brick dome beside a little shed.
  kiln: [
    "..kk......",
    ".KKKK.qRq.",
    "KKKKKKRRRq",
    "KKxxKKwwww",
    "KKxxKKwdww",
    "SSSSSSWWWW",
  ],
  // Pier: planks out over the water with a moored boat.
  pier: [
    "LlLlLlLlLl",
    "hhhhhhhhll",
    "hPPPPPPhLl",
    "hhhhhhhhll",
    "LlLnnnLlLl",
    "lLbbbbblLl",
  ],
  // College: a long stone hall with a tower.
  college: [
    "..........k.....",
    ".........sGs....",
    "..gGGGGGGsssGGg.",
    ".gGGGGGGGsdsGGGg",
    "gggggggggssssggg",
    ".ssssssssssssss.",
    ".sdsdsdsdsdsdsd.",
    ".SSSSSSSddSSSSS.",
  ],
  // Water mill: a cottage with its wheel in the stream.
  watermill: [
    "..qRRRRq...",
    ".qRRRRRRq..",
    "qrrrrrrrrq.",
    ".wwwwwwwwhh",
    ".wdwwdwwhnh",
    ".WWWWWWWhhh",
    "LlLlLlLlLlL",
  ],
  // Hovel: low thatched shack.
  hovel: [
    "..pppp..",
    ".pPPPPp.",
    "pPPPPPPp",
    ".hhhhhh.",
    ".hdhhhh.",
  ],
  // Manor: grand stone house with a slate roof and a garden.
  manor: [
    "...gGGGGGGGGGg...",
    "..gGGGGGGGGGGGg..",
    ".gGGGGGGGGGGGGGg.",
    "ggggggggggggggggg",
    ".sssssssssssssss.",
    ".sdsdssdsdssdsds.",
    ".sssssssddsssssss",
    ".SSSSSSSddSSSSSS.",
    "mmmmmmm...mmmmmmm",
  ],
  // Ruin: roofless broken walls.
  ruin: [
    "s........s",
    "sS.....s.s",
    "ss..S..sss",
    "sSs.ss.sSs",
    "SSSSSSSSSS",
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
