// Subcells (v0.2): every map tile (4 km) is split into a fixed SUB × SUB grid
// (125 m at 32). Nothing is stored for the whole world: a tile's subcells are
// derived on demand from the tile itself, so the grid costs nothing until a
// town, a river bank or (later) a tactical battle needs it.
//
// Rivers are tiles: a river tile is a river in the macro view, and inside it
// the water is a strip of subcells running from the tile's centre to the
// sides where the river continues (or meets the sea). Each crossing point on
// a shared side is fixed by that side alone, so strips join up exactly across
// tiles. Integer coordinates throughout: deterministic, no float drift.
import type { World, WorldTiles } from "./world";

/** Subcells per tile side. */
export const SUB = 32;

/** Chaikin corner-cutting: smoother river courses through the cell centres. */
function smoothLine(pts: number[], passes: number): number[] {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    if (p.length < 6) return p;
    const out = [p[0]!, p[1]!];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!, ay = p[i + 1]!, bx = p[i + 2]!, by = p[i + 3]!;
      out.push(ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25, ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75);
    }
    out.push(p[p.length - 2]!, p[p.length - 1]!);
    p = out;
  }
  return p;
}

/** River size class (1 small .. 3 great) from Azgaar discharge. */
export const riverClass = (discharge: number) => (discharge >= 600 ? 3 : discharge >= 120 ? 2 : 1);

/**
 * Rivers as tiles: each Azgaar river course (through its cells' centres,
 * smoothed) becomes a path one tile wide, stepping only through tile sides.
 * The value is the river's size class; sea and lake tiles are left alone.
 */
/** Side bits of a river tile's links: where its course crosses into the next tile. */
export const LINK_W = 1, LINK_E = 2, LINK_N = 4, LINK_S = 8;

export function rasterizeRivers(world: Pick<World, "width" | "height" | "water" | "rivers" | "cx" | "cy">, cell: Uint16Array): { river: Uint8Array; links: Uint8Array } {
  const W = world.width, H = world.height;
  const out = new Uint8Array(W * H);
  const links = new Uint8Array(W * H);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  /** Join two side-adjacent tiles along the course (both ends remember it). */
  const link = (ax: number, ay: number, bx: number, by: number) => {
    if (!inside(ax, ay) || !inside(bx, by)) return;
    const a = ay * W + ax, b = by * W + bx;
    if (bx > ax) { links[a]! |= LINK_E; links[b]! |= LINK_W; }
    else if (bx < ax) { links[a]! |= LINK_W; links[b]! |= LINK_E; }
    else if (by > ay) { links[a]! |= LINK_S; links[b]! |= LINK_N; }
    else if (by < ay) { links[a]! |= LINK_N; links[b]! |= LINK_S; }
  };
  for (const r of world.rivers) {
    if (r.cells.length < 2) continue;
    const pts: number[] = [];
    for (const c of r.cells) pts.push(world.cx[c]!, world.cy[c]!);
    const line = smoothLine(pts, 2);
    const cls = riverClass(r.discharge);
    let tx = Math.floor(line[0]!), ty = Math.floor(line[1]!);
    const mark = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      if (!world.water[cell[i]!]) out[i] = Math.max(out[i]!, cls);
    };
    mark(tx, ty);
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2]!, ay = line[k - 1]!, bx = line[k]!, by = line[k + 1]!;
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 4) + 1;
      for (let s = 1; s <= steps; s++) {
        const x = Math.floor(ax + ((bx - ax) * s) / steps), y = Math.floor(ay + ((by - ay) * s) / steps);
        if (x === tx && y === ty) continue;
        // A diagonal step goes through a side tile first.
        if (x !== tx && y !== ty) {
          mark(x, ty);
          link(tx, ty, x, ty);
          tx = x;
        }
        mark(x, y);
        link(tx, ty, x, y);
        tx = x;
        ty = y;
      }
    }
  }
  return { river: out, links };
}

// ---------- water depth (v0.2): shallow can be waded, deep cannot ----------

export const DEPTH_NONE = 0, DEPTH_SHALLOW = 1, DEPTH_MEDIUM = 2, DEPTH_DEEP = 3;

/**
 * Water depth per tile (v0.3 rework). Azgaar's sea heights come per Voronoi
 * cell, and its open-ocean cells are large, so reading them directly gave
 * triangles and wedges of shallow and deep water. Depth now grows with the
 * distance to the nearest shore (shelves around every coast and island),
 * nudged by a heavily blurred Azgaar height (so its real shallows and trenches
 * still show, without their facets) and by smooth noise, so bands wander the
 * way real ones do. Lakes shelve faster. `shade` (0..255) is the continuous
 * depth for the map colours; `depth` its class for the movement rules.
 * Rivers keep their size class. Land is 0. Built once per world.
 */
