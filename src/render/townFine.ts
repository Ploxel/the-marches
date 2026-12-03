// Towns at real scale (v0.7, town builder step 2): the plan drawn on the strategy map
// (townPlan.ts, where one lot is ~450 m and a town ~10 km across) re-proportioned to a
// real medieval town, in metres. Derived, not separate: the same wards, roads, walls and
// the same lots standing in the same order — each standing lot of the map becomes one real
// block, cut into strip plots fronting the street, each plot a house at the front and a yard
// behind. The scale is set from the population: houses enough for the people, no more.
//
// Coordinates: metres from the plan's centre (x east, y south). `k` = metres per map tile,
// so a point of the map plan maps to ((x − cx)·k, (y − cy)·k), and real water is the map's
// water at the point mapped back. Pure geometry: no Pixi, no DOM; deterministic per seed.
import { ccw, centroid, insetConvex, polyArea, rng, splitConvex, type TownPlan, type WardKind } from "./townPlan";

export type HouseKind = "house" | "shop" | "workshop" | "manor" | "hovel" | "barracks" | "farmhouse" | "keep" | "church";

export interface FineHouse {
  /** Footprint, metres (convex, positive area). */
  poly: number[];
  kind: HouseKind;
  /** Index into `plots` (−1 for a landmark filling its block). */
  plot: number;
  storeys: number;
  /** People it houses (households × size). */
  people: number;
}

export interface FinePlot {
  poly: number[];
  /** Index into `blocks`. */
  block: number;
  ward: WardKind;
}

export interface FineTown {
  /** Metres per map tile (the scale this town was re-proportioned at). */
  k: number;
  /** Map centre (tiles) the metres are measured from. */
  cx: number;
  cy: number;
  /** Ward outlines (metres) of the standing part, for drawing. */
  wards: { poly: number[]; kind: WardKind }[];
  /** One block per standing map lot. */
  blocks: number[][];
  plots: FinePlot[];
  houses: FineHouse[];
  /** Roads, metres, with their real width. */
  roads: { pts: number[]; width: number; main: boolean }[];
  /** The market square (metres), if it stands. */
  plaza: number[] | null;
  /** Wall line (closed, metres) and its thickness. */
  wall: { pts: number[]; thickness: number } | null;
  /** People the houses hold, and what the town was sized for. */
  capacity: number;
  population: number;
}

export interface FineInput {
  plan: TownPlan;
  /** How many of the plan's buildings stand (the game's roof count). */
  shown: number;
  population: number;
  seed: number;
  /** Dry ground on the map (tiles). */
  isLand: (x: number, y: number) => boolean;
  /** Wall line on the map (tiles), if the town is walled. */
  wall?: number[] | null;
}

// Real measures (metres), medieval northern Europe as a reference.
const LANE = 1.2; // half-width of the lane between two blocks of one ward
const MAIN_WIDTH = 8;
const LANE_WIDTH = 4;
const WALL_THICKNESS = 2.5;
const BACK_TO_BACK = 2.2; // a block deeper than this many house depths gets plots on both long sides

interface WardRule {
  /** Plot frontage range, metres. */
  front: [number, number];
  /** House depth range, metres. */
  depth: [number, number];
  storeys: [number, number];
  kind: (r: () => number) => HouseKind;
}

const RULES: Record<WardKind, WardRule> = {
  market: { front: [6, 9], depth: [10, 14], storeys: [2, 3], kind: () => "shop" },
  merchant: { front: [6, 10], depth: [11, 16], storeys: [2, 3], kind: (r) => (r() < 0.6 ? "shop" : "house") },
  patriciate: { front: [12, 20], depth: [14, 20], storeys: [2, 3], kind: (r) => (r() < 0.7 ? "manor" : "house") },
  craft: { front: [6, 10], depth: [9, 14], storeys: [1, 2], kind: (r) => (r() < 0.65 ? "workshop" : "house") },
  common: { front: [5, 8], depth: [8, 12], storeys: [1, 2], kind: (r) => (r() < 0.12 ? "shop" : r() < 0.2 ? "workshop" : "house") },
  slum: { front: [4, 6], depth: [5, 8], storeys: [1, 1], kind: () => "hovel" },
  military: { front: [14, 22], depth: [10, 14], storeys: [1, 2], kind: () => "barracks" },
  castle: { front: [14, 22], depth: [12, 18], storeys: [2, 3], kind: () => "manor" },
  cathedral: { front: [8, 12], depth: [10, 14], storeys: [1, 2], kind: () => "house" },
  farm: { front: [20, 35], depth: [10, 16], storeys: [1, 1], kind: () => "farmhouse" },
};

/** Square metres of floor per person (households of ~5 in one- to three-storey houses). */
const FLOOR_PER_PERSON = 18;

const lerp = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();

/** The town at real scale. Sized so its houses hold about `population` people. */
export function fineTown(input: FineInput): FineTown {
  // Calibrate: capacity grows with the square of the scale (plots keep their real size).
  let k = 250;
  let town = build(input, k);
  for (let pass = 0; pass < 3 && town.capacity > 0; pass++) {
    const next = Math.max(40, Math.min(2000, k * Math.sqrt(input.population / town.capacity)));
    if (Math.abs(next - k) / k < 0.04) break;
    k = next;
    town = build(input, k);
  }
  return town;
}

