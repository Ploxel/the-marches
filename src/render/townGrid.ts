// Towns on the subcell grid (v0.2). A town plan (townPlan.ts) is laid onto
// the world's subcells (sim/world/subcells.ts, 32 per tile): main roads first,
// then every building claims the dry subcells whose centres fall inside its
// lot, in reveal order. The result is an occupancy grid — which building,
// road or nothing stands on each subcell — that the renderer draws as runs of
// cells and that a tactical battle can later path, collide and burn on.
// Integer cells, no overlaps, nothing on the water.
import { SUB } from "../sim/world/subcells";
import { pointInConvex, type TownPlan } from "./townPlan";

export const ROAD_CELL = -2;
export const EMPTY_CELL = -1;

export interface TownRaster {
  /** Global subcell coordinates of the grid's top-left corner, and its size. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Per subcell: building index (>= 0), ROAD_CELL or EMPTY_CELL. */
  cells: Int32Array;
  /** Per building: its subcells as flat [sx, sy, …] (global), possibly empty. */
  building: Int32Array[];
}

/** Subcells (global) whose centres lie inside a convex polygon (tiles), and that pass `ok`. */
export function polyCells(poly: number[], ok: (sx: number, sy: number) => boolean): number[] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < poly.length; k += 2) {
    minX = Math.min(minX, poly[k]!);
    maxX = Math.max(maxX, poly[k]!);
    minY = Math.min(minY, poly[k + 1]!);
    maxY = Math.max(maxY, poly[k + 1]!);
  }
  const out: number[] = [];
  for (let sy = Math.floor(minY * SUB); sy <= Math.ceil(maxY * SUB); sy++) {
    for (let sx = Math.floor(minX * SUB); sx <= Math.ceil(maxX * SUB); sx++) {
      if (pointInConvex(poly, (sx + 0.5) / SUB, (sy + 0.5) / SUB) && ok(sx, sy)) out.push(sx, sy);
    }
  }
  return out;
}

/** Subcells along a segment (tiles), `width` subcells thick, stepping through cell sides. */
export function lineCells(ax: number, ay: number, bx: number, by: number, width: number): number[] {
  const out: number[] = [];
  let x = Math.floor(ax * SUB), y = Math.floor(ay * SUB);
  const ex = Math.floor(bx * SUB), ey = Math.floor(by * SUB);
  const steps = Math.max(Math.abs(ex - x), Math.abs(ey - y)) * 2 + 1;
  const half = Math.floor((width - 1) / 2);
  const put = (cx: number, cy: number) => {
    for (let dy = -half; dy < width - half; dy++) for (let dx = -half; dx < width - half; dx++) out.push(cx + dx, cy + dy);
  };
  put(x, y);
  for (let s = 1; s <= steps; s++) {
    const nx = Math.floor((ax + ((bx - ax) * s) / steps) * SUB), ny = Math.floor((ay + ((by - ay) * s) / steps) * SUB);
    if (nx === x && ny === y) continue;
    if (nx !== x && ny !== y) put(nx, y); // 4-connected: through the side cell
    put(nx, ny);
    x = nx;
    y = ny;
  }
  return out;
}

/** Lay a plan onto the subcell grid. `isWater(sx, sy)` is the world's water at a subcell. */
export function rasterizeTown(plan: TownPlan, isWater: (sx: number, sy: number) => boolean): TownRaster {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of plan.buildings) {
    for (let k = 0; k < b.poly.length; k += 2) {
      minX = Math.min(minX, b.poly[k]!);
      maxX = Math.max(maxX, b.poly[k]!);
      minY = Math.min(minY, b.poly[k + 1]!);
      maxY = Math.max(maxY, b.poly[k + 1]!);
    }
  }
  if (!plan.buildings.length) minX = maxX = plan.x, minY = maxY = plan.y;
  const x0 = Math.floor(minX * SUB) - 2, y0 = Math.floor(minY * SUB) - 2;
  const w = Math.ceil(maxX * SUB) + 3 - x0, h = Math.ceil(maxY * SUB) + 3 - y0;
  const cells = new Int32Array(w * h).fill(EMPTY_CELL);
  const at = (sx: number, sy: number) => (sx < x0 || sy < y0 || sx >= x0 + w || sy >= y0 + h ? -1 : (sy - y0) * w + (sx - x0));
  // Main roads keep their cells: buildings stand beside them, not on them.
  for (const rd of plan.roads) {
    for (let k = 0; k + 3 < rd.pts.length; k += 2) {
      const c = lineCells(rd.pts[k]!, rd.pts[k + 1]!, rd.pts[k + 2]!, rd.pts[k + 3]!, rd.minor ? 1 : 2);
      for (let q = 0; q < c.length; q += 2) {
        const i = at(c[q]!, c[q + 1]!);
        if (i >= 0) cells[i] = ROAD_CELL;
      }
    }
  }
  const building: Int32Array[] = plan.buildings.map((b, bi) => {
    const free = (sx: number, sy: number) => {
      const i = at(sx, sy);
      return i >= 0 && cells[i] === EMPTY_CELL && !isWater(sx, sy);
    };
    let mine = polyCells(b.poly, free);
    // A lot smaller than a subcell still gets the one under its centre, if free.
    if (!mine.length) {
      const sx = Math.floor(b.x * SUB), sy = Math.floor(b.y * SUB);
      if (free(sx, sy)) mine = [sx, sy];
    }
    for (let q = 0; q < mine.length; q += 2) cells[at(mine[q]!, mine[q + 1]!)] = bi;
    return Int32Array.from(mine);
  });
  return { x0, y0, w, h, cells, building };
}

/** Group subcells (flat [sx, sy, …]) into horizontal runs: flat [sy, sxFrom, sxTo(exclusive), …]. */
export function toRuns(c: ArrayLike<number>): number[] {
  const rows = new Map<number, number[]>();
  for (let q = 0; q < c.length; q += 2) {
    const list = rows.get(c[q + 1]!);
    if (list) list.push(c[q]!);
    else rows.set(c[q + 1]!, [c[q]!]);
  }
  const out: number[] = [];
  for (const [sy, xs] of rows) {
    xs.sort((a, b) => a - b);
    let start = xs[0]!, prev = xs[0]!;
    for (let k = 1; k <= xs.length; k++) {
      const x = xs[k];
      if (x !== undefined && x === prev) continue; // duplicate cell
      if (x !== undefined && x === prev + 1) {
        prev = x;
        continue;
      }
      out.push(sy, start, prev + 1);
      if (x !== undefined) start = prev = x;
    }
  }
  return out;
}