export function waterDepth(world: Pick<World, "width" | "height" | "water" | "lake">, cell: Uint16Array, height: Uint8Array, river: Uint8Array): { depth: Uint8Array; shade: Uint8Array } {
  const W = world.width, H = world.height, n = W * H;
  const wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) wet[i] = world.water[cell[i]!] ? 1 : 0;
  // Chamfer distance to land (3-4 metric, in tenths of a tile... /3 per step).
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = wet[i] ? 1e9 : 0;
  const relax = (i: number, j: number, c: number) => {
    if (dist[j]! + c < dist[i]!) dist[i] = dist[j]! + c;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!wet[i]) continue;
    if (x > 0) relax(i, i - 1, 1);
    if (y > 0) {
      relax(i, i - W, 1);
      if (x > 0) relax(i, i - W - 1, 1.414);
      if (x < W - 1) relax(i, i - W + 1, 1.414);
    }
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (!wet[i]) continue;
    if (x < W - 1) relax(i, i + 1, 1);
    if (y < H - 1) {
      relax(i, i + W, 1);
      if (x < W - 1) relax(i, i + W + 1, 1.414);
      if (x > 0) relax(i, i + W - 1, 1.414);
    }
  }
  // Azgaar's water height (0..20, 20 = sea level), blurred wide enough to lose the cell facets.
  let hb = new Float32Array(n);
  for (let i = 0; i < n; i++) hb[i] = wet[i] ? Math.min(20, height[i]! / 2.5) : 20;
  const R = 7;
  for (let pass = 0; pass < 3; pass++) {
    const tmp = new Float32Array(n);
    for (let y = 0; y < H; y++) {
      let sum = 0;
      const row = y * W;
      for (let x = -R; x <= R; x++) sum += hb[row + Math.min(W - 1, Math.max(0, x))]!;
      for (let x = 0; x < W; x++) {
        tmp[row + x] = sum / (2 * R + 1);
        sum += hb[row + Math.min(W - 1, x + R + 1)]! - hb[row + Math.max(0, x - R)]!;
      }
    }
    const out = new Float32Array(n);
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (let y = -R; y <= R; y++) sum += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]!;
      for (let y = 0; y < H; y++) {
        out[y * W + x] = sum / (2 * R + 1);
        sum += tmp[Math.min(H - 1, y + R + 1) * W + x]! - tmp[Math.max(0, y - R) * W + x]!;
      }
    }
    hb = out;
  }
  const depth = new Uint8Array(n);
  const shade = new Uint8Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!wet[i]) {
      if (river[i]) {
        depth[i] = Math.min(DEPTH_DEEP, river[i]!);
        shade[i] = depth[i]! * 70;
      }
      continue;
    }
    const lake = !!world.lake[cell[i]!];
    const d = dist[i]!;
    const shelf = 1 - Math.exp(-d / (lake ? 2.5 : 7)); // 0 at the shore, → 1 far out
    const floor = 1 - hb[i]! / 20; // Azgaar: 0 at sea level, 1 deepest
    const wander = (valueNoise(x / 28, y / 28) - 0.5) * 0.22 + (valueNoise(x / 9 + 50, y / 9 + 50) - 0.5) * 0.1;
    let v = lake ? shelf * 0.85 + wander * 0.5 : shelf * 0.62 + floor * 0.38 + wander;
    if (d <= 1.01) v = Math.min(v, 0.2); // the water touching the shore is always shallow
    v = Math.max(0, Math.min(1, v));
    shade[i] = Math.round(v * 255);
    depth[i] = v < 0.3 ? DEPTH_SHALLOW : v < 0.58 ? DEPTH_MEDIUM : DEPTH_DEEP;
  }
  return { depth, shade };
}

/** Smooth value noise in 0..1 (bilinear over a hashed lattice, smoothstep). */
export function valueNoise(x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a: number, b: number) => hash2(a, b) / 4294967296;
  const top = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * sx;
  const bot = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * sx;
  return top + (bot - top) * sy;
}

