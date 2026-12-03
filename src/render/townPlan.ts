// Town plans (v0.2, living towns — top-down rewrite). Our own implementation of
// the well-known "Voronoi wards" approach to medieval towns:
//
//  1. Seed points on a spiral around the centre; their Voronoi cells are the
//     town's patches (wards). Streets run along the patch edges.
//  2. Main roads leave the market square along patch edges toward the
//     neighbouring places and run on into the country.
//  3. Patches get a ward by location: market square, keep, cathedral,
//     merchants and patricians near the centre, one craft quarter per guild
//     along the main roads, watch by the roads out, slums on the edge.
//  4. Each patch is shrunk by the width of its streets into a city block, and
//     blocks are cut into building lots by repeatedly splitting along their
//     longest side — small and wall-to-wall in the core, looser outside.
//  5. Every building has a reveal key: the town grows patch by patch from the
//     square, along the main roads first; in the outskirts, along the roads.
//     A bigger population reveals more buildings; nothing ever moves.
//
// Everything is fixed by the seed and the inputs (which come from the fixed
// geography), so a town always regenerates identically. Pure geometry: no
// Pixi, testable in node. Map units are tiles.
//
// v0.7 town designs (sim/world/townDesign.ts): a hand-shaped design steers the same
// generator — locked wards are kept exactly and the generated patches are cut
// around them, landmarks force a ward, designed roads and walls replace the
// generated ones, and the built area follows the design's cells. Without any of
// these inputs the plan is exactly the one earlier versions made.
import { Delaunay } from "d3-delaunay";
import type { LandmarkDesign, LayoutVariant, WardKind } from "../sim/world/townDesign";

export type { WardKind } from "../sim/world/townDesign";

/** Craft guilds that get their own quarter, in the order quarters are handed out. */
export const QUARTER_GUILDS = ["metal", "textile", "leather", "building", "brewing", "pottery"] as const;

export interface Patch {
  /** Convex polygon, flat x0,y0,x1,y1,… */
  poly: number[];
  x: number;
  y: number;
  /** Rank by distance from the centre (0 = the square). */
  order: number;
  ward: WardKind;
  /** Craft quarters: the guild that works here. */
  guild?: string;
  /** Under water (sea, lake or river): never built. */
  water: boolean;
  /** Clipped by the plan's frame: countryside only. */
  edge: boolean;
  /** v0.7: a ward kept from a design (index of the design ward). */
  locked?: number;
  /** v0.7: 0..1 (0.5 = default) — how full of buildings the ward is. */
  density?: number;
}

export interface Building {
  /** Convex polygon, flat x0,y0,x1,y1,… */
  poly: number[];
  x: number;
  y: number;
  area: number;
  /** Direction of the longest side (roof ridge). */
  rot: number;
  /** Reveal order (lower = built earlier). */
  key: number;
  patch: number;
  /** Distance from the centre (tiles). */
  d: number;
  /** Fronts a main road. */
  onRoad: boolean;
  /** Water (shore, river bank) right beside it. */
  water: boolean;
  /** The ward's one great building (keep, cathedral). */
  landmark: boolean;
}

export interface Road {
  /** Opening order of the road (0 = nearest neighbour, 1 = the way through). */
  road: number;
  /** In-town part along patch edges, from the square outward. */
  pts: number[];
  /** Straight on into the country to this point. */
  out: { x: number; y: number };
  /** v0.7: a designed lane (one subcell wide, no gate). */
  minor?: boolean;
}

export interface TownPlan {
  x: number;
  y: number;
  patches: Patch[];
  /** Sorted by reveal key. */
  buildings: Building[];
  roads: Road[];
  /** Index of the market square's patch. */
  plaza: number;
  /** v0.7: a designed wall (closed polyline, gate vertex indices) instead of the generated one. */
  wall?: { pts: number[]; gates: number[] };
  /** v0.7: a design's landmarks (keep, cathedral, docks…), for drawing and labels. */
  landmarks?: LandmarkDesign[];
}

/** v0.7: a locked ward piece (convex) from a design. */
export interface LockedWard {
  poly: number[];
  kind: WardKind;
  density?: number;
  guild?: string;
  /** Index of the design ward it came from (concave wards come in several pieces). */
  ward: number;
}

export interface PlanInput {
  seed: number;
  x: number;
  y: number;
  /** Directions (radians) and lengths (tiles) of the roads to neighbouring places. */
  roads: { a: number; len: number }[];
  /** Dry ground (no sea, lake or river). */
  isLand: (x: number, y: number) => boolean;
  /** Where a main road may run (e.g. across a river on a bridge); defaults to `isLand`. */
  isCrossable?: (x: number, y: number) => boolean;
  /** Footprint scale: patch and building sizes scale with it. */
  scale: number;
  /** Seat of a lord (castle keep beside the square) or a temple (cathedral). */
  seat?: "castle" | "temple" | "city";
  /** A farming hamlet: few patches, no quarters. */
  rural?: boolean;
  // ---- v0.7 design inputs (all optional; absent = the classic generator) ----
  /** Layout: radial (default), grid, ribbon (along the first road), compact (smaller wards). */
  variant?: LayoutVariant;
  /** The built area must reach this far from the centre (tiles): more patches. */
  reach?: number;
  /** Only patches whose centre passes this are built (the design's cells); the rest is farmland. */
  inside?: (x: number, y: number) => boolean;
  /** 0..1 for generated wards (0.5 = default). */
  density?: number;
  /** Convex pieces of locked wards: kept exactly; generated patches are cut around them. */
  locked?: LockedWard[];
  /** Points that force a ward: keep → castle, cathedral → cathedral, market → the square. */
  marks?: { kind: string; x: number; y: number }[];
  /** Designed roads: replace the generated main roads. */
  roadLines?: { pts: number[]; main: boolean }[];
}