/** The town at a given scale (metres per map tile). */
export function build(input: FineInput, k: number): FineTown {
  const { plan, isLand } = input;
  const cx = plan.x, cy = plan.y;
  const M = (p: number[]) => {
    const out: number[] = [];
    for (let i = 0; i < p.length; i += 2) out.push((p[i]! - cx) * k, (p[i + 1]! - cy) * k);
    return ccw(out);
  };
  const dry = (mx: number, my: number) => isLand(cx + mx / k, cy + my / k);
  const shown = plan.buildings.slice(0, Math.min(input.shown, plan.buildings.length));
  const town: FineTown = {
    k, cx, cy, wards: [], blocks: [], plots: [], houses: [], roads: [], plaza: null, wall: null, capacity: 0, population: input.population,
  };
  const standing = new Set(shown.map((b) => b.patch));
  for (const p of standing) town.wards.push({ poly: M(plan.patches[p]!.poly), kind: plan.patches[p]!.ward });
  const pz = plan.patches[plan.plaza];
  if (pz) {
    town.plaza = insetConvex(M(pz.poly), () => 2) ?? M(pz.poly);
    town.wards.push({ poly: M(pz.poly), kind: "market" });
  }

  shown.forEach((b, bi) => {
    const block = insetConvex(M(b.poly), () => LANE);
    if (!block) return;
    const blockIndex = town.blocks.push(block) - 1;
    const ward = plan.patches[b.patch]!.ward;
    const r = rng(input.seed * 7919 + bi * 104729 + 17);
    // Distance from the centre, metres: houses rise toward the middle.
    const c0 = centroid(block);
    const dc = Math.hypot(c0.x, c0.y);
    if (b.landmark) {
      const hall = insetConvex(block, () => 4);
      if (hall && dry(centroid(hall).x, centroid(hall).y)) {
        town.houses.push({ poly: hall, kind: ward === "castle" ? "keep" : "church", plot: -1, storeys: 3, people: ward === "castle" ? 30 : 4 });
      }
      return;
    }
    const rule = RULES[ward];
    for (const half of halves(block, rule)) {
      const row = strips(half.poly, half.front, rule, r);
      for (const plot of row.plots) {
        const c = centroid(plot);
        if (!dry(c.x, c.y)) continue; // a plot in the river or the sea stays open water
        const plotIndex = town.plots.push({ poly: plot, block: blockIndex, ward }) - 1;
        const house = frontHouse(plot, row.ax, row.ay, row.ux, row.uy, lerp(r, rule.depth));
        if (!house) continue;
        const hc = centroid(house);
        if (!dry(hc.x, hc.y)) continue;
        const kind = rule.kind(r);
        const top = Math.round(rule.storeys[1] - Math.min(1, dc / 700) * (rule.storeys[1] - rule.storeys[0]));
        const storeys = Math.max(rule.storeys[0], Math.min(rule.storeys[1], top - (r() < 0.3 ? 1 : 0)));
        const floor = Math.abs(polyArea(house)) * storeys;
        const people = kind === "workshop" || kind === "shop" ? Math.max(2, Math.round((floor * 0.6) / FLOOR_PER_PERSON)) : Math.max(2, Math.round(floor / FLOOR_PER_PERSON));
        town.houses.push({ poly: house, kind, plot: plotIndex, storeys, people });
      }
    }
  });
  town.capacity = town.houses.reduce((s, h) => s + h.people, 0);

  // Roads: the map's, at real width, out to a little beyond the town.
  let reach = 0;
  for (const h of town.houses) reach = Math.max(reach, Math.hypot(centroid(h.poly).x, centroid(h.poly).y));
  for (const rd of plan.roads) {
    const pts: number[] = [];
    const all = [...rd.pts, rd.out.x, rd.out.y];
    for (let i = 0; i < all.length; i += 2) {
      const mx = (all[i]! - cx) * k, my = (all[i + 1]! - cy) * k;
      const d = Math.hypot(mx, my);
      if (pts.length >= 2 && d > reach * 1.6 + 60) {
        // Stop at the edge of the view: cut the segment there.
        const px = pts[pts.length - 2]!, py = pts[pts.length - 1]!;
        const t = Math.max(0, Math.min(1, (reach * 1.6 + 60 - Math.hypot(px, py)) / Math.max(1e-6, d - Math.hypot(px, py))));
        pts.push(px + (mx - px) * t, py + (my - py) * t);
        break;
      }
      pts.push(mx, my);
    }
    if (pts.length >= 4) town.roads.push({ pts, width: rd.minor ? LANE_WIDTH : MAIN_WIDTH, main: !rd.minor });
  }
  const wall = input.wall ?? plan.wall?.pts ?? null;
  if (wall && wall.length >= 6) {
    const pts: number[] = [];
    for (let i = 0; i < wall.length; i += 2) pts.push((wall[i]! - cx) * k, (wall[i + 1]! - cy) * k);
    town.wall = { pts, thickness: WALL_THICKNESS };
  }
  return town;
}

