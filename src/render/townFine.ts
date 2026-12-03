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
import type { Guild, TownProfile, TradeKind } from "../sim/game/towns";
import { ccw, centroid, insetConvex, polyArea, rng, splitConvex, type TownPlan, type WardKind } from "./townPlan";

export type HouseKind =
  | "house" | "shop" | "workshop" | "manor" | "hovel" | "barracks" | "farmhouse" | "keep" | "church"
  // Trade buildings (from the town's profile):
  | "tavern" | "hall" | "chapel" | "guard" | "dock" | "school";

export interface FineHouse {
  /** Footprint, metres (convex, positive area). */
  poly: number[];
  kind: HouseKind;
  /** Index into `plots` (−1 for a landmark filling its block). */
  plot: number;
  storeys: number;
  /** People it houses (households × size). */
  people: number;
  /** The trade worked here (a name from the town's profile: "Shoemakers", "Taverns"…). */
  trade?: string;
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
  /** Pieces over water are bridges (`bridge`); nothing else of the town stands on water. */
  roads: { pts: number[]; width: number; main: boolean; bridge?: boolean }[];
  /** The market square (metres), if it stands. */
  plaza: number[] | null;
  /** Wall line (closed, metres) and its thickness. */
  /** `runs`: the stretches on dry ground (open lines) — the wall stops at a river or the shore. */
  wall: { pts: number[]; thickness: number; runs: number[][] } | null;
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
  /**
   * The town's trades (sim/game/towns.ts). Given: every shoemaker, tavern, smithy… of the profile gets a
   * house that suits it, the rest are homes. Left out: ward rules pick shops and workshops at random.
   */
  profile?: TownProfile;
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
  // Trades (which change how many live in a house) are placed on the last pass only: they cost the most.
  // Calibrating without them, a trade house is counted as holding ~45% fewer people than a home.
  const scale = (cap: number, k: number) => Math.max(40, Math.min(2000, k * Math.sqrt(input.population / cap)));
  const trades = input.profile ? input.profile.trades.reduce((s, t) => s + (t.kind === "mill" ? 0 : t.count), 0) : 0;
  const est = (t: FineTown) => (t.houses.length ? t.capacity - Math.min(trades, t.houses.length) * (t.capacity / t.houses.length) * 0.45 : 0);
  let k = 250;
  let town = build(input, k, false);
  for (let pass = 0; pass < 3 && est(town) > 0; pass++) {
    const next = scale(est(town), k);
    if (Math.abs(next - k) / k < 0.04) break;
    k = next;
    town = build(input, k, false);
  }
  if (!input.profile) return town;
  town = build(input, k);
  if (town.capacity > 0 && Math.abs(town.capacity / input.population - 1) > 0.1) town = build(input, scale(town.capacity, k));
  return town;
}