export function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- convex polygon helpers (flat arrays) ----------

export function polyArea(p: number[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!;
  }
  return a / 2;
}

export function centroid(p: number[]): { x: number; y: number } {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) {
    x += p[i]!;
    y += p[i + 1]!;
  }
  return { x: x / n, y: y / n };
}

/** Make a polygon's signed area positive (consistent winding). */
export function ccw(p: number[]): number[] {
  if (polyArea(p) >= 0) return p;
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}

export function pointInConvex(p: number[], x: number, y: number): boolean {
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    if ((p[j]! - p[i]!) * (y - p[i + 1]!) - (p[j + 1]! - p[i + 1]!) * (x - p[i]!) < -1e-9) return false;
  }
  return true;
}

/** Shrink a convex polygon by a distance per edge (edge i runs from vertex i to i+1). Null if it vanishes. */
export function insetConvex(p: number[], dist: (edge: number) => number): number[] | null {
  const n = p.length / 2;
  const lines: { px: number; py: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2]!, ay = p[i * 2 + 1]!;
    const bx = p[((i + 1) % n) * 2]!, by = p[((i + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const dx = (bx - ax) / len, dy = (by - ay) / len;
    // Inward normal of a positive-area polygon is (-dy, dx).
    const d = dist(i);
    lines.push({ px: ax - dy * d, py: ay + dx * d, dx, dy });
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = lines[(i + n - 1) % n]!;
    const b = lines[i]!;
    const den = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / den;
    out.push(a.px + a.dx * t, a.py + a.dy * t);
  }
  if (out.length < 6 || polyArea(out) <= 1e-7 || polyArea(out) >= polyArea(p)) return null;
  // A collapsed inset flips or escapes the original: reject it.
  for (let k = 0; k < out.length; k += 2) if (!pointInConvex(p, out[k]!, out[k + 1]!)) return null;
  return out;
}

/** Split a convex polygon by the line through (px, py) with direction (dx, dy). */
export function splitConvex(p: number[], px: number, py: number, dx: number, dy: number): [number[], number[]] {
  const left: number[] = [];
  const right: number[] = [];
  const side = (x: number, y: number) => dx * (y - py) - dy * (x - px);
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const ax = p[i]!, ay = p[i + 1]!, bx = p[j]!, by = p[j + 1]!;
    const sa = side(ax, ay), sb = side(bx, by);
    if (sa >= 0) left.push(ax, ay);
    if (sa <= 0) right.push(ax, ay);
    if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) {
      const t = sa / (sa - sb);
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      left.push(x, y);
      right.push(x, y);
    }
  }
  return [left, right];
}

export function longestEdge(p: number[]): { i: number; len: number } {
  let best = { i: 0, len: -1 };
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const len = Math.hypot(p[j]! - p[i]!, p[j + 1]! - p[i + 1]!);
    if (len > best.len) best = { i, len };
  }
  return best;
}

/** Point in a simple polygon (any winding, may be concave). */
export function pointInPoly(p: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i]!, yi = p[i + 1]!, xj = p[j]!, yj = p[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function isConvex(p: number[]): boolean {
  const n = p.length / 2;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2, c = ((i + 2) % n) * 2;
    const cr = (p[b]! - p[a]!) * (p[c + 1]! - p[b + 1]!) - (p[b + 1]! - p[a + 1]!) * (p[c]! - p[b]!);
    if (Math.abs(cr) < 1e-12) continue;
    if (!sign) sign = Math.sign(cr);
    else if (Math.sign(cr) !== sign) return false;
  }
  return true;
}

/**
 * Cut a simple polygon into convex pieces (positive area): ear-clipping triangulation, then
 * diagonals removed greedily while the merged piece stays convex (Hertel–Mehlhorn).
 */
