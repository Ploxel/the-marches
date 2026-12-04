// Can people walk to every door of a real-scale town? (CITY-MORPHOLOGY A1.) The town is drawn onto a fine
// grid — buildings, the town wall and water block it, everything else is ground anyone may cross (streets,
// alleys, squares, courtyards, gardens, fields) — and flooded from the open country round it (the grid's edge).
// A door is reachable when the flood touches the cell it opens onto. The same grid is what NPC pathfinding
// would walk. Pure geometry: no Pixi, no DOM.
import { buildingsOf, NO_DOOR, townDry, type FineBuilding, type FineTown } from "./townFine";

export interface WalkGrid {
  /** Metres of the grid's top-left corner, and per cell. */
  x0: number;
  y0: number;
  cell: number;
  w: number;
  h: number;
  /** 0 blocked, 1 free, 2 free and reached from the edge. */
  cells: Uint8Array;
}

export interface Window {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The walk grid over `win` (default: the whole town and a margin). Builds the blocks that touch it. */
export function walkGrid(town: FineTown, cell = 0.5, win?: Window): { grid: WalkGrid; buildings: FineBuilding[] } {
  // The town, the cottages strung along its roads, and a margin.
  let R = town.radius;
  for (const b of town.landmarks) for (const p of b.parts) for (let i = 0; i < p.length; i += 2) R = Math.max(R, Math.abs(p[i]!), Math.abs(p[i + 1]!));
  R += 60;
  const wv = win ?? { x0: -R, y0: -R, x1: R, y1: R };
  const w = Math.ceil((wv.x1 - wv.x0) / cell), h = Math.ceil((wv.y1 - wv.y0) / cell);
  const cells = new Uint8Array(w * h);
  const dry = townDry(town);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cells[j * w + i] = dry(wv.x0 + (i + 0.5) * cell, wv.y0 + (j + 0.5) * cell) ? 1 : 0;
  const block = (p: number[]) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      minX = Math.min(minX, p[i]!);
      maxX = Math.max(maxX, p[i]!);
      minY = Math.min(minY, p[i + 1]!);
      maxY = Math.max(maxY, p[i + 1]!);
    }
    const i0 = Math.max(0, Math.floor((minX - wv.x0) / cell)), i1 = Math.min(w - 1, Math.floor((maxX - wv.x0) / cell));
    const j0 = Math.max(0, Math.floor((minY - wv.y0) / cell)), j1 = Math.min(h - 1, Math.floor((maxY - wv.y0) / cell));
    const n = p.length / 2;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = wv.x0 + (i + 0.5) * cell, y = wv.y0 + (j + 0.5) * cell;
      let inside = true;
      for (let a = 0; a < n && inside; a++) {
        const b = (a + 1) % n;
        if ((p[b * 2]! - p[a * 2]!) * (y - p[a * 2 + 1]!) - (p[b * 2 + 1]! - p[a * 2 + 1]!) * (x - p[a * 2]!) < 0) inside = false;
      }
      if (inside) cells[j * w + i] = 0;
    }
  };
  const buildings: FineBuilding[] = [];
  const touches = (x: number, y: number, r: number) => x + r >= wv.x0 && x - r <= wv.x1 && y + r >= wv.y0 && y - r <= wv.y1;
  for (let i = 0; i < town.blocks.length; i++) {
    const b = town.blocks[i]!;
    if (touches(b.x, b.y, b.r)) buildings.push(...buildingsOf(town, i));
  }
  for (const b of town.landmarks) if (b.parts.some((p) => touches(p[0]!, p[1]!, 80))) buildings.push(b);
  for (const b of buildings) for (const p of b.parts) block(p);
  for (const p of town.wall?.pieces ?? []) block(p);
  // Bridges carry their road over the water.
  for (const r of town.roads) if (r.bridge) for (let q = 0; q + 3 < r.pts.length; q += 2) {
    const ax = r.pts[q]!, ay = r.pts[q + 1]!, bx = r.pts[q + 2]!, by = r.pts[q + 3]!;
    const len = Math.hypot(bx - ax, by - ay), steps = Math.ceil(len / (cell / 2)), half = r.width / 2 - 0.5;
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
      for (let o = -half; o <= half; o += cell / 2) {
        const i = Math.floor((x - ((by - ay) / len) * o - wv.x0) / cell), j = Math.floor((y + ((bx - ax) / len) * o - wv.y0) / cell);
        if (i >= 0 && j >= 0 && i < w && j < h && cells[j * w + i] === 0) cells[j * w + i] = 1;
      }
    }
  }
  // Flood from the grid's edge (the open country, or for a window, the rest of the town).
  const queue = new Int32Array(w * h);
  let qn = 0;
  const seed = (c: number) => {
    if (cells[c] === 1) {
      cells[c] = 2;
      queue[qn++] = c;
    }
  };
  for (let i = 0; i < w; i++) seed(i), seed((h - 1) * w + i);
  for (let j = 0; j < h; j++) seed(j * w), seed(j * w + w - 1);
  for (let q = 0; q < qn; q++) {
    const c = queue[q]!, i = c % w;
    if (i > 0) seed(c - 1);
    if (i < w - 1) seed(c + 1);
    if (c >= w) seed(c - w);
    if (c < w * (h - 1)) seed(c + w);
  }
  return { grid: { x0: wv.x0, y0: wv.y0, cell, w, h, cells }, buildings };
}

/** Is the door of `b` on ground reached from outside? (Its cell or one next to it.) */
export function doorReached(g: WalkGrid, b: FineBuilding): boolean {
  if (!b.door) return false;
  const i = Math.floor((b.door[0]! - g.x0) / g.cell), j = Math.floor((b.door[1]! - g.y0) / g.cell);
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const a = i + di, c = j + dj;
    if (a >= 0 && c >= 0 && a < g.w && c < g.h && g.cells[c * g.w + a] === 2) return true;
  }
  return false;
}

/** Doors that cannot be walked to, among the buildings wholly inside the window (margin `inset` metres). */
export function accessReport(town: FineTown, cell = 0.5, win?: Window, inset = 0): { total: number; unreached: FineBuilding[] } {
  const { grid, buildings } = walkGrid(town, cell, win);
  const unreached: FineBuilding[] = [];
  let total = 0;
  for (const b of buildings) {
    if (NO_DOOR.has(b.kind)) continue;
    if (win && !b.parts.every((p) => p.every((v, k) => (k % 2 ? v >= win.y0 + inset && v <= win.y1 - inset : v >= win.x0 + inset && v <= win.x1 - inset)))) continue;
    total++;
    if (!doorReached(grid, b)) unreached.push(b);
  }
  return { total, unreached };
}