/** The town at a given scale (metres per map tile). */
export function build(input: FineInput, k: number, trades = true): FineTown {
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
  const meta: HouseMeta[] = [];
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
      if (hall && allDry(hall, dry)) {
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
        if (!allDry(plot, dry)) continue; // nor one the bank cuts across (no building ever stands on water)
        const plotIndex = town.plots.push({ poly: plot, block: blockIndex, ward }) - 1;
        const house = frontHouse(plot, row.ax, row.ay, row.ux, row.uy, lerp(r, rule.depth));
        if (!house) continue;
        const hc = centroid(house);
        if (!dry(hc.x, hc.y) || !allDry(house, dry)) continue;
        const kind = input.profile ? homeOf(rule, r) : rule.kind(r);
        const top = Math.round(rule.storeys[1] - Math.min(1, dc / 700) * (rule.storeys[1] - rule.storeys[0]));
        const storeys = Math.max(rule.storeys[0], Math.min(rule.storeys[1], top - (r() < 0.3 ? 1 : 0)));
        town.houses.push({ poly: house, kind, plot: plotIndex, storeys, people: 0 });
        meta.push({ house: town.houses.length - 1, ward, guild: plan.patches[b.patch]!.guild, d: dc, h: r() });
      }
    }
  });
  if (input.profile && trades) assignTrades(town, meta, input.profile, plan, k, dry);
  for (const hs of town.houses) if (hs.plot >= 0) hs.people = peopleOf(hs);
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
    if (pts.length < 4) continue;
    // On water the road is a bridge (the map's roads cross rivers, never the sea).
    for (const run of runs(pts, dry)) {
      town.roads.push({ pts: run.pts, width: rd.minor ? LANE_WIDTH : MAIN_WIDTH, main: !rd.minor, ...(run.wet ? { bridge: true } : {}) });
    }
  }
  const wall = input.wall ?? plan.wall?.pts ?? null;
  if (wall && wall.length >= 6) {
    const pts: number[] = [];
    for (let i = 0; i < wall.length; i += 2) pts.push((wall[i]! - cx) * k, (wall[i + 1]! - cy) * k);
    const ring = [...pts, pts[0]!, pts[1]!];
    town.wall = { pts, thickness: WALL_THICKNESS, runs: runs(ring, dry).filter((r) => !r.wet).map((r) => r.pts) };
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

// ---------- trades ----------

interface HouseMeta {
  house: number;
  ward: WardKind;
  guild?: string;
  /** Metres from the centre. */
  d: number;
  /** Stable 0..1 jitter. */
  h: number;
}

/** A home in a ward (when trades come from the profile, not from the ward's dice). */
function homeOf(rule: WardRule, r: () => number): HouseKind {
  const k = rule.kind(r);
  return k === "shop" || k === "workshop" ? "house" : k;
}

const TRADE_HOUSE: Record<Exclude<TradeKind, "mill">, HouseKind> = {
  shop: "shop", smithy: "workshop", tannery: "workshop", pottery: "workshop", brewery: "workshop",
  tavern: "tavern", chapel: "chapel", guard: "guard", dock: "dock", hall: "hall", school: "school",
};
/** The pickiest trades choose first (as on the map, render/markers.ts). */
const PICK_ORDER: TradeKind[] = ["dock", "school", "hall", "chapel", "guard", "tannery", "pottery", "brewery", "smithy", "tavern", "shop"];
const CRAFT = new Set<Guild>(["metal", "leather", "textile", "building", "brewing", "pottery"]);
const PUBLIC = new Set<HouseKind>(["hall", "school", "chapel", "guard", "dock"]);

function peopleOf(hs: FineHouse): number {
  if (PUBLIC.has(hs.kind)) return 2;
  const floor = Math.abs(polyArea(hs.poly)) * hs.storeys;
  const work = hs.kind === "shop" || hs.kind === "workshop" || hs.kind === "tavern" ? 0.6 : 1;
  return Math.max(2, Math.round((floor * work) / FLOOR_PER_PERSON));
}

/** Every trade of the profile takes the house that suits it best; what is left stays a home. */
function assignTrades(town: FineTown, meta: HouseMeta[], profile: TownProfile, plan: TownPlan, k: number, dry: (x: number, y: number) => boolean): void {
  if (!meta.length) return;
  let far = 1;
  for (const m of meta) far = Math.max(far, m.d);
  // Main roads in metres, for "fronts a main road".
  const mains: number[][] = plan.roads.filter((rd) => !rd.minor).map((rd) => {
    const all = [...rd.pts, rd.out.x, rd.out.y];
    const out: number[] = [];
    for (let i = 0; i < all.length; i += 2) out.push((all[i]! - town.cx) * k, (all[i + 1]! - town.cy) * k);
    return out;
  });
  // Only the road segments inside the town count (roads run on for kilometres).
  const segs: number[] = [];
  for (const l of mains) for (let i = 0; i + 3 < l.length; i += 2) {
    const ax = l[i]!, ay = l[i + 1]!, bx = l[i + 2]!, by = l[i + 3]!;
    if (Math.min(Math.hypot(ax, ay), Math.hypot(bx, by)) - Math.hypot(bx - ax, by - ay) > far + 60) continue;
    segs.push(ax, ay, bx, by);
  }
  const wetAt = profile.trades.some((t) => t.kind === "dock") ? waterField(far + 40, dry) : null;
  const feat = meta.map((m) => {
    const hs = town.houses[m.house]!;
    const c = centroid(hs.poly);
    const road = distToSegments(segs, c.x, c.y);
    const wet = wetAt ? wetAt(c.x, c.y) : Infinity;
    return { ...m, dn: m.d / far, onMain: road < MAIN_WIDTH / 2 + 14, water: wet <= 20, wet, area: Math.abs(polyArea(hs.poly)) };
  });
  const taken = new Uint8Array(meta.length);
  // Trades of one kind and guild score alike: one ranking per group, handed out in profile order.
  const groups = new Map<string, { kind: TradeKind; guild: Guild; first: number; list: { name: string; count: number }[] }>();
  profile.trades.forEach((t, i) => {
    if (t.kind === "mill") return;
    const key = `${t.kind}/${t.guild}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { kind: t.kind, guild: t.guild, first: i, list: [] }));
    g.list.push({ name: t.name, count: t.count });
  });
  const order = [...groups.values()].sort((a, b) => PICK_ORDER.indexOf(a.kind) - PICK_ORDER.indexOf(b.kind) || a.first - b.first);
  const score = new Float64Array(feat.length);
  for (const g of order) {
    let want = g.list.reduce((s, t) => s + t.count, 0);
    const idx: number[] = [];
    for (let j = 0; j < feat.length; j++) {
      if (taken[j]) continue;
      const sc = tradeScore(g.kind, g.guild, feat[j]!);
      if (sc <= -1e8) continue;
      score[j] = sc;
      idx.push(j);
    }
    want = Math.min(want, idx.length);
    if (want * 8 < idx.length) {
      // Few to place: pick the best `want` by selection (same order a full sort would give).
      for (let a = 0; a < want; a++) {
        let best = a;
        for (let b = a + 1; b < idx.length; b++) {
          const d = score[idx[b]!]! - score[idx[best]!]!;
          if (d > 0 || (d === 0 && idx[b]! < idx[best]!)) best = b;
        }
        [idx[a], idx[best]] = [idx[best]!, idx[a]!];
      }
    } else idx.sort((a, b) => score[b]! - score[a]! || a - b);
    let at = 0;
    for (const t of g.list) for (let n = 0; n < t.count && at < want; n++, at++) {
      const j = idx[at]!;
      taken[j] = 1;
      const hs = town.houses[feat[j]!.house]!;
      hs.kind = TRADE_HOUSE[g.kind as Exclude<TradeKind, "mill">];
      hs.trade = t.name;
    }
  }
}

function tradeScore(kind: TradeKind, guild: Guild, f: HouseMeta & { dn: number; onMain: boolean; water: boolean; wet: number; area: number }): number {
  if (f.ward === "farm" || f.ward === "castle") return -1e9;
  if (f.ward === "military" && kind !== "guard") return -1e9;
  const quarter = CRAFT.has(guild) && f.guild === guild ? 5 : 0;
  const big = Math.sqrt(f.area) / 10;
  const posh = f.ward === "patriciate" ? 1 : 0;
  const h = f.h;
  switch (kind) {
    // On the shore if any house is; else as near the water as the town gets (fishermen still fish).
    case "dock": return f.wet < Infinity ? 10 - f.wet / 15 - f.dn + h : -1e9;
    case "school": return posh * 3 + big * 2 - Math.abs(f.dn - 0.5) * 3 + h * 0.5;
    case "hall": return (f.ward === "merchant" || f.ward === "market" ? 4 : 0) + big * 2 - f.dn * 6 + h * 0.3;
    case "chapel": return (f.ward === "common" ? 2 : 0) + big * 1.5 - Math.abs(f.dn - 0.45) * 4 + h * 0.5;
    case "guard": return (f.ward === "military" ? 5 : 0) + (f.onMain ? 2 : -3) + f.dn * 3 + h * 0.2;
    case "tannery": return (f.water ? 4 : 0) + quarter * 0.6 + f.dn * 5 - posh * 4 + h * 0.3;
    case "pottery":
    case "brewery": return quarter + (f.water ? 1 : 0) + f.dn - posh * 3 + h * 0.6;
    case "smithy": return quarter + (f.onMain ? 1.5 : 0) - Math.abs(f.dn - 0.5) * 2 - posh * 3 + h * 0.6;
    case "tavern": return (f.onMain ? 3 : 0.3) + (f.ward === "merchant" || f.ward === "market" ? 1 : 0) - Math.abs(f.dn - 0.3) * 2.5 - (f.ward === "slum" ? 0 : posh) + h * 0.8;
    case "shop":
      return CRAFT.has(guild)
        ? quarter + (f.onMain ? 1 : 0) - f.dn * 0.5 - posh * 2 + h * 0.4
        : (f.ward === "merchant" || f.ward === "market" ? 3 : 0) + (f.onMain ? 2 : 0) - f.dn * (guild === "luxury" ? 3.5 : 1.5) - (f.ward === "slum" ? 2 : 0) + h * 0.4;
    case "mill": return -1e9;
  }
}

const FIELD = 12; // metres per cell of the distance-to-water field
const FIELD_REACH = 320; // farther than this from water counts as dry inland

/** Distance to water (metres, 8-way steps on a 12 m grid) over a square of half-side `half`; Infinity past FIELD_REACH. */
function waterField(half: number, dry: (x: number, y: number) => boolean): (x: number, y: number) => number {
  const ext = half + FIELD_REACH;
  const n = Math.ceil((ext * 2) / FIELD) + 1;
  const dist = new Float64Array(n * n).fill(Infinity);
  const queue: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (!dry(-ext + i * FIELD, -ext + j * FIELD)) {
      dist[j * n + i] = 0;
      queue.push(j * n + i);
    }
  }
  // Breadth-first: good to a step (~12 m), which is all a dock needs.
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!, i = c % n, j = (c / n) | 0, d = dist[c]!;
    if (d >= FIELD_REACH) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const e = d + (di && dj ? FIELD * 1.414 : FIELD);
      if (e < dist[b * n + a]!) {
        dist[b * n + a] = e;
        queue.push(b * n + a);
      }
    }
  }
  return (x, y) => {
    const i = Math.round((x + ext) / FIELD), j = Math.round((y + ext) / FIELD);
    if (i < 0 || j < 0 || i >= n || j >= n) return Infinity;
    const d = dist[j * n + i]!;
    return d <= FIELD_REACH ? d : Infinity;
  };
}

/** Distance to the nearest of flat segments ax, ay, bx, by, … */
function distToSegments(l: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 4) {
    const ax = l[i]!, ay = l[i + 1]!, bx = l[i + 2]!, by = l[i + 3]!;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return best;
}

// ---------- water ----------

const SAMPLE = 1.5; // metres between checks along an outline or a line

/** Every point of the outline (every SAMPLE metres) is dry ground. */
function allDry(poly: number[], dry: (x: number, y: number) => boolean): boolean {
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2]!, ay = poly[i * 2 + 1]!, bx = poly[((i + 1) % n) * 2]!, by = poly[((i + 1) % n) * 2 + 1]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / SAMPLE));
    for (let s = 0; s < steps; s++) if (!dry(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps)) return false;
  }
  return true;
}

/** A line cut into stretches over dry ground and over water (each stretch ends where the next begins). */
function runs(pts: number[], dry: (x: number, y: number) => boolean): { pts: number[]; wet: boolean }[] {
  const out: { pts: number[]; wet: boolean }[] = [];
  let cur: { pts: number[]; wet: boolean } | null = null;
  const add = (x: number, y: number) => {
    const wet = !dry(x, y);
    if (!cur) cur = { pts: [x, y], wet };
    else if (wet !== cur.wet) {
      // Close the stretch at this point and start the next one from it.
      cur.pts.push(x, y);
      out.push(cur);
      cur = { pts: [x, y], wet };
    } else cur.pts.push(x, y);
  };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]!, ay = pts[i + 1]!, bx = pts[i + 2]!, by = pts[i + 3]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / SAMPLE));
    for (let s = 0; s < steps; s++) add(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
  }
  if (pts.length >= 2) add(pts[pts.length - 2]!, pts[pts.length - 1]!);
  if (cur) out.push(cur);
  // Straight lines stay straight: drop the sample points that lie on a line (keep corners).
  return out.filter((r) => r.pts.length >= 4).map((r) => ({ pts: simplify(r.pts), wet: r.wet }));
}

function simplify(p: number[]): number[] {
  const out = [p[0]!, p[1]!];
  for (let i = 2; i + 2 < p.length; i += 2) {
    const ax = out[out.length - 2]!, ay = out[out.length - 1]!, bx = p[i]!, by = p[i + 1]!, cx = p[i + 2]!, cy = p[i + 3]!;
    if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) > 1e-6 * Math.hypot(cx - ax, cy - ay)) out.push(bx, by);
  }
  out.push(p[p.length - 2]!, p[p.length - 1]!);
  return out;
}