export function convexParts(poly: number[]): number[][] {
  const p = ccw(poly);
  if (p.length < 6) return [];
  if (isConvex(p)) return [p];
  const n = p.length / 2;
  const X = (i: number) => p[i * 2]!, Y = (i: number) => p[i * 2 + 1]!;
  const cross = (a: number, b: number, c: number) => (X(b) - X(a)) * (Y(c) - Y(b)) - (Y(b) - Y(a)) * (X(c) - X(b));
  const inTri = (a: number, b: number, c: number, q: number) => {
    const d1 = (X(b) - X(a)) * (Y(q) - Y(a)) - (Y(b) - Y(a)) * (X(q) - X(a));
    const d2 = (X(c) - X(b)) * (Y(q) - Y(b)) - (Y(c) - Y(b)) * (X(q) - X(b));
    const d3 = (X(a) - X(c)) * (Y(q) - Y(c)) - (Y(a) - Y(c)) * (X(q) - X(c));
    return d1 >= -1e-12 && d2 >= -1e-12 && d3 >= -1e-12;
  };
  const idx = Array.from({ length: n }, (_, i) => i);
  let parts: number[][] = [];
  for (let guard = 0; idx.length > 3 && guard < n * n; guard++) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length]!, b = idx[k]!, c = idx[(k + 1) % idx.length]!;
      if (cross(a, b, c) <= 1e-12) continue;
      if (idx.some((q) => q !== a && q !== b && q !== c && inTri(a, b, c, q))) continue;
      parts.push([a, b, c]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // degenerate input: keep what was cut
  }
  if (idx.length === 3) parts.push(idx.slice());
  // Merge neighbouring pieces across a shared diagonal while the result stays convex.
  const asFlat = (ids: number[]) => ids.flatMap((i) => [X(i), Y(i)]);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const A = parts[i]!, B = parts[j]!;
        for (let k = 0; k < A.length; k++) {
          const u = A[k]!, v = A[(k + 1) % A.length]!;
          const m = B.indexOf(v);
          if (m < 0 || B[(m + 1) % B.length] !== u) continue;
          // A: … u v …; B: … v u …  → A up to u, then B from u (after it) round to v.
          const out: number[] = [];
          for (let q = 0; q < A.length; q++) {
            const id = A[(k + 1 + q) % A.length]!; // starts at v, ends at u
            out.push(id);
          }
          for (let q = 2; q < B.length; q++) out.push(B[(m + q) % B.length]!); // after u, before v
          if (!isConvex(asFlat(out))) continue;
          parts[i] = out;
          parts.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  parts = parts.filter((q) => q.length >= 3);
  return parts.map((q) => ccw(asFlat(q))).filter((q) => polyArea(q) > 1e-9);
}

/** A convex polygon minus a convex one: the convex pieces left outside it. */
export function subtractConvex(p: number[], l: number[]): number[][] {
  const L = ccw(l);
  const out: number[][] = [];
  let rest = p;
  for (let i = 0; i < L.length; i += 2) {
    const j = (i + 2) % L.length;
    const ax = L[i]!, ay = L[i + 1]!;
    const [inner, outer] = splitConvex(rest, ax, ay, L[j]! - ax, L[j + 1]! - ay);
    if (outer.length >= 6 && Math.abs(polyArea(outer)) > 1e-9) out.push(ccw(outer));
    rest = inner;
    if (rest.length < 6 || Math.abs(polyArea(rest)) <= 1e-9) return out;
  }
  return out; // what is left in `rest` lies inside l
}

const bboxOf = (p: number[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < p.length; k += 2) {
    x0 = Math.min(x0, p[k]!);
    x1 = Math.max(x1, p[k]!);
    y0 = Math.min(y0, p[k + 1]!);
    y1 = Math.max(y1, p[k + 1]!);
  }
  return { x0, y0, x1, y1 };
};

/** Rough smallest width of a convex polygon: area over its longest side. */
const thinness = (p: number[]) => Math.abs(polyArea(p)) / Math.max(1e-9, longestEdge(p).len);

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/**
 * Distance to the nearest of many segments (flat [ax, ay, bx, by, …]), bucketed on a grid of
 * `cell` tiles and searched ring by ring: exactly the brute-force minimum, much faster.
 */
function nearestSegment(segs: number[], cell: number): (x: number, y: number) => number {
  if (!segs.length) return () => Infinity;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < segs.length; k += 2) {
    x0 = Math.min(x0, segs[k]!);
    x1 = Math.max(x1, segs[k]!);
    y0 = Math.min(y0, segs[k + 1]!);
    y1 = Math.max(y1, segs[k + 1]!);
  }
  const w = Math.floor((x1 - x0) / cell) + 1, h = Math.floor((y1 - y0) / cell) + 1;
  const buckets: number[][] = Array.from({ length: w * h }, () => []);
  for (let k = 0; k < segs.length; k += 4) {
    const gx0 = Math.floor((Math.min(segs[k]!, segs[k + 2]!) - x0) / cell), gx1 = Math.floor((Math.max(segs[k]!, segs[k + 2]!) - x0) / cell);
    const gy0 = Math.floor((Math.min(segs[k + 1]!, segs[k + 3]!) - y0) / cell), gy1 = Math.floor((Math.max(segs[k + 1]!, segs[k + 3]!) - y0) / cell);
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) buckets[gy * w + gx]!.push(k);
  }
  const seen = new Int32Array(segs.length / 4);
  let stamp = 0;
  return (x, y) => {
    stamp++;
    let best = Infinity;
    const qx = Math.floor((x - x0) / cell), qy = Math.floor((y - y0) / cell);
    // Rings until the nearest found is closer than anything beyond the ring can be.
    const far = Math.max(Math.abs(qx), Math.abs(qx - w), Math.abs(qy), Math.abs(qy - h)) + 1;
    for (let ring = 0; ring <= far; ring++) {
      if (best <= (ring - 1) * cell) break;
      for (let gy = qy - ring; gy <= qy + ring; gy++) {
        if (gy < 0 || gy >= h) continue;
        const edgeRow = gy === qy - ring || gy === qy + ring;
        for (let gx = qx - ring; gx <= qx + ring; gx += edgeRow || ring === 0 ? 1 : 2 * ring) {
          if (gx < 0 || gx >= w) continue;
          for (const k of buckets[gy * w + gx]!) {
            if (seen[k >> 2] === stamp) continue;
            seen[k >> 2] = stamp;
            best = Math.min(best, segDist(x, y, segs[k]!, segs[k + 1]!, segs[k + 2]!, segs[k + 3]!));
          }
        }
      }
    }
    return best;
  };
}