/** A deep block is split down the middle, plots facing out on both sides; else one row facing its longest side. */
function halves(block: number[], rule: WardRule): { poly: number[]; front: number }[] {
  const f = longest(block);
  const depth = Math.abs(polyArea(block)) / f.len;
  if (depth < rule.depth[1] * BACK_TO_BACK) return [{ poly: block, front: f.i }];
  const n = normal(block, f.i);
  const mx = block[f.i * 2]! + n.x * depth * 0.5, my = block[f.i * 2 + 1]! + n.y * depth * 0.5;
  const [a, b] = splitConvex(block, mx, my, f.dx, f.dy);
  const out: { poly: number[]; front: number }[] = [];
  for (const p of [a, b]) {
    if (p.length < 6 || Math.abs(polyArea(p)) < 1) continue;
    const q = ccw(p);
    out.push({ poly: q, front: longest(q).i });
  }
  return out;
}

/** Strip plots across a convex piece, perpendicular to its front edge, `rule.front` metres wide. */
function strips(poly: number[], front: number, rule: WardRule, r: () => number): { plots: number[][]; ax: number; ay: number; ux: number; uy: number } {
  const n = poly.length / 2;
  const ax = poly[front * 2]!, ay = poly[front * 2 + 1]!;
  const bx = poly[((front + 1) % n) * 2]!, by = poly[((front + 1) % n) * 2 + 1]!;
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / (len || 1), uy = (by - ay) / (len || 1);
  const done = (plots: number[][]) => ({ plots, ax, ay, ux, uy });
  if (len < 1) return done([]);
  // Extent of the piece along the front direction.
  let t0 = Infinity, t1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    const t = (poly[i]! - ax) * ux + (poly[i + 1]! - ay) * uy;
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const out: number[][] = [];
  let rest = poly;
  let t = t0;
  for (let guard = 0; guard < 400; guard++) {
    const w = lerp(r, rule.front);
    if (t1 - (t + w) < rule.front[0] * 0.7) break; // what is left is the last plot
    t += w;
    // Cut line through the front at t, across the piece (direction = inward normal).
    const px = ax + ux * t, py = ay + uy * t;
    const [left, right] = splitConvex(rest, px, py, -uy, ux);
    // The side holding the front's start (smaller t) is this plot.
    const before = side(left, ax, ay, ux, uy) < t ? left : right;
    const after = before === left ? right : left;
    if (before.length >= 6 && Math.abs(polyArea(before)) > 4) out.push(ccw(before));
    if (after.length < 6) return done(out);
    rest = after;
  }
  if (rest.length >= 6 && Math.abs(polyArea(rest)) > 4) out.push(ccw(rest));
  return done(out);
}

/** Mean position along the front direction of a piece (to tell the two sides of a cut apart). */
function side(p: number[], ax: number, ay: number, ux: number, uy: number): number {
  let s = 0;
  for (let i = 0; i < p.length; i += 2) s += (p[i]! - ax) * ux + (p[i + 1]! - ay) * uy;
  return s / (p.length / 2);
}

/** The house: the part of the plot within `depth` metres of the street line (a, u; inward normal nx, ny), set back a little. */
function frontHouse(plot: number[], ax: number, ay: number, ux: number, uy: number, depth: number): number[] | null {
  const nx = -uy, ny = ux;
  const [l, r] = splitConvex(plot, ax + nx * depth, ay + ny * depth, ux, uy);
  const along = (p: number[]) => {
    let sum = 0;
    for (let i = 0; i < p.length; i += 2) sum += (p[i]! - ax) * nx + (p[i + 1]! - ay) * ny;
    return sum / (p.length / 2);
  };
  const parts = [l, r].filter((p) => p.length >= 6 && Math.abs(polyArea(p)) > 1);
  const front = parts.length === 2 ? (along(parts[0]!) < along(parts[1]!) ? parts[0]! : parts[1]!) : plot;
  return insetConvex(ccw(front), () => 0.4);
}

function longest(p: number[]): { i: number; len: number; dx: number; dy: number } {
  const n = p.length / 2;
  let best = { i: 0, len: -1, dx: 1, dy: 0 };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = p[j * 2]! - p[i * 2]!, dy = p[j * 2 + 1]! - p[i * 2 + 1]!;
    const len = Math.hypot(dx, dy);
    if (len > best.len) best = { i, len, dx: dx / (len || 1), dy: dy / (len || 1) };
  }
  return best;
}

/** Inward unit normal of edge i of a positive-area polygon. */
function normal(p: number[], i: number): { x: number; y: number } {
  const n = p.length / 2;
  const dx = p[((i + 1) % n) * 2]! - p[i * 2]!, dy = p[((i + 1) % n) * 2 + 1]! - p[i * 2 + 1]!;
  const len = Math.hypot(dx, dy) || 1;
  return { x: -dy / len, y: dx / len };
}