/** A stable small integer from a pair of ints. */
export function hash2(a: number, b: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Water subcells across the river: wider rivers, wider strips (in subcells). */
const stripWidth = (cls: number) => (cls >= 3 ? 8 : cls === 2 ? 5 : 3);

export class SubGrid {
  private masks = new Map<number, Uint8Array>();

  constructor(private world: Pick<World, "width" | "height" | "water">, private tiles: WorldTiles) {}

  /** Sea or lake tile. */
  isWaterTile(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return true;
    return !!this.world.water[this.tiles.cell[ty * this.world.width + tx]!];
  }

  isRiverTile(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return false;
    return this.tiles.river[ty * this.world.width + tx]! > 0;
  }

  /**
   * Where the river crosses the side between a tile and its neighbour, as a
   * subcell offset along that side (shared by both tiles). `vertical` sides
   * run north–south (between x-neighbours).
   */
  private crossing(tx: number, ty: number, vertical: boolean): number {
    const h = hash2(vertical ? tx * 2 + 1 : tx * 2, ty * 2 + (vertical ? 0 : 1));
    return Math.floor(SUB / 2) + ((h % 11) - 5); // centre ± 5 subcells: a gentle meander
  }

  /** The river's water strip inside a river tile (1 = water), or null if the tile has no river. */
  riverMask(tx: number, ty: number): Uint8Array | null {
    if (!this.isRiverTile(tx, ty) || this.isWaterTile(tx, ty)) return null;
    const key = ty * this.world.width + tx;
    const hit = this.masks.get(key);
    if (hit) return hit;
    const width = stripWidth(this.tiles.river[key]!);
    // Points the strip runs through, in subcell units inside the tile.
    const h = hash2(tx, ty);
    const cx = SUB / 2 + ((h % 7) - 3);
    const cy = SUB / 2 + (((h >>> 8) % 7) - 3);
    const ends: [number, number][] = [];
    // Each shared side: where the river crosses it and how wide it is there (the narrower tile's width).
    const sides: { col?: number; row?: number; at: number; r: number }[] = [];
    // Only the sides the course really crosses (never every river neighbour: no lattices).
    const lk = this.tiles.riverLinks[key]!;
    const flows = (x: number, y: number) => {
      const bit = x < tx ? LINK_W : x > tx ? LINK_E : y < ty ? LINK_N : LINK_S;
      return (lk & bit) !== 0 && (this.isRiverTile(x, y) || this.isWaterTile(x, y));
    };
    const sideR = (x: number, y: number) => stripWidth(this.isRiverTile(x, y) ? Math.min(this.tiles.river[key]!, this.tiles.river[y * this.world.width + x]!) : this.tiles.river[key]!) / 2;
    if (flows(tx - 1, ty)) {
      const at = this.crossing(tx - 1, ty, true);
      ends.push([0, at]);
      sides.push({ col: 0, at, r: sideR(tx - 1, ty) });
    }
    if (flows(tx + 1, ty)) {
      const at = this.crossing(tx, ty, true);
      ends.push([SUB, at]);
      sides.push({ col: SUB - 1, at, r: sideR(tx + 1, ty) });
    }
    if (flows(tx, ty - 1)) {
      const at = this.crossing(tx, ty - 1, false);
      ends.push([at, 0]);
      sides.push({ row: 0, at, r: sideR(tx, ty - 1) });
    }
    if (flows(tx, ty + 1)) {
      const at = this.crossing(tx, ty, false);
      ends.push([at, SUB]);
      sides.push({ row: SUB - 1, at, r: sideR(tx, ty + 1) });
    }
    const mask = new Uint8Array(SUB * SUB);
    const r = width / 2;
    for (let sy = 0; sy < SUB; sy++) {
      for (let sx = 0; sx < SUB; sx++) {
        const px = sx + 0.5, py = sy + 0.5;
        let near = Math.hypot(px - cx, py - cy) <= r; // a pool where the river starts or ends
        for (const [ex, ey] of ends) {
          if (near) break;
          const dx = ex - cx, dy = ey - cy;
          const t = Math.max(0, Math.min(1, ((px - cx) * dx + (py - cy) * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(px - cx - t * dx, py - cy - t * dy) <= r) near = true;
        }
        if (near) mask[sy * SUB + sx] = 1;
      }
    }
    // On a shared side the water is exactly the band around the crossing, so neighbours match.
    for (const side of sides) {
      for (let k = 0; k < SUB; k++) {
        const sx = side.col ?? k, sy = side.row ?? k;
        mask[sy * SUB + sx] = Math.abs(k + 0.5 - side.at) <= side.r ? 1 : 0;
      }
    }
    this.masks.set(key, mask);
    return mask;
  }

  /** Water at a subcell (global subcell coordinates): sea, lake or the river strip. */
  isWaterSub(sx: number, sy: number): boolean {
    const tx = Math.floor(sx / SUB), ty = Math.floor(sy / SUB);
    if (this.isWaterTile(tx, ty)) return true;
    const mask = this.riverMask(tx, ty);
    return !!mask && mask[(sy - ty * SUB) * SUB + (sx - tx * SUB)] === 1;
  }

  /** Water at a map point (tiles). */
  isWaterAt(x: number, y: number): boolean {
    return this.isWaterSub(Math.floor(x * SUB), Math.floor(y * SUB));
  }

  /** A river tile within `radius` tiles of a point. */
  riverNear(x: number, y: number, radius = 1): boolean {
    const tx = Math.floor(x), ty = Math.floor(y);
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) if (this.isRiverTile(tx + dx, ty + dy)) return true;
    return false;
  }
}