/** Direction of a polygon's longest side. */
function ridge(p: number[]): number {
  const le = longestEdge(p);
  const j = (le.i + 2) % p.length;
  return Math.atan2(p[j + 1]! - p[le.i + 1]!, p[j]! - p[le.i]!);
}

// ---------- the plan ----------

/** Lot sizes (tiles²) by ward, at scale 1. */
const LOT_AREA: Record<WardKind, number> = {
  market: 0, castle: 0, cathedral: 0, merchant: 0.12, patriciate: 0.2, craft: 0.1, common: 0.09, military: 0.14, slum: 0.05, farm: 0,
};

/** Town plans' scale on the map (tiles per plan unit). */
export const TOWN_SCALE = 0.5;

/** Most patches a multi-cell town cuts into lots (a one-cell town builds on 56). */
const LOT_PATCHES = 168;

export function planTown(input: PlanInput): TownPlan {
  const S = input.scale;
  const r = rng(input.seed);
  const { x: ox, y: oy } = input;
  const variant = input.variant ?? "radial";
  const P = 0.62 * S * (variant === "compact" ? 0.8 : 1); // patch spacing
  const locked = input.locked ?? [];
  const inside = input.inside;
  // Wards that can be built on; beyond them a ring of farmland wards.
  let BUILT = input.rural ? 12 : 56;
  let N = input.rural ? 30 : 120;
  if (input.reach !== undefined) {
    // v0.7: a design's cells set the extent — enough patches to reach them, plus a ring of fields.
    N = Math.max(N, Math.min(2400, Math.ceil((input.reach / P) ** 2 * 1.45)));
    if (inside) BUILT = N;
    else BUILT = Math.max(BUILT, Math.round(N * 0.47));
  }
  const grow = N / (input.rural ? 30 : 120); // quarter distances scale with the town

  // 1. Spiral seeds (golden angle), a little jittered; Voronoi cells become patches.
  const a0 = r() * Math.PI * 2;
  const pts: number[] = [ox, oy];
  if (variant === "grid") {
    // A lattice turned by a0, in rings from the centre: blocks come out near-square.
    const L = P * Math.sqrt(Math.PI);
    const K = Math.ceil(Math.sqrt(N / Math.PI)) + 2;
    const lat: { x: number; y: number; d: number }[] = [];
    for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) if (i || j) lat.push({ x: i * L, y: j * L, d: Math.hypot(i, j) + (Math.atan2(j, i) + 4) * 1e-6 });
    lat.sort((a, b) => a.d - b.d);
    const ca = Math.cos(a0), sa = Math.sin(a0);
    for (let i = 1; i < N; i++) {
      const q = lat[i - 1]!;
      const jx = q.x + (r() - 0.5) * 0.15 * L, jy = q.y + (r() - 0.5) * 0.15 * L;
      pts.push(ox + jx * ca - jy * sa, oy + jx * sa + jy * ca);
    }
  } else {
    // Ribbon: the town strung out along its first road (a street village, a river bank).
    const along = variant === "ribbon" ? (input.roads[0]?.a ?? a0) : 0;
    const ux = Math.cos(along), uy = Math.sin(along);
    for (let i = 1; i < N; i++) {
      const a = a0 + i * 2.399963 + (r() - 0.5) * 0.5;
      const rad = P * Math.sqrt(i) * (0.85 + r() * 0.3);
      let dx = Math.cos(a) * rad, dy = Math.sin(a) * rad;
      if (variant === "ribbon") {
        const l = (dx * ux + dy * uy) * 1.6, w = (-dx * uy + dy * ux) * 0.62;
        dx = l * ux - w * uy;
        dy = l * uy + w * ux;
      }
      pts.push(ox + dx, oy + dy);
    }
  }
  const R = P * Math.sqrt(N) * 1.15 * (variant === "ribbon" ? 1.6 : 1);
  const box: [number, number, number, number] = [ox - R, oy - R, ox + R, oy + R];
  const build = () => Delaunay.from(Array.from({ length: N }, (_, i) => [pts[i * 2]!, pts[i * 2 + 1]!] as [number, number])).voronoi(box);
  let voronoi = build();
  // Relax the seeds twice toward their cells' centres: rounder, more even wards.
  for (let it = 0; it < 2; it++) {
    for (let i = 1; i < N; i++) {
      const cell = voronoi.cellPolygon(i);
      if (!cell) continue;
      const c = centroid(cell.slice(0, -1).flat());
      pts[i * 2] = c.x;
      pts[i * 2 + 1] = c.y;
    }
    voronoi = build();
  }

  let patches: Patch[] = [];
  for (let i = 0; i < N; i++) {
    const cell = voronoi.cellPolygon(i);
    const flat = cell ? ccw(cell.slice(0, -1).flat()) : [];
    const c = flat.length ? centroid(flat) : { x: pts[i * 2]!, y: pts[i * 2 + 1]! };
    let edge = false;
    for (let k = 0; k < flat.length; k += 2) {
      if (Math.abs(flat[k]! - box[0]) < 1e-6 || Math.abs(flat[k]! - box[2]) < 1e-6 || Math.abs(flat[k + 1]! - box[1]) < 1e-6 || Math.abs(flat[k + 1]! - box[3]) < 1e-6) edge = true;
    }
    patches.push({ poly: flat, x: c.x, y: c.y, order: 0, ward: "common", water: !input.isLand(c.x, c.y), edge });
  }
  patches
    .map((p, i) => ({ i, d: Math.hypot(p.x - ox, p.y - oy) }))
    .sort((a, b) => a.d - b.d)
    .forEach((o, k) => (patches[o.i]!.order = k));

  // Shared vertices and edges between patches (Voronoi vertices coincide exactly).
  const vid = new Map<number, number>();
  const vx: number[] = [];
  const vy: number[] = [];
  // Numeric keys (offsets from the centre in 1e-5 tiles, within ±400 tiles) are exact below 2^53 and far faster than strings.
  const idOf = (x: number, y: number) => {
    const key = (Math.round((x - ox) * 1e5) + 4e7) * 1e8 + (Math.round((y - oy) * 1e5) + 4e7);
    let id = vid.get(key);
    if (id === undefined) {
      id = vx.length;
      vid.set(key, id);
      vx.push(x);
      vy.push(y);
    }
    return id;
  };
  const patchVerts = patches.map((p) => {
    const ids: number[] = [];
    for (let k = 0; k < p.poly.length; k += 2) ids.push(idOf(p.poly[k]!, p.poly[k + 1]!));
    return ids;
  });
  const adj = new Map<number, Set<number>>();
  const edgePatches = new Map<string, number[]>();
  const ek = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  patchVerts.forEach((ids, pi) => {
    for (let k = 0; k < ids.length; k++) {
      const a = ids[k]!, b = ids[(k + 1) % ids.length]!;
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a)!.add(b);
      adj.get(b)!.add(a);
      const key = ek(a, b);
      const list = edgePatches.get(key);
      if (list) list.push(pi);
      else edgePatches.set(key, [pi]);
    }
  });
  const neighbours = (pi: number) => {
    const out = new Set<number>();
    const ids = patchVerts[pi]!;
    for (let k = 0; k < ids.length; k++) for (const q of edgePatches.get(ek(ids[k]!, ids[(k + 1) % ids.length]!)) ?? []) if (q !== pi) out.add(q);
    return [...out];
  };
  // v0.7: generated patches whose centre lies in a locked ward give way to it.
  const covered = (i: number) => locked.length > 0 && locked.some((l) => pointInConvex(l.poly, patches[i]!.x, patches[i]!.y));
  const patchAt = (x: number, y: number) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i]!;
      if (p.poly.length < 6) continue;
      if (pointInConvex(p.poly, x, y)) return i;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) [best, bd] = [i, d];
    }
    return best;
  };
  const marks = input.marks ?? [];

  // The square: the most central dry patch (or where the design puts the market).
  const byOrder = patches.map((_, i) => i).sort((a, b) => patches[a]!.order - patches[b]!.order);
  const marketMark = marks.find((m) => m.kind === "market");
  const markedPlaza = marketMark ? patchAt(marketMark.x, marketMark.y) : -1;
  const plaza = markedPlaza >= 0 && !patches[markedPlaza]!.water ? markedPlaza : (byOrder.find((i) => !patches[i]!.water && !patches[i]!.edge) ?? 0);
  const cx = patches[plaza]!.x, cy = patches[plaza]!.y;

  // 2. Main roads: nearest place first, then the way through, then the rest (merged when close).
  const crossable = input.isCrossable ?? input.isLand;
  // v0.7: a town over several cells runs its roads out to its farthest cell, not across the whole frame.
  const cityR = Math.min(P * Math.sqrt(BUILT * 0.75), input.reach ?? Infinity);
  const roadEdge = new Map<string, number>(); // edge → road index
  let roads: Road[];
  let roadOfPatch: number[];
  if (input.roadLines) {
    // v0.7: designed roads, as drawn; a patch fronts the nearest one that passes close by.
    roads = input.roadLines.map((l, ri) => {
      const n = l.pts.length;
      return { road: ri, pts: l.pts.slice(), out: { x: l.pts[n - 2]!, y: l.pts[n - 1]! }, ...(l.main ? {} : { minor: true }) };
    });
    roadOfPatch = patches.map((p) => {
      let best = -1, bd = 0.75 * P;
      roads.forEach((rd, ri) => {
        for (let k = 0; k + 3 < rd.pts.length; k += 2) {
          const d = segDist(p.x, p.y, rd.pts[k]!, rd.pts[k + 1]!, rd.pts[k + 2]!, rd.pts[k + 3]!);
          if (d < bd) [best, bd] = [ri, d];
        }
      });
      return best;
    });
  } else {
    let pool = input.roads.length ? input.roads.slice() : [{ a: r() * Math.PI * 2, len: 12 }];
    pool = pool.filter((p, i) => pool.findIndex((q) => Math.abs(Math.atan2(Math.sin(p.a - q.a), Math.cos(p.a - q.a))) < 0.5) === i);
    const order = [pool.shift()!];
    if (pool.length) {
      const opp = pool.reduce((best, p) => (Math.cos(p.a - order[0]!.a) < Math.cos(best.a - order[0]!.a) ? p : best));
      order.push(opp);
      pool = pool.filter((p) => p !== opp);
    } else if (!input.rural) {
      order.push({ a: order[0]!.a + Math.PI + (r() - 0.5) * 0.6, len: 10 });
    }
    order.push(...pool.slice(0, 6 - order.length));
    roads = order.map((rd, ri) => {
      const dx = Math.cos(rd.a), dy = Math.sin(rd.a);
      const proj = (v: number) => (vx[v]! - cx) * dx + (vy[v]! - cy) * dy;
      let cur = patchVerts[plaza]!.reduce((best, v) => (proj(v) > proj(best) ? v : best));
      const line = [cx, cy, vx[cur]!, vy[cur]!];
      const seen = new Set([cur]);
      while (Math.hypot(vx[cur]! - ox, vy[cur]! - oy) < cityR) {
        let next = -1;
        let best = 0.25;
        for (const n of adj.get(cur) ?? []) {
          if (seen.has(n)) continue;
          const ex = vx[n]! - vx[cur]!, ey = vy[n]! - vy[cur]!;
          const cos = (ex * dx + ey * dy) / (Math.hypot(ex, ey) || 1);
          if (cos > best && crossable((vx[n]! + vx[cur]!) / 2, (vy[n]! + vy[cur]!) / 2)) {
            best = cos;
            next = n;
          }
        }
        if (next < 0) break;
        const key = ek(cur, next);
        if (!roadEdge.has(key)) roadEdge.set(key, ri);
        seen.add(next);
        cur = next;
        line.push(vx[cur]!, vy[cur]!);
      }
      // Only a stub into the country: the roads between places are built by hand (roads.ts).
      const reach = cityR * 1.15;
      return { road: ri, pts: line, out: { x: ox + dx * reach, y: oy + dy * reach } };
    });
    roadOfPatch = patches.map((_, pi) => {
      let best = -1;
      const ids = patchVerts[pi]!;
      for (let k = 0; k < ids.length; k++) {
        const ri = roadEdge.get(ek(ids[k]!, ids[(k + 1) % ids.length]!));
        if (ri !== undefined && (best < 0 || ri < best)) best = ri;
      }
      return best;
    });
  }

  // 3. Wards by location.
  const builtHere = (i: number) => (inside ? inside(patches[i]!.x, patches[i]!.y) : patches[i]!.order < BUILT);
  for (const i of byOrder) if (!builtHere(i)) patches[i]!.ward = "farm";
  const usable = byOrder.filter((i) => i !== plaza && !patches[i]!.water && !patches[i]!.edge && builtHere(i) && !covered(i));
  const free = new Set(usable);
  const take = (i: number | undefined, ward: WardKind, guild?: string) => {
    if (i === undefined || !free.has(i)) return;
    free.delete(i);
    patches[i]!.ward = ward;
    if (guild) patches[i]!.guild = guild;
  };
  patches[plaza]!.ward = "market";
  const hasWard = (k: WardKind) => locked.some((l) => l.kind === k) || patches.some((p) => p.ward === k);
  for (const m of marks) {
    if (m.kind === "keep") take(patchAt(m.x, m.y), "castle");
    if (m.kind === "cathedral") take(patchAt(m.x, m.y), "cathedral");
  }
  if (!input.rural) {
    const around = () => neighbours(plaza).filter((i) => free.has(i)).sort((a, b) => patches[a]!.y - patches[b]!.y);
    // The lord's keep north of the square; a temple town's cathedral beside it.
    if (input.seat === "castle" && !hasWard("castle")) take(around()[0], "castle");
    if (input.seat === "temple" && !hasWard("cathedral")) take(around()[0], "cathedral");
    for (const i of around().slice(0, 2)) take(i, "merchant");
    // Patricians near the keep (the north of the square), away from the roads' bustle.
    const north = usable
      .filter((i) => free.has(i) && patches[i]!.order < 14)
      .sort((a, b) => patches[a]!.y + (roadOfPatch[a]! >= 0 ? P : 0) - (patches[b]!.y + (roadOfPatch[b]! >= 0 ? P : 0)));
    for (const i of north.slice(0, 2)) take(i, "patriciate");
    // One craft quarter per guild, on the first roads, at middle distance.
    QUARTER_GUILDS.forEach((g, k) => {
      const want = k % 2;
      const rank = (i: number) => (roadOfPatch[i] === want ? 0 : roadOfPatch[i]! >= 0 ? 1 : 2);
      const cand = usable
        .filter((i) => free.has(i) && patches[i]!.order >= 4 && patches[i]!.order < 30)
        .sort((a, b) => rank(a) - rank(b) || patches[a]!.order - patches[b]!.order);
      take(cand[0], "craft", g);
    });
    // The watch where the first roads leave the town; slums on the edge.
    for (const ri of [0, 1]) {
      const cand = usable.filter((i) => free.has(i) && roadOfPatch[i] === ri && patches[i]!.order >= 14 * Math.sqrt(grow)).sort((a, b) => patches[a]!.order - patches[b]!.order);
      take(cand[0], "military");
    }
    for (const i of usable) if (free.has(i) && patches[i]!.order >= 34 * grow) take(i, "slum");
  }
  for (const i of usable) if (free.has(i)) take(i, "common");

  // v0.7: cut the generated patches around the locked wards, then add those wards as patches.
  let plazaAt = plaza;
  let patchRoad = roadOfPatch;
  if (locked.length) {
    const pr: number[] = [];
    const lb = locked.map((l) => bboxOf(l.poly));
    const minArea = 0.12 * P * P;
    const out: Patch[] = [];
    patches.forEach((p, i) => {
      let pieces = [p.poly];
      const pb = bboxOf(p.poly);
      locked.forEach((l, k) => {
        const b = lb[k]!;
        if (b.x0 > pb.x1 || b.x1 < pb.x0 || b.y0 > pb.y1 || b.y1 < pb.y0) return;
        pieces = pieces.flatMap((q) => subtractConvex(q, l.poly));
      });
      if (pieces.length === 1 && pieces[0] === p.poly) {
        if (i === plaza) plazaAt = out.length;
        out.push(p);
        pr.push(roadOfPatch[i]!);
        return;
      }
      const kept = pieces.filter((q) => polyArea(q) >= minArea).sort((a, b) => polyArea(b) - polyArea(a));
      kept.forEach((q, k) => {
        if (i === plaza && k === 0) plazaAt = out.length;
        const c = centroid(q);
        out.push({ ...p, poly: q, x: c.x, y: c.y, water: !input.isLand(c.x, c.y) });
        pr.push(roadOfPatch[i]!);
      });
      if (i === plaza && !kept.length) plazaAt = -1;
    });
    locked.forEach((l) => {
      const q = ccw(l.poly);
      const c = centroid(q);
      // A locked ward is never written off as water: it is clipped lot by lot (no lot stands on water).
      const lp: Patch = { poly: q, x: c.x, y: c.y, order: 0, ward: l.kind, water: false, edge: false, locked: l.ward };
      if (l.guild) lp.guild = l.guild;
      if (l.density !== undefined) lp.density = l.density;
      out.push(lp);
      pr.push(-1);
    });
    patches = out;
    patchRoad = pr;
    // The square: a locked market ward if there is one, else what is left of the generated one.
    const lockedMarket = patches.findIndex((p) => p.locked !== undefined && p.ward === "market");
    if (lockedMarket >= 0) {
      if (plazaAt >= 0) patches[plazaAt]!.ward = "common";
      plazaAt = lockedMarket;
    } else if (plazaAt < 0) {
      plazaAt = patches.findIndex((p) => p.locked !== undefined && pointInConvex(p.poly, cx, cy));
      if (plazaAt < 0) plazaAt = 0;
      patches[plazaAt]!.ward = "market";
    }
    patches
      .map((p, i) => ({ i, d: Math.hypot(p.x - ox, p.y - oy) }))
      .sort((a, b) => a.d - b.d)
      .forEach((o, k) => (patches[o.i]!.order = k));
  }
  if (input.density !== undefined) for (const p of patches) if (p.locked === undefined && p.density === undefined) p.density = input.density;

  // 4. City blocks and building lots.
  const MAIN = 0.055 * S, STREET = 0.032 * S;
  const buildings: Building[] = [];
  const roadSegs: number[] = [];
  for (const rd of roads) for (let k = 0; k + 3 < rd.pts.length; k += 2) roadSegs.push(rd.pts[k]!, rd.pts[k + 1]!, rd.pts[k + 2]!, rd.pts[k + 3]!);
  const roadDist = nearestSegment(roadSegs, P);
  const core = 2.4 * P;
  const plazaIds = new Set<number>();
  {
    const q = patches[plazaAt]!.poly;
    for (let k = 0; k < q.length; k += 2) plazaIds.add(idOf(q[k]!, q[k + 1]!));
  }
  const lots = patches
    .map((_, i) => i)
    .filter((i) => i !== plazaAt && !patches[i]!.water && !patches[i]!.edge && patches[i]!.ward !== "farm" && patches[i]!.ward !== "market")
    // v0.7: a town over several cells lots out its nearest patches only (three times a one-cell
    // town's, room for ~70K people) and its locked wards: the rest would never be shown.
    .filter((i) => input.reach === undefined || patches[i]!.order < LOT_PATCHES || patches[i]!.locked !== undefined)
    .sort((a, b) => patches[a]!.order - patches[b]!.order);
  for (const pi of lots) {
    const patch = patches[pi]!;
    const ids: number[] = [];
    for (let k = 0; k < patch.poly.length; k += 2) ids.push(idOf(patch.poly[k]!, patch.poly[k + 1]!));
    const block = insetConvex(patch.poly, (e) => {
      const a = ids[e]!, b = ids[(e + 1) % ids.length]!;
      const key = ek(a, b);
      if (roadEdge.has(key) || (plazaIds.has(a) && plazaIds.has(b) && (edgePatches.get(key) ?? [-1]).includes(plaza))) return MAIN;
      return STREET;
    });
    if (!block) continue;
    const dPatch = Math.hypot(patch.x - ox, patch.y - oy);
    // Growth: the town spreads patch by patch, faster along the main roads (the first roads most).
    const roadIdx = patchRoad[pi] ?? -1;
    const boost = roadIdx >= 0 ? [1.1, 1.1, 0.8, 0.6, 0.45, 0.3][roadIdx]! * P : 0;
    const patchKey = Math.max(0, dPatch - boost) / P;
    if (patch.ward === "castle" || patch.ward === "cathedral") {
      // One great building in its own close.
      const keep = insetConvex(block, () => thinness(block) * 0.14);
      let dry = !!keep;
      for (let k = 0; keep && k < keep.length && dry; k += 2) if (!input.isLand(keep[k]!, keep[k + 1]!)) dry = false;
      if (keep && dry) {
        const c = centroid(keep);
        buildings.push({ poly: keep, ...c, area: polyArea(keep), rot: ridge(keep), key: patchKey - 1, patch: pi, d: Math.hypot(c.x - ox, c.y - oy), onRoad: false, water: false, landmark: true });
      }
      continue;
    }
    const dens = patch.density;
    const target = LOT_AREA[patch.ward] * S * S * (dPatch < core ? 0.8 : 1.25) * (dens === undefined ? 1 : 1.4 - 0.8 * dens);
    const gap = (dPatch < core ? 0.006 : dPatch < core * 1.8 ? 0.012 : 0.02) * S;
    const empty = (dPatch < core ? 0.03 : dPatch < core * 1.8 ? 0.12 : 0.3) * (dens === undefined ? 1 : Math.max(0, Math.min(2.5, 2 * (1 - dens))));
    const minWidth = 0.08 * S;
    const leaves: number[][] = [];
    const cut = (poly: number[], depth: number) => {
      if (depth > 9 || polyArea(poly) < target * (0.7 + r() * 0.6) || thinness(poly) < minWidth) {
        leaves.push(poly);
        return;
      }
      const le = longestEdge(poly);
      const j = (le.i + 2) % poly.length;
      const t = 0.5 + (r() - 0.5) * 0.3;
      const px = poly[le.i]! + (poly[j]! - poly[le.i]!) * t;
      const py = poly[le.i + 1]! + (poly[j + 1]! - poly[le.i + 1]!) * t;
      const ea = Math.atan2(poly[j + 1]! - poly[le.i + 1]!, poly[j]! - poly[le.i]!) + Math.PI / 2 + (r() - 0.5) * 0.2;
      const [a, b] = splitConvex(poly, px, py, Math.cos(ea), Math.sin(ea));
      if (a.length < 6 || b.length < 6) {
        leaves.push(poly);
        return;
      }
      cut(a, depth + 1);
      cut(b, depth + 1);
    };
    cut(block, 0);
    for (const leaf of leaves) {
      if (r() < empty) continue; // a yard, garden or orchard
      const lot = insetConvex(ccw(leaf), () => gap);
      if (!lot || polyArea(lot) < target * 0.12) continue;
      let dry = true;
      for (let k = 0; k < lot.length && dry; k += 2) if (!input.isLand(lot[k]!, lot[k + 1]!)) dry = false;
      if (!dry) continue;
      const c = centroid(lot);
      const rd = roadDist(c.x, c.y);
      let water = false;
      for (let k = 0; k < 6 && !water; k++) {
        const a = (k / 6) * Math.PI * 2;
        if (!input.isLand(c.x + Math.cos(a) * 0.16 * S, c.y + Math.sin(a) * 0.16 * S)) water = true;
      }
      const d = Math.hypot(c.x - ox, c.y - oy);
      // Inside a patch: road frontage first; out in the suburbs, ribbons along the roads.
      const within = (dPatch < core ? 0.6 : 2.2) * (rd / P) + 0.25 * (d / P) + r() * 0.3;
      buildings.push({ poly: lot, ...c, area: polyArea(lot), rot: ridge(lot), key: patchKey + within, patch: pi, d, onRoad: rd < MAIN * 3.5, water, landmark: false });
    }
  }
  buildings.sort((a, b) => a.key - b.key);
  return { x: ox, y: oy, patches, buildings, roads, plaza: plazaAt };
}

