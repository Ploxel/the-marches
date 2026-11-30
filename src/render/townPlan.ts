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
import { Delaunay } from "d3-delaunay";

export type WardKind = "market" | "castle" | "cathedral" | "merchant" | "patriciate" | "craft" | "common" | "military" | "slum" | "farm";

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
}

function rng(seed: number): () => number {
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

function centroid(p: number[]): { x: number; y: number } {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) {
    x += p[i]!;
    y += p[i + 1]!;
  }
  return { x: x / n, y: y / n };
}

/** Make a polygon's signed area positive (consistent winding). */
function ccw(p: number[]): number[] {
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

/** Rough smallest width of a convex polygon: area over its longest side. */
const thinness = (p: number[]) => Math.abs(polyArea(p)) / Math.max(1e-9, longestEdge(p).len);

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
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

export function planTown(input: PlanInput): TownPlan {
  const S = input.scale;
  const r = rng(input.seed);
  const { x: ox, y: oy } = input;
  const P = 0.62 * S; // patch spacing
  // Wards that can be built on; beyond them a ring of farmland wards.
  const BUILT = input.rural ? 12 : 56;
  const N = input.rural ? 30 : 120;

  // 1. Spiral seeds (golden angle), a little jittered; Voronoi cells become patches.
  const a0 = r() * Math.PI * 2;
  const pts: number[] = [ox, oy];
  for (let i = 1; i < N; i++) {
    const a = a0 + i * 2.399963 + (r() - 0.5) * 0.5;
    const rad = P * Math.sqrt(i) * (0.85 + r() * 0.3);
    pts.push(ox + Math.cos(a) * rad, oy + Math.sin(a) * rad);
  }
  const R = P * Math.sqrt(N) * 1.15;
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

  const patches: Patch[] = [];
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
  const vid = new Map<string, number>();
  const vx: number[] = [];
  const vy: number[] = [];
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

  // The square: the most central dry patch.
  const byOrder = patches.map((_, i) => i).sort((a, b) => patches[a]!.order - patches[b]!.order);
  const plaza = byOrder.find((i) => !patches[i]!.water && !patches[i]!.edge) ?? 0;
  const cx = patches[plaza]!.x, cy = patches[plaza]!.y;

  // 2. Main roads: nearest place first, then the way through, then the rest (merged when close).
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
  const crossable = input.isCrossable ?? input.isLand;
  const cityR = P * Math.sqrt(BUILT * 0.75);
  const roadEdge = new Map<string, number>(); // edge → road index
  const roads: Road[] = order.map((rd, ri) => {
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
  const roadOfPatch = patches.map((_, pi) => {
    let best = -1;
    const ids = patchVerts[pi]!;
    for (let k = 0; k < ids.length; k++) {
      const ri = roadEdge.get(ek(ids[k]!, ids[(k + 1) % ids.length]!));
      if (ri !== undefined && (best < 0 || ri < best)) best = ri;
    }
    return best;
  });

  // 3. Wards by location.
  for (const i of byOrder) if (patches[i]!.order >= BUILT) patches[i]!.ward = "farm";
  const usable = byOrder.filter((i) => i !== plaza && !patches[i]!.water && !patches[i]!.edge && patches[i]!.order < BUILT);
  const free = new Set(usable);
  const take = (i: number | undefined, ward: WardKind, guild?: string) => {
    if (i === undefined || !free.has(i)) return;
    free.delete(i);
    patches[i]!.ward = ward;
    if (guild) patches[i]!.guild = guild;
  };
  patches[plaza]!.ward = "market";
  if (!input.rural) {
    const around = () => neighbours(plaza).filter((i) => free.has(i)).sort((a, b) => patches[a]!.y - patches[b]!.y);
    // The lord's keep north of the square; a temple town's cathedral beside it.
    if (input.seat === "castle") take(around()[0], "castle");
    if (input.seat === "temple") take(around()[0], "cathedral");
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
      const cand = usable.filter((i) => free.has(i) && roadOfPatch[i] === ri && patches[i]!.order >= 14).sort((a, b) => patches[a]!.order - patches[b]!.order);
      take(cand[0], "military");
    }
    for (const i of usable) if (free.has(i) && patches[i]!.order >= 34) take(i, "slum");
  }
  for (const i of usable) if (free.has(i)) take(i, "common");

  // 4. City blocks and building lots.
  const MAIN = 0.055 * S, STREET = 0.032 * S;
  const buildings: Building[] = [];
  const roadSegs: number[] = [];
  for (const rd of roads) for (let k = 0; k + 3 < rd.pts.length; k += 2) roadSegs.push(rd.pts[k]!, rd.pts[k + 1]!, rd.pts[k + 2]!, rd.pts[k + 3]!);
  const roadDist = (x: number, y: number) => {
    let best = Infinity;
    for (let k = 0; k < roadSegs.length; k += 4) best = Math.min(best, segDist(x, y, roadSegs[k]!, roadSegs[k + 1]!, roadSegs[k + 2]!, roadSegs[k + 3]!));
    return best;
  };
  const core = 2.4 * P;
  for (const pi of usable) {
    const patch = patches[pi]!;
    const ids = patchVerts[pi]!;
    const block = insetConvex(patch.poly, (e) => {
      const key = ek(ids[e]!, ids[(e + 1) % ids.length]!);
      if (roadEdge.has(key) || (edgePatches.get(key) ?? []).includes(plaza)) return MAIN;
      return STREET;
    });
    if (!block) continue;
    const dPatch = Math.hypot(patch.x - ox, patch.y - oy);
    // Growth: the town spreads patch by patch, faster along the main roads (the first roads most).
    const roadIdx = roadOfPatch[pi]!;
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
    const target = LOT_AREA[patch.ward] * S * S * (dPatch < core ? 0.8 : 1.25);
    const gap = (dPatch < core ? 0.006 : dPatch < core * 1.8 ? 0.012 : 0.02) * S;
    const empty = dPatch < core ? 0.03 : dPatch < core * 1.8 ? 0.12 : 0.3;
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
  return { x: ox, y: oy, patches, buildings, roads, plaza };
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