/** Outline (closed polygon) around a set of patches: the line a town wall follows. Largest loop only. */
export function circumference(plan: TownPlan, set: Set<number>): number[] | null {
  const vid = new Map<string, number>();
  const vx: number[] = [], vy: number[] = [];
  const idOf = (x: number, y: number) => {
    const key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
    let id = vid.get(key);
    if (id === undefined) {
      id = vx.length;
      vid.set(key, id);
      vx.push(x);
      vy.push(y);
    }
    return id;
  };
  const count = new Map<string, number>();
  const dirEdges: [number, number][] = [];
  for (const pi of set) {
    const p = plan.patches[pi]!.poly;
    for (let k = 0; k < p.length; k += 2) {
      const a = idOf(p[k]!, p[k + 1]!);
      const b = idOf(p[(k + 2) % p.length]!, p[(k + 3) % p.length]!);
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      count.set(key, (count.get(key) ?? 0) + 1);
      dirEdges.push([a, b]);
    }
  }
  const next = new Map<number, number>();
  for (const [a, b] of dirEdges) if (count.get(a < b ? `${a}-${b}` : `${b}-${a}`) === 1) next.set(a, b);
  let best: number[] | null = null;
  const used = new Set<number>();
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const loop: number[] = [];
    let v = start;
    for (let guard = 0; guard < 2000 && !used.has(v); guard++) {
      used.add(v);
      loop.push(vx[v]!, vy[v]!);
      const n = next.get(v);
      if (n === undefined) break;
      v = n;
    }
    if (!best || Math.abs(polyArea(loop)) > Math.abs(polyArea(best))) best = loop;
  }
  return best && best.length >= 6 ? best : null;
}
