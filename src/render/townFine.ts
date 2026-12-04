// Towns at real scale (v0.8, rework after review): the town as it would stand at 1:1 — the
// RPG view. Derived from the map plan (townPlan.ts) as a skeleton only: its wards become
// districts, its roads the main streets, its wall and gates the real wall; everything inside
// a district is laid out here, in metres, at real sizes that do not depend on the map's scale:
//
//   district → blocks (recursive cuts, streets 2.5–10 m by how large the piece is)
//            → buildings (by zone: terraced perimeter blocks round a shared courtyard in the
//              core, smaller terraces further out, packed hovels in a slum, detached cottages
//              with gaps and trees at the edge, farmsteads in the fields)
//   special  → templates: castle (bailey, curtain wall, towers, gatehouse, keep, hall),
//              cathedral (nave, transept, apse, west towers), parish churches in churchyards,
//              a market hall on the square, town walls with towers and gatehouses.
//
// The scale is solved from the population (people per m² measured on a sample of blocks),
// so a hamlet and a metropolis both get real-sized houses; a big town only gets more blocks.
// Buildings are made per block on demand (`buildingsOf`), deterministic per block, so a city
// of millions is cheap until someone looks closely at a part of it.
//
// Coordinates: metres from the plan's centre (x east, y south); a map point (tiles) maps to
// ((x − cx)·k, (y − cy)·k). Water is the map's water mapped back; nothing stands on it but
// bridges. Pure geometry: no Pixi, no DOM; deterministic per seed.
import type { Guild, TownProfile, TradeKind } from "../sim/game/towns";
import { ccw, centroid, insetConvex, pointInConvex, polyArea, rng, splitConvex, type TownPlan, type WardKind } from "./townPlan";

export type BuildingKind =
  | "house" | "cottage" | "hovel" | "farmhouse" | "barn" | "shed"
  | "shop" | "workshop" | "tavern" | "warehouse"
  | "hall" | "school" | "chapel" | "church" | "markethall" | "guard" | "barracks"
  | "keep" | "castlehall" | "curtain" | "tower" | "gatehouse";

/** Stone buildings (drawn grey, outlined darker). */
export const STONE = new Set<BuildingKind>(["hall", "school", "chapel", "church", "markethall", "guard", "keep", "castlehall", "curtain", "tower", "gatehouse"]);

export interface FineBuilding {
  /** Convex parts (flat x0,y0,…, metres); the building is their union. */
  parts: number[][];
  kind: BuildingKind;
  storeys: number;
  /** People who live here. */
  people: number;
  /** The trade worked here (a name from the town's profile: "Shoemakers", "Taverns"…). */
  trade?: string;
  /** Where the door opens: a point just outside it, on a street, alley, square or courtyard (x, y). */
  door?: number[];
}

/** Kinds that are not entered (parts of the fortifications): no door. */
export const NO_DOOR = new Set<BuildingKind>(["curtain", "tower", "gatehouse"]);

export type Zone = "core" | "inner" | "dense" | "outer" | "farm" | "military" | "close" | "castle";

export interface FineBlock {
  /** Convex, metres. */
  poly: number[];
  ward: WardKind;
  zone: Zone;
  /** Index into `districts`. */
  district: number;
  x: number;
  y: number;
  /** Bounding radius from (x, y). */
  r: number;
  area: number;
  /** Trades placed in this block (each takes one of its buildings when the block is built). */
  trades: { name: string; kind: TradeKind }[];
  /** A churchyard (a church and its graves) instead of houses. */
  church?: boolean;
  /** Trees (x, y pairs): courtyards, gardens, churchyards. Filled with the buildings. */
  trees?: number[];
}

export interface FineTown {
  /** Metres per map tile (how the plan's skeleton was stretched). */
  k: number;
  /** Map centre (tiles) the metres are measured from. */
  cx: number;
  cy: number;
  /** Distance from the centre to the farthest block, metres. */
  radius: number;
  /** The plan's standing wards, metres (the paved ground between blocks is drawn from these). */
  districts: { poly: number[]; kind: WardKind; guild?: string }[];
  blocks: FineBlock[];
  /** Buildings outside blocks: castle, cathedral, market hall, wall towers and gatehouses, roadside houses. */
  landmarks: FineBuilding[];
  /** Roads at real width; pieces over water are bridges. */
  roads: { pts: number[]; width: number; main: boolean; bridge?: boolean }[];
  /** The market square, paved. */
  plaza: number[] | null;
  /** The town wall: pieces (convex quads) on dry ground with gaps at the gates, its line (closed), the ditch outside. */
  wall: { pieces: number[][]; thickness: number; line: number[]; ditch: { pts: number[]; width: number } } | null;
  /** Open ground of special places (castle bailey, cathedral close): drawn paved. */
  grounds: number[][];
  /** Trees outside blocks (x, y pairs). */
  trees: number[];
  /** People the houses hold (exact once every block is built, else estimated from a sample). */
  capacity: number;
  /** Every block's buildings are made (small towns are built at once). */
  complete: boolean;
  population: number;
}

export interface FineInput {
  plan: TownPlan;
  /** How many of the plan's buildings stand (the game's roof count): which wards are town. */
  shown: number;
  population: number;
  seed: number;
  /** Dry ground on the map (tiles). */
  isLand: (x: number, y: number) => boolean;
  /** Wall line on the map (tiles), if the town is walled. */
  wall?: number[] | null;
  /** The town's trades (sim/game/towns.ts): each gets a building that suits it. Left out: no trades. */
  profile?: TownProfile;
}

// ---------- real measures (metres) ----------

const WALL_THICKNESS = 3;
/** The lane inside the town wall, and the no-build ditch outside it (CITY-MORPHOLOGY W2). */
const WALL_LANE = 6;
const DITCH = 14;

/** Street widths for a town of `pop` (A3): big cities have wider roads. */
function widths(pop: number): { main: number; street: number; avenue: number; ring: number } {
  const l = Math.log10(Math.max(100, pop) / 3000);
  const c = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  return { main: c(8 + 3 * l, 8, 18), street: c(5 + 1.5 * l, 5, 9), avenue: c(10 + 4 * l, 10, 20), ring: c(16 + 4 * l, 16, 26) };
}
/** Square metres of floor per person (households of ~5). */
const FLOOR_PER_PERSON = 18;
/** Towns with more blocks than this get their buildings on demand. */
export const EAGER_BLOCKS = 2500;

interface ZoneRule {
  /** Target block area range, m². */
  block: [number, number];
  /** Building frontage and depth, m. */
  front: [number, number];
  depth: [number, number];
  storeys: [number, number];
  /** Terraced (touching) or packed, detached with gaps, farmsteads, barrack ranges. */
  style: "terrace" | "alleys" | "detached" | "farm" | "barracks";
  /** Chance a terrace slot stays open (a yard gate, a gap). */
  gap: number;
  home: BuildingKind;
}

const ZONES: Record<Zone, ZoneRule> = {
  core: { block: [2600, 6500], front: [5, 8], depth: [10, 14], storeys: [2, 4], style: "terrace", gap: 0.02, home: "house" },
  inner: { block: [1800, 5000], front: [5, 8], depth: [8, 12], storeys: [1, 3], style: "terrace", gap: 0.08, home: "house" },
  dense: { block: [900, 2600], front: [4, 6], depth: [5, 8], storeys: [1, 2], style: "alleys", gap: 0, home: "hovel" },
  outer: { block: [3500, 9000], front: [6, 9], depth: [6, 9], storeys: [1, 2], style: "detached", gap: 0, home: "cottage" },
  farm: { block: [9000, 22000], front: [10, 16], depth: [8, 12], storeys: [1, 1], style: "farm", gap: 0, home: "farmhouse" },
  military: { block: [3000, 7000], front: [20, 34], depth: [9, 12], storeys: [1, 2], style: "barracks", gap: 0, home: "barracks" },
  close: { block: [2000, 5000], front: [6, 9], depth: [9, 12], storeys: [2, 3], style: "terrace", gap: 0.05, home: "house" },
  castle: { block: [1e9, 1e9], front: [6, 9], depth: [8, 10], storeys: [1, 2], style: "terrace", gap: 0, home: "house" },
};

const lerp = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();

// What a town needs to build its blocks later.
interface Ctx {
  input: FineInput;
  dry: (x: number, y: number) => boolean;
  /** Wall segments (flat ax, ay, bx, by, …), metres: nothing is built on them. */
  wallSegs: number[];
  /** Main road segments with their half width (+ margin), metres. */
  roadSegs: { segs: number[]; half: number }[];
  built: (FineBuilding[] | undefined)[];
}
const CTX = new WeakMap<FineTown, Ctx>();

/** The town at real scale, sized for `population`. */
export function fineTown(input: FineInput): FineTown {
  const { plan } = input;
  const standing = standingWards(input);
  if (!standing.length) return emptyTown(input);
  let areaTiles = 0;
  for (const p of standing) areaTiles += Math.abs(polyArea(plan.patches[p]!.poly));
  // First guess: ~0.03 people per m² of town ground; then measure on a sample and solve.
  let k = Math.max(20, Math.sqrt(input.population / (areaTiles * 0.03)));
  const close = closeWard(input, standing);
  // Solve k: the layout is discrete (a little more ground can add a whole block), so keep the closest of a few tries.
  let town = layout(input, standing, k, close);
  let best = town, bestErr = Infinity;
  for (let pass = 0; pass < 6; pass++) {
    const est = estimate(town);
    if (est <= 0) break;
    const err = Math.abs(est / input.population - 1);
    if (err < bestErr) [best, bestErr] = [town, err];
    if (err < 0.03 || (pass >= 3 && town.blocks.length > EAGER_BLOCKS)) break;
    k = Math.max(20, k * Math.sqrt(input.population / est));
    town = layout(input, standing, k, close);
  }
  town = best;
  if (town.blocks.length <= EAGER_BLOCKS) {
    for (let i = 0; i < town.blocks.length; i++) buildingsOf(town, i);
    town.complete = true;
    town.capacity = exactCapacity(town);
  } else town.capacity = Math.round(estimate(town));
  return town;
}

/** The buildings of block `i` (made on first need, then kept). */
export function buildingsOf(town: FineTown, i: number): FineBuilding[] {
  const ctx = CTX.get(town)!;
  let b = ctx.built[i];
  if (!b) {
    b = makeBlock(town, ctx, i);
    ctx.built[i] = b;
  }
  return b;
}

/** Dry ground at a point (metres from the town's centre). */
export function townDry(town: FineTown): (x: number, y: number) => boolean {
  return CTX.get(town)!.dry;
}

/** Every building of the town (builds every block: fine for a town, slow for a metropolis). */
export function allBuildings(town: FineTown): FineBuilding[] {
  const out = town.landmarks.slice();
  for (let i = 0; i < town.blocks.length; i++) out.push(...buildingsOf(town, i));
  return out;
}

function exactCapacity(town: FineTown): number {
  let n = 0;
  for (const b of allBuildings(town)) n += b.people;
  return n;
}

/** People the town holds, from a sample of up to ~300 blocks (exact when the town is small). */
function estimate(town: FineTown): number {
  const n = town.blocks.length;
  let fixed = 0;
  for (const b of town.landmarks) fixed += b.people;
  if (!n) return fixed;
  const step = Math.max(1, Math.floor(n / 300));
  let people = 0, area = 0, all = 0;
  for (const b of town.blocks) all += b.area;
  for (let i = 0; i < n; i += step) {
    area += town.blocks[i]!.area;
    for (const h of buildingsOf(town, i)) people += h.people;
  }
  return fixed + (area > 0 ? (people * all) / area : 0);
}

function emptyTown(input: FineInput): FineTown {
  const town: FineTown = {
    k: 250, cx: input.plan.x, cy: input.plan.y, radius: 0, districts: [], blocks: [], landmarks: [], roads: [], plaza: null,
    wall: null, grounds: [], trees: [], capacity: 0, complete: true, population: input.population,
  };
  CTX.set(town, { input, dry: () => true, wallSegs: [], roadSegs: [], built: [] });
  return town;
}

/** The ward that holds the cathedral: the plan's own, or in a city (8,000+) the largest ward near the centre. */
export function closeWard(input: FineInput, standing: number[]): number {
  const { plan } = input;
  const own = standing.find((p) => plan.patches[p]!.ward === "cathedral");
  if (own !== undefined) return own;
  if (input.population < 8000) return -1;
  let best = -1, score = -Infinity;
  let far = 0;
  for (const p of standing) far = Math.max(far, Math.hypot(plan.patches[p]!.x - plan.x, plan.patches[p]!.y - plan.y));
  for (const p of standing) {
    const pt = plan.patches[p]!;
    if (p === plan.plaza || !(pt.ward === "common" || pt.ward === "merchant" || pt.ward === "market")) continue;
    const dn = Math.hypot(pt.x - plan.x, pt.y - plan.y) / Math.max(1e-6, far);
    if (dn > 0.5) continue;
    const s = Math.abs(polyArea(pt.poly)) * (1 - dn);
    if (s > score) [score, best] = [s, p];
  }
  return best;
}

/** Wards that hold a standing lot (and the square). */
export function standingWards(input: FineInput): number[] {
  const { plan } = input;
  const set = new Set<number>();
  const n = Math.min(input.shown, plan.buildings.length);
  for (let i = 0; i < n; i++) set.add(plan.buildings[i]!.patch);
  if (plan.patches[plan.plaza]) set.add(plan.plaza);
  const own = [...set].filter((p) => !plan.patches[p]!.water);
  // A ward the map leaves empty because a river crosses it is still town at 1:1 (houses on its dry banks).
  let far = 0;
  for (const p of own) far = Math.max(far, Math.hypot(plan.patches[p]!.x - plan.x, plan.patches[p]!.y - plan.y));
  plan.patches.forEach((pt, p) => {
    if (!pt.water || set.has(p) || pt.ward === "farm" || Math.hypot(pt.x - plan.x, pt.y - plan.y) > far * 0.8) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pt.poly.length; i += 2) {
      x0 = Math.min(x0, pt.poly[i]!);
      x1 = Math.max(x1, pt.poly[i]!);
      y0 = Math.min(y0, pt.poly[i + 1]!);
      y1 = Math.max(y1, pt.poly[i + 1]!);
    }
    let dryN = 0, all = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = x0 + ((i + 0.5) / 8) * (x1 - x0), y = y0 + ((j + 0.5) / 8) * (y1 - y0);
      if (!pointInConvex(pt.poly, x, y)) continue;
      all++;
      if (input.isLand(x, y)) dryN++;
    }
    if (all && dryN / all >= 0.3) own.push(p);
  });
  return own.sort((a, b) => a - b);
}

// ---------- layout: districts, streets, blocks, wall, landmarks ----------

function layout(input: FineInput, standing: number[], k: number, close: number): FineTown {
  const { plan } = input;
  const cx = plan.x, cy = plan.y;
  const M = (p: number[]) => {
    const out: number[] = [];
    for (let i = 0; i < p.length; i += 2) out.push((p[i]! - cx) * k, (p[i + 1]! - cy) * k);
    return ccw(out);
  };
  const dry = (mx: number, my: number) => input.isLand(cx + mx / k, cy + my / k);
  const town: FineTown = {
    k, cx, cy, radius: 0, districts: [], blocks: [], landmarks: [], roads: [], plaza: null, wall: null, grounds: [], trees: [],
    capacity: 0, complete: false, population: input.population,
  };
  const ctx: Ctx = { input, dry, wallSegs: [], roadSegs: [], built: [] };
  CTX.set(town, ctx);

  const pop = input.population;
  const W = widths(pop);
  // Main roads in metres (in town they run along ward edges).
  const roadLines = plan.roads.map((rd) => {
    const all = [...rd.pts, rd.out.x, rd.out.y];
    const pts: number[] = [];
    for (let i = 0; i < all.length; i += 2) pts.push((all[i]! - cx) * k, (all[i + 1]! - cy) * k);
    return { pts, width: rd.minor ? W.street : W.main, main: !rd.minor };
  });
  const wardPolys = standing.map((p) => M(plan.patches[p]!.poly));
  let far = 0;
  for (const w of wardPolys) for (let i = 0; i < w.length; i += 2) far = Math.max(far, Math.hypot(w[i]!, w[i + 1]!));
  // A main road leaves the map plan where the plan stops; at 1:1 it runs on out of town, through the wall (a gate)
  // and the suburbs, into the country.
  for (const rl of roadLines) {
    const n = rl.pts.length;
    if (!rl.main || n < 4) continue;
    const ex = rl.pts[n - 2]!, ey = rl.pts[n - 1]!, d = Math.hypot(ex, ey), want = far + 300;
    if (d >= want) continue;
    let dx = ex - rl.pts[n - 4]!, dy = ey - rl.pts[n - 3]!;
    const l = Math.hypot(dx, dy);
    // Straight on, bent away from the centre if the last leg runs sideways.
    [dx, dy] = l > 1 ? [dx / l, dy / l] : [ex / (d || 1), ey / (d || 1)];
    if (dx * ex + dy * ey < 0.5 * d) [dx, dy] = [(dx + ex / (d || 1)) / 2, (dy + ey / (d || 1)) / 2];
    const m = Math.hypot(dx, dy) || 1;
    rl.pts.push(ex + (dx / m) * (want - d), ey + (dy / m) * (want - d));
  }

  // The wall (CITY-MORPHOLOGY W1–W4): the map's wall only says which wards are walled (their centres inside it);
  // at 1:1 the wall is a smooth convex line round them, a lane inside it, a ditch outside.
  const wallMap = input.wall ?? plan.wall?.pts ?? null;
  let wallG: Ring | null = null, ringG: Ring | null = null;
  if (wallMap && wallMap.length >= 6) {
    const pts: number[] = [];
    wardPolys.forEach((w, wi) => {
      const pt = plan.patches[standing[wi]!]!;
      if (inRing(wallMap, pt.x, pt.y)) pts.push(...w);
    });
    if (pts.length >= 6) {
      const line = smoothHull(pts);
      wallG = { line, inner: insetConvex(line, () => WALL_THICKNESS / 2 + WALL_LANE), outer: coarse(offsetLoop(line, () => WALL_THICKNESS / 2 + DITCH)) };
      ctx.wallSegs = toSegs(closed(line));
      // W6: a big walled city keeps an older wall line inside the new one, now a ring boulevard.
      if (pop >= 50000) {
        const c = centroid(line);
        const rl = line.map((v, i) => (i % 2 ? c.y + (v - c.y) * 0.5 : c.x + (v - c.x) * 0.5));
        ringG = { line: rl, inner: insetConvex(rl, () => W.ring / 2), outer: coarse(offsetLoop(rl, () => W.ring / 2)) };
      }
    }
  }
  // A piece of a district split by the wall and the ring: inside (between them) and outside (the suburbs).
  const regions = (piece: number[]): { poly: number[]; outside: boolean }[] => {
    if (!wallG) return [{ poly: piece, outside: false }];
    const out: { poly: number[]; outside: boolean }[] = [];
    const ins = wallG.inner ? clipConvex(piece, wallG.inner) : null;
    if (ins) {
      if (ringG?.inner) {
        const a = clipConvex(ins, ringG.inner);
        if (a) out.push({ poly: a, outside: false });
        for (const q of around(ins, ringG.outer, 1.25)) out.push({ poly: q, outside: false });
      } else out.push({ poly: ins, outside: false });
    }
    for (const q of around(piece, wallG.outer, 1.25)) out.push({ poly: q, outside: true });
    return out;
  };
  const nearMain = (x: number, y: number, rr: number) => roadLines.some((rl) => rl.main && distToLine(rl.pts, x, y) < rr + 20);

  // Districts: each ward shrunk by half its streets (wider on a main road, little on open country).
  standing.forEach((p, wi) => {
    const patch = plan.patches[p]!;
    const poly = wardPolys[wi]!;
    town.districts.push({ poly, kind: patch.ward, ...(patch.guild ? { guild: patch.guild } : {}) });
    const n = poly.length / 2;
    const inset = insetConvex(poly, (e) => {
      const ax = poly[e * 2]!, ay = poly[e * 2 + 1]!, bx = poly[((e + 1) % n) * 2]!, by = poly[((e + 1) % n) * 2 + 1]!;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      for (const rl of roadLines) if (rl.main && distToLine(rl.pts, mx, my) < 1.5) return W.main / 2 + 1;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = mx + ((by - ay) / len) * 3, oy = my - ((bx - ax) / len) * 3; // 3 m outward
      const inside = wardPolys.some((q, qi) => qi !== wi && pointInConvex(q, ox, oy));
      return inside ? W.street / 2 : 1;
    });
    if (!inset) return;
    const c = centroid(poly);
    const dn = Math.min(1, Math.hypot(c.x, c.y) / Math.max(1, far));
    const zone = p === plan.plaza ? "core" : p === close ? "close" : zoneOf(patch.ward, dn, pop);
    const r = rng(input.seed * 7919 + p * 104729 + 3);
    let pieces = [inset];
    if (p === plan.plaza) {
      // The square at a real size (a market town's is ~70 m across, a capital's ~170 m); the rest of the ward is built.
      const sq = scaleTo(inset, 700 * Math.pow(Math.max(100, pop), 0.25));
      town.plaza = sq;
      pieces = sq === inset ? [] : around(inset, sq, W.street / 2);
    } else if (zone === "castle") {
      const bailey = castle(town, inset, dry);
      pieces = bailey ? around(inset, bailey, 14) : [];
    } else if (zone === "close") pieces = cathedral(town, inset, r, dry);
    const z0: Zone = zone === "close" || zone === "castle" ? "inner" : zone;
    for (const piece of pieces) for (const reg of regions(piece)) subdivide(reg.poly, ZONES[z0], r, 0, W.avenue, (blk) => {
      const bc = centroid(blk);
      let rr = 0;
      for (let i = 0; i < blk.length; i += 2) rr = Math.max(rr, Math.hypot(blk[i]! - bc.x, blk[i + 1]! - bc.y));
      const bdn = Math.min(1, Math.hypot(bc.x, bc.y) / Math.max(1, far));
      let z: Zone = z0;
      // Outside the wall, suburbs (W5): rows of houses along the roads out, cottages with gardens elsewhere.
      if (reg.outside) z = z0 === "farm" || z0 === "military" ? z0 : nearMain(bc.x, bc.y, rr) ? "inner" : "outer";
      // An open town thins out to cottages at its edge.
      else if (!wallG && bdn > 0.85 && (z0 === "inner" || z0 === "core" || z0 === "dense")) z = "outer";
      town.blocks.push({ poly: blk, ward: patch.ward, zone: z, district: wi, x: bc.x, y: bc.y, r: rr, area: Math.abs(polyArea(blk)), trades: [] });
    });
  });
  for (const b of town.blocks) town.radius = Math.max(town.radius, Math.hypot(b.x, b.y) + b.r);

  // The ring boulevard on the old wall line, with an avenue of trees.
  if (ringG) {
    const ring = closed(ringG.line);
    for (const run of runs(ring, dry)) town.roads.push({ pts: run.pts, width: W.ring, main: true, ...(run.wet ? { bridge: true } : {}) });
    for (const off of [W.ring / 2 - 2.5, -(W.ring / 2 - 2.5)]) {
      const side = closed(offsetLoop(ringG.line, () => off));
      alongLine(side, 12, (x, y) => {
        if (dry(x, y)) town.trees.push(x, y);
      });
    }
  }
  // Roads at real width, out a little past the town; over water, bridges.
  for (const rl of roadLines) {
    const pts = clipLine(rl.pts, town.radius * 1.35 + 80);
    if (pts.length < 4) continue;
    for (const run of runs(pts, dry)) town.roads.push({ pts: run.pts, width: rl.width, main: rl.main, ...(run.wet ? { bridge: true } : {}) });
    if (rl.main) ctx.roadSegs.push({ segs: toSegs(pts), half: rl.width / 2 + 1 });
  }

  // The market hall on the square.
  if (town.plaza) {
    const c = centroid(town.plaza);
    const e = longestEdge(town.plaza);
    const hall = rect(c.x, c.y, e.dx, e.dy, 22, 11);
    if (pointsIn(hall, town.plaza) && allDry(hall, dry)) town.landmarks.push({ parts: [hall], kind: "markethall", storeys: 1, people: 0 });
  }

  if (wallG) wall(town, wallG.line, roadLines, dry);
  ribbon(town, ctx, roadLines, rng(input.seed * 31 + 7), dry);
  town.landmarks = giveDoors(town.landmarks, null, (x, y) => dry(x, y) && !onWall(town, ctx, x, y));
  placeTrades(town);
  return town;
}

export function zoneOf(ward: WardKind, dn: number, pop: number): Zone {
  switch (ward) {
    case "castle": return "castle";
    case "cathedral": return "close";
    case "slum": return "dense";
    case "military": return "military";
    case "farm": return "farm";
    case "market":
    case "merchant":
    case "patriciate": return pop < 600 ? "inner" : dn < 0.6 ? "core" : "inner";
    case "craft": return dn < 0.75 ? "inner" : "outer";
    case "common": return pop < 400 ? "outer" : dn < 0.3 ? "core" : dn < 0.72 ? "inner" : "outer";
  }
}

/** Cut a convex piece into blocks of the zone's size, streets between; big cuts get wide streets. */
function subdivide(p: number[], rule: ZoneRule, r: () => number, depth: number, maxW: number, out: (b: number[]) => void): void {
  const area = Math.abs(polyArea(p));
  if (area < 60) return;
  const target = lerp(r, rule.block);
  if (area <= target || depth > 18) {
    out(cleanPoly(chamfer(cleanPoly(p))));
    return;
  }
  // Cut across the longest side, near its middle, a little off square for an organic plan.
  const e = longestEdge(p);
  const t = 0.38 + r() * 0.24;
  const px = p[e.i * 2]! + e.dx * e.len * t, py = p[e.i * 2 + 1]! + e.dy * e.len * t;
  const a = (r() - 0.5) * 0.3;
  // Direction of the cut line: across the edge (the edge's normal), turned by a.
  const nx = -e.dy * Math.cos(a) - e.dx * Math.sin(a), ny = e.dx * Math.cos(a) - e.dy * Math.sin(a);
  // Street width by the size of the piece cut: avenues through big districts, lanes and alleys in small ones.
  const w = Math.max(2.5, Math.min(maxW, Math.sqrt(area) / 26));
  const half = depth > 4 && area < target * 2.2 ? 1.25 : w / 2;
  const lx = -ny, ly = nx; // left of the cut line
  const [left] = splitConvex(p, px + lx * half, py + ly * half, nx, ny);
  const [, right] = splitConvex(p, px - lx * half, py - ly * half, nx, ny);
  for (const q of [left, right]) if (q.length >= 6 && Math.abs(polyArea(q)) > 30) subdivide(ccw(q), rule, r, depth + 1, maxW, out);
}

// ---------- buildings of a block ----------

function makeBlock(town: FineTown, ctx: Ctx, i: number): FineBuilding[] {
  const blk = town.blocks[i]!;
  const rule = ZONES[blk.zone];
  const r = rng(ctx.input.seed * 6151 + i * 92821 + 11);
  const out: FineBuilding[] = [];
  const dn = Math.min(1, Math.hypot(blk.x, blk.y) / Math.max(1, town.radius));
  const storeys = () => Math.max(rule.storeys[0], Math.round(rule.storeys[1] - dn * (rule.storeys[1] - rule.storeys[0]) - (r() < 0.3 ? 1 : 0)));
  blk.trees = [];
  if (blk.church) churchyard(blk, out, r);
  else if (rule.style === "terrace") terrace(blk, rule, r, storeys, out);
  else if (rule.style === "alleys") fillOpen(blk.poly, rule, r, storeys, out, 0);
  else if (rule.style === "detached") detached(blk, rule, r, out);
  else if (rule.style === "farm") farmstead(blk, rule, r, out);
  else barracks(blk, rule, r, out);
  // Nothing on water (a block wholly on dry ground skips the per-building check), on the wall or on a main road.
  const wholeDry = allDry(blk.poly, ctx.dry) && ctx.dry(blk.x, blk.y);
  const keep = out.filter((b) => (wholeDry || b.parts.every((p) => allDry(p, ctx.dry))) && !blocked(b, ctx));
  if (!wholeDry) blk.trees = blk.trees.filter((_, j, t) => (j % 2 ? true : ctx.dry(t[j]!, t[j + 1]!)));
  if (blk.trades.length) giveTrades(blk, keep, r, wholeDry ? null : ctx.dry);
  // Every building opens onto a way (A1): a street, an alley, or a courtyard with a gateway. One that cannot is not built.
  const nearWall = ctx.wallSegs.length > 0 && distToSegs(ctx.wallSegs, blk.x, blk.y) < blk.r + 12;
  const open = (x: number, y: number) => (wholeDry || ctx.dry(x, y)) && !(nearWall && onWall(town, ctx, x, y));
  // Detached houses and farmsteads stand apart on open ground: only built-up blocks can seal a door in.
  const tight = !blk.church && (rule.style === "terrace" || rule.style === "alleys" || rule.style === "barracks");
  // The street round the block is open ground; only a door onto the block's own inside needs the flood (made once, if ever).
  let reach: ((x: number, y: number) => boolean) | null = null;
  const inward = (x: number, y: number) => {
    if (!tight || !pointInConvex(blk.poly, x, y)) return true;
    reach ??= blockReach(blk.poly, keep, wholeDry && !nearWall ? null : open);
    return reach(x, y);
  };
  const done = giveDoors(keep, blk.poly, (x, y) => open(x, y) && inward(x, y));
  for (const b of done) if (!b.people) b.people = peopleOf(b);
  return done;
}

/** Terraced houses round the block's edge, touching, a shared courtyard inside. */
function terrace(blk: FineBlock, rule: ZoneRule, r: () => number, storeys: () => number, out: FineBuilding[]): void {
  const p = blk.poly;
  const d = lerp(r, rule.depth);
  const inner = insetConvex(p, () => d);
  const n = p.length / 2;
  if (!inner || inner.length !== p.length || !sameWay(p, inner) || Math.abs(polyArea(inner)) < 40) {
    // Too small for a courtyard: rows and alleys, every house still on a way.
    fillOpen(p, rule, r, storeys, out, 0);
    return;
  }
  // The courtyard's gateway: one slot in the middle of the longest side stays open (A2).
  const gate = longestEdge(p).i;
  for (let e = 0; e < n; e++) {
    const ax = p[e * 2]!, ay = p[e * 2 + 1]!, bx = p[((e + 1) % n) * 2]!, by = p[((e + 1) % n) * 2 + 1]!;
    const qx = inner[e * 2]!, qy = inner[e * 2 + 1]!, sx = inner[((e + 1) % n) * 2]!, sy = inner[((e + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 2) continue;
    // Frontages along the edge; a short remainder joins the last house.
    const cuts = [0];
    let t = 0;
    for (;;) {
      t += lerp(r, rule.front);
      if (t >= len - rule.front[0] * 0.6) break;
      cuts.push(t);
    }
    cuts.push(len);
    const mid = (cuts.length - 2) >> 1;
    for (let c = 0; c + 1 < cuts.length; c++) {
      const u0 = cuts[c]! / len, u1 = cuts[c + 1]! / len;
      if (r() < rule.gap || (e === gate && c === mid && cuts.length > 3)) continue;
      // Some houses are shallower (a yard behind them, inside the courtyard).
      const f = r() < 0.25 ? 0.65 + r() * 0.25 : 1;
      const o0x = ax + (bx - ax) * u0, o0y = ay + (by - ay) * u0, o1x = ax + (bx - ax) * u1, o1y = ay + (by - ay) * u1;
      const i0x = qx + (sx - qx) * u0, i0y = qy + (sy - qy) * u0, i1x = qx + (sx - qx) * u1, i1y = qy + (sy - qy) * u1;
      const part = ccw([o0x, o0y, o1x, o1y, o1x + (i1x - o1x) * f, o1y + (i1y - o1y) * f, o0x + (i0x - o0x) * f, o0y + (i0y - o0y) * f]);
      const h = insetConvex(part, () => 0.15);
      if (h && Math.abs(polyArea(h)) > 8) out.push({ parts: [h], kind: rule.home, storeys: storeys(), people: 0 });
    }
  }
  const court = Math.abs(polyArea(inner));
  if (court > 250) scatter(inner, Math.min(6, Math.floor(court / 300)), r, blk.trees!);
}

/**
 * Houses packed into an open piece (every side of it a way), each still on a way (A1–A2): a deep piece is cut by an
 * alley through it (Fez, Venice), a long one by a cross alley, the rest built as one row or two back-to-back rows
 * cut into frontages across the long side — every frontage reaches the edge.
 */
function fillOpen(p: number[], rule: ZoneRule, r: () => number, storeys: () => number, out: FineBuilding[], depth: number): void {
  const area = Math.abs(polyArea(p));
  if (area < 10) return;
  const e = longestEdge(p);
  const across = area / Math.max(1, e.len);
  const dmax = rule.depth[1];
  const c = centroid(p);
  const alley = (along: boolean) => {
    const dx = along ? e.dx : -e.dy, dy = along ? e.dy : e.dx; // the alley's direction
    const lx = -dy, ly = dx; // across it
    const half = 0.8 + r() * 0.4; // alleys 1.6–2.4 m
    const t = (r() - 0.5) * 0.2 * (along ? across : e.len);
    const px = c.x + lx * t, py = c.y + ly * t;
    const [left] = splitConvex(p, px + lx * half, py + ly * half, dx, dy);
    const [, right] = splitConvex(p, px - lx * half, py - ly * half, dx, dy);
    for (const q of [left, right]) if (q.length >= 6) fillOpen(ccw(cleanPoly(q)), rule, r, storeys, out, depth + 1);
  };
  if (depth < 12 && across > dmax * 2.4) return alley(true); // along the long side: halves the depth
  if (depth < 12 && e.len > 70) return alley(false); // across it: a cross alley every ~35–70 m
  const rows = across > dmax * 1.25 ? splitConvex(p, c.x, c.y, e.dx, e.dy).filter((q) => q.length >= 6).map((q) => ccw(q)) : [p];
  for (const row of rows) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < row.length; i += 2) {
      const t = row[i]! * e.dx + row[i + 1]! * e.dy;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    let rest = row;
    for (let t = lo + lerp(r, rule.front); t < hi - rule.front[0] * 0.6 && rest.length >= 6; t += lerp(r, rule.front)) {
      // The line across the row at t: its left side holds what lies before t.
      const [before, after] = splitConvex(rest, e.dx * t, e.dy * t, -e.dy, e.dx);
      if (before.length >= 6) house(ccw(before));
      rest = after;
    }
    if (rest.length >= 6) house(ccw(rest));
  }
  function house(q: number[]): void {
    const h = insetConvex(cleanPoly(q), () => 0.15);
    if (h && Math.abs(polyArea(h)) > 8) out.push({ parts: [h], kind: rule.home, storeys: storeys(), people: 0 });
  }
}

/** Cottages along the block's edges, facing the lane, with gaps, gardens and trees. */
function detached(blk: FineBlock, rule: ZoneRule, r: () => number, out: FineBuilding[]): void {
  const p = blk.poly;
  const n = p.length / 2;
  const inner = insetConvex(p, () => 0.8);
  if (!inner) return;
  for (let e = 0; e < n; e++) {
    const ax = p[e * 2]!, ay = p[e * 2 + 1]!, bx = p[((e + 1) % n) * 2]!, by = p[((e + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 8) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux; // (nx, ny) points into the block
    let t = 2 + r() * 4;
    while (t < len - 6) {
      const w = lerp(r, rule.front), d = lerp(r, rule.depth), set = 1 + r() * 3;
      const c0 = t + w / 2;
      const hx = ax + ux * c0 + nx * (set + d / 2), hy = ay + uy * c0 + ny * (set + d / 2);
      const a = (r() - 0.5) * 0.12;
      const h = rect(hx, hy, ux * Math.cos(a) - uy * Math.sin(a), uy * Math.cos(a) + ux * Math.sin(a), w, d);
      if (pointsIn(h, inner) && !out.some((o) => o.parts.some((q) => overlaps(q, h)))) {
        if (r() < 0.3) {
          const s = rect(hx + nx * (d / 2 + 3), hy + ny * (d / 2 + 3), ux, uy, w * 0.5, 3.5);
          if (pointsIn(s, inner)) out.push({ parts: [s], kind: "shed", storeys: 1, people: 0 });
        }
        out.push({ parts: [h], kind: rule.home, storeys: r() < 0.25 ? 2 : 1, people: 0 });
        if (r() < 0.6) {
          const tx = hx + nx * (d / 2 + 5 + r() * 5) + ux * (r() - 0.5) * w, ty = hy + ny * (d / 2 + 5 + r() * 5) + uy * (r() - 0.5) * w;
          if (pointInConvex(p, tx, ty)) blk.trees!.push(tx, ty);
        }
      }
      t += w + 3 + r() * 9;
    }
  }
}

/** One or two farmsteads (house and barn by a yard); the rest is field. */
function farmstead(blk: FineBlock, rule: ZoneRule, r: () => number, out: FineBuilding[]): void {
  const p = blk.poly;
  const e = longestEdge(p);
  const c = centroid(p);
  const count = blk.area > 15000 ? 2 : 1;
  for (let f = 0; f < count; f++) {
    const off = count === 1 ? 0 : (f ? 1 : -1) * Math.sqrt(blk.area) * 0.22;
    const hx = c.x + e.dx * off, hy = c.y + e.dy * off;
    const w = lerp(r, rule.front), d = lerp(r, rule.depth);
    const house = rect(hx, hy, e.dx, e.dy, w, d);
    const barn = rect(hx - e.dy * (d / 2 + 7), hy + e.dx * (d / 2 + 7), e.dx, e.dy, w * 1.3, d * 0.9);
    if (pointsIn(house, p)) out.push({ parts: [house], kind: "farmhouse", storeys: 1, people: 0 });
    if (pointsIn(barn, p)) out.push({ parts: [barn], kind: "barn", storeys: 1, people: 0 });
    for (let t = 0; t < 3; t++) {
      const tx = hx + e.dx * (w / 2 + 4 + r() * 6), ty = hy + e.dy * (w / 2 + 4 + r() * 6) + (r() - 0.5) * 8;
      if (pointInConvex(p, tx, ty)) blk.trees!.push(tx, ty);
    }
  }
}

/** Barrack ranges round a drill yard. */
function barracks(blk: FineBlock, rule: ZoneRule, r: () => number, out: FineBuilding[]): void {
  const p = blk.poly;
  const inner = insetConvex(p, () => lerp(r, rule.depth));
  const n = p.length / 2;
  if (!inner || inner.length !== p.length || !sameWay(p, inner)) {
    const e = longestEdge(p);
    const c = centroid(p);
    const h = rect(c.x, c.y, e.dx, e.dy, Math.min(e.len * 0.7, 40), 10);
    if (pointsIn(h, p)) out.push({ parts: [h], kind: "barracks", storeys: 2, people: 0 });
    return;
  }
  // The drill yard's way in: the longest side stays open, and others now and then.
  const open = longestEdge(p).i;
  for (let e = 0; e < n; e++) {
    const ax = p[e * 2]!, ay = p[e * 2 + 1]!, bx = p[((e + 1) % n) * 2]!, by = p[((e + 1) % n) * 2 + 1]!;
    if (e === open || Math.hypot(bx - ax, by - ay) < 12 || r() < 0.25) continue;
    const q = ccw([ax, ay, bx, by, inner[((e + 1) % n) * 2]!, inner[((e + 1) % n) * 2 + 1]!, inner[e * 2]!, inner[e * 2 + 1]!]);
    const h = insetConvex(q, () => 0.3);
    if (h) out.push({ parts: [h], kind: "barracks", storeys: 2, people: 0 });
  }
}

/** A parish church in its churchyard, trees round it. */
function churchyard(blk: FineBlock, out: FineBuilding[], r: () => number): void {
  const e = longestEdge(blk.poly);
  const c = centroid(blk.poly);
  const L = Math.min(34, e.len * 0.55), W = Math.max(7, L * 0.32);
  const parts = churchParts(c.x, c.y, e.dx, e.dy, L, W, false);
  if (parts.every((q) => pointsIn(q, blk.poly))) out.push({ parts, kind: "chapel", storeys: 1, people: 2 });
  const inner = insetConvex(blk.poly, () => 2);
  if (inner) scatter(inner, 5 + Math.floor(r() * 5), r, blk.trees!);
  // Trees off the church itself.
  blk.trees = blk.trees!.filter((_, j, t) => (j % 2 ? true : !parts.some((q) => pointInConvex(q, t[j]!, t[j + 1]!))));
}

// ---------- templates ----------

/** A rectangle centred at (x, y), `len` along the unit (ux, uy), `wid` across. */
function rect(x: number, y: number, ux: number, uy: number, len: number, wid: number): number[] {
  const hx = (ux * len) / 2, hy = (uy * len) / 2, vx = (-uy * wid) / 2, vy = (ux * wid) / 2;
  return ccw([x - hx - vx, y - hy - vy, x + hx - vx, y + hy - vy, x + hx + vx, y + hy + vy, x - hx + vx, y - hy + vy]);
}

/** A half-disc (apse) centred at (x, y), bulging along (ux, uy). */
function apse(x: number, y: number, ux: number, uy: number, rad: number): number[] {
  const pts: number[] = [];
  for (let s = 0; s <= 6; s++) {
    const a = -Math.PI / 2 + (s / 6) * Math.PI;
    const ca = Math.cos(a), sa = Math.sin(a);
    pts.push(x + (ux * ca - uy * sa) * rad, y + (uy * ca + ux * sa) * rad);
  }
  return ccw(pts);
}

function octagon(x: number, y: number, rad: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < 8; s++) out.push(x + Math.cos((s / 8) * Math.PI * 2 + Math.PI / 8) * rad, y + Math.sin((s / 8) * Math.PI * 2 + Math.PI / 8) * rad);
  return ccw(out);
}

/** Church along (ux, uy): nave, transept, apse at the far end; a west tower, or two for a cathedral. */
function churchParts(x: number, y: number, ux: number, uy: number, L: number, W: number, towers: boolean): number[][] {
  const vx = -uy, vy = ux;
  const parts = [rect(x, y, ux, uy, L, W), rect(x + ux * L * 0.18, y + uy * L * 0.18, ux, uy, W * 0.9, W * 2.3), apse(x + (ux * L) / 2, y + (uy * L) / 2, ux, uy, W / 2)];
  if (towers) {
    const t = W * 0.42;
    for (const s of [-1, 1]) parts.push(rect(x - ux * (L / 2 - t / 2) + vx * s * (W / 2 - t / 2 + 1.5), y - uy * (L / 2 - t / 2) + vy * s * (W / 2 - t / 2 + 1.5), ux, uy, t, t));
  } else parts.push(rect(x - ux * (L / 2 + W * 0.25), y - uy * (L / 2 + W * 0.25), ux, uy, W * 0.5, W * 0.5));
  return parts;
}

/** The cathedral in its close; returns the rest of the ward (convex pieces) for blocks. */
function cathedral(town: FineTown, ward: number[], r: () => number, dry: (x: number, y: number) => boolean): number[][] {
  const e = longestEdge(ward);
  const c = centroid(ward);
  const span = Math.sqrt(Math.abs(polyArea(ward)));
  const L = Math.min(95, Math.max(45, span * 0.45)), W = L * 0.26;
  const parts = churchParts(c.x, c.y, e.dx, e.dy, L, W, true);
  const close = rect(c.x, c.y, e.dx, e.dy, L + 34, W * 2.3 + 30);
  if (!pointsIn(close, ward) || !parts.every((q) => allDry(q, dry))) return [ward];
  town.landmarks.push({ parts, kind: "church", storeys: 3, people: 6 });
  town.grounds.push(close);
  const t: number[] = [];
  scatter(close, 10, r, t);
  for (let i = 0; i < t.length; i += 2) if (!parts.some((q) => pointInConvex(q, t[i]!, t[i + 1]!)) && dry(t[i]!, t[i + 1]!)) town.trees.push(t[i]!, t[i + 1]!);
  return around(ward, close, 1.5);
}

/** A convex polygon shrunk about its centre to `area` m² (itself if already smaller). */
function scaleTo(p: number[], area: number): number[] {
  const a = Math.abs(polyArea(p));
  if (a <= area) return p;
  const c = centroid(p), s = Math.sqrt(area / a);
  return p.map((v, i) => (i % 2 ? c.y + (v - c.y) * s : c.x + (v - c.x) * s));
}

/** The convex `outer` minus the convex `hole` inside it, as convex pieces, each shrunk by `lane` (a street round the hole). */
function around(outer: number[], hole: number[], lane: number): number[][] {
  const pieces: number[][] = [];
  let rest = outer;
  const n = hole.length / 2;
  for (let i = 0; i < n && rest.length >= 6; i++) {
    const ax = hole[i * 2]!, ay = hole[i * 2 + 1]!, bx = hole[((i + 1) % n) * 2]!, by = hole[((i + 1) % n) * 2 + 1]!;
    // The hole is ccw: its inside is left of each edge.
    const [inside, outside] = splitConvex(rest, ax, ay, bx - ax, by - ay);
    if (outside.length >= 6 && Math.abs(polyArea(outside)) > 80) {
      const o = insetConvex(cleanPoly(ccw(outside)), () => lane);
      // A strip too thin for a row of houses stays open ground.
      if (o && Math.abs(polyArea(o)) / longestEdge(o).len > 12) pieces.push(o);
    }
    rest = inside;
  }
  return pieces;
}

/** A castle in its ward: bailey, curtain wall with towers, gatehouse toward the town, keep and hall. */
function castle(town: FineTown, ward: number[], dry: (x: number, y: number) => boolean): number[] | null {
  const c = centroid(ward);
  // A bailey no wider than ~130 m: the ward's own shape, scaled down about its centre.
  let ext = 0;
  for (let i = 0; i < ward.length; i += 2) ext = Math.max(ext, Math.hypot(ward[i]! - c.x, ward[i + 1]! - c.y));
  const s = Math.min(0.92, 65 / Math.max(1, ext));
  const bailey = cleanPoly(ccw(ward.map((v, i) => (i % 2 ? c.y + (v - c.y) * s : c.x + (v - c.x) * s))));
  const inner = insetConvex(bailey, () => WALL_THICKNESS);
  if (!inner || inner.length !== bailey.length) return null;
  town.grounds.push(bailey);
  const n = bailey.length / 2;
  // The gate faces the town centre.
  let gate = 0, best = Infinity;
  for (let e = 0; e < n; e++) {
    const mx = (bailey[e * 2]! + bailey[((e + 1) % n) * 2]!) / 2, my = (bailey[e * 2 + 1]! + bailey[((e + 1) % n) * 2 + 1]!) / 2;
    const d = Math.hypot(mx, my);
    if (d < best) [best, gate] = [d, e];
  }
  const curtain: number[][] = [];
  const at = (p: number[], o: number[], u: number) => [p[0]! + (o[0]! - p[0]!) * u, p[1]! + (o[1]! - p[1]!) * u];
  for (let e = 0; e < n; e++) {
    const a = [bailey[e * 2]!, bailey[e * 2 + 1]!], b = [bailey[((e + 1) % n) * 2]!, bailey[((e + 1) % n) * 2 + 1]!];
    const q = [inner[e * 2]!, inner[e * 2 + 1]!], q2 = [inner[((e + 1) % n) * 2]!, inner[((e + 1) % n) * 2 + 1]!];
    if (e !== gate) {
      curtain.push(ccw([...a, ...b, ...q2, ...q]));
      continue;
    }
    // Two halves with the gate passage between, a gatehouse tower each side.
    const len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    const g = Math.min(0.4, 3 / Math.max(1, len));
    for (const [u0, u1] of [[0, 0.5 - g], [0.5 + g, 1]] as const) curtain.push(ccw([...at(a, b, u0), ...at(a, b, u1), ...at(q, q2, u1), ...at(q, q2, u0)]));
    const ux = (b[0]! - a[0]!) / len, uy = (b[1]! - a[1]!) / len;
    const gx = (a[0]! + b[0]!) / 2, gy = (a[1]! + b[1]!) / 2;
    town.landmarks.push({ parts: [-1, 1].map((sd) => rect(gx - uy * 1.5 + ux * sd * 5.5, gy + ux * 1.5 + uy * sd * 5.5, ux, uy, 5, 9)), kind: "gatehouse", storeys: 3, people: 0 });
  }
  town.landmarks.push({ parts: curtain, kind: "curtain", storeys: 2, people: 0 });
  const towers: number[][] = [];
  for (let e = 0; e < n; e++) {
    const vx = bailey[e * 2]!, vy = bailey[e * 2 + 1]!;
    towers.push(octagon(vx, vy, 4.5));
    const wx = bailey[((e + 1) % n) * 2]!, wy = bailey[((e + 1) % n) * 2 + 1]!;
    if (Math.hypot(wx - vx, wy - vy) > 55 && e !== gate) towers.push(octagon((vx + wx) / 2, (vy + wy) / 2, 3.5));
  }
  town.landmarks.push({ parts: towers.filter((t) => allDry(t, dry)), kind: "tower", storeys: 3, people: 0 });
  // The keep on the far side from the gate, a hall along an inner wall.
  const gx = (bailey[gate * 2]! + bailey[((gate + 1) % n) * 2]!) / 2, gy = (bailey[gate * 2 + 1]! + bailey[((gate + 1) % n) * 2 + 1]!) / 2;
  const ic = centroid(inner);
  const dl = Math.hypot(ic.x - gx, ic.y - gy) || 1;
  const ux = (ic.x - gx) / dl, uy = (ic.y - gy) / dl;
  const side = Math.max(12, Math.min(24, Math.sqrt(Math.abs(polyArea(inner))) * 0.3));
  const kx = ic.x + ux * side * 0.45, ky = ic.y + uy * side * 0.45;
  const keep = rect(kx, ky, ux, uy, side, side);
  const turrets = [-1, 1].flatMap((a) => [-1, 1].map((b) => octagon(kx + ((ux * a - uy * b) * side) / 2, ky + ((uy * a + ux * b) * side) / 2, 2.6)));
  const keepIn = pointsIn(keep, inner) && allDry(keep, dry);
  if (keepIn) town.landmarks.push({ parts: [keep, ...turrets], kind: "keep", storeys: 4, people: 20 });
  // The hall: against the inner wall on the side of the keep, square to it.
  const hx = ic.x - uy * side * 0.9, hy = ic.y + ux * side * 0.9;
  const hall = rect(hx, hy, ux, uy, Math.min(28, side * 1.3), 10);
  if (pointsIn(hall, inner) && allDry(hall, dry) && !(keepIn && overlaps(hall, keep))) town.landmarks.push({ parts: [hall], kind: "castlehall", storeys: 2, people: 15 });
  return bailey;
}

/** The town wall on `line` (closed, convex): pieces on dry ground, gaps and gatehouses where main roads cross (W3), towers every ~48 m projecting outward (W4), the ditch outside. */
function wall(town: FineTown, line: number[], roadLines: { pts: number[]; width: number; main: boolean }[], dry: (x: number, y: number) => boolean): void {
  const ring = closed(line);
  const gates: { x: number; y: number; ux: number; uy: number; half: number }[] = [];
  for (const rl of roadLines) {
    if (!rl.main) continue;
    for (let i = 0; i + 3 < rl.pts.length; i += 2) for (let j = 0; j + 3 < ring.length; j += 2) {
      const x = segX(rl.pts[i]!, rl.pts[i + 1]!, rl.pts[i + 2]!, rl.pts[i + 3]!, ring[j]!, ring[j + 1]!, ring[j + 2]!, ring[j + 3]!);
      if (!x || gates.some((g) => Math.hypot(g.x - x.x, g.y - x.y) < 25)) continue;
      const l = Math.hypot(ring[j + 2]! - ring[j]!, ring[j + 3]! - ring[j + 1]!) || 1;
      gates.push({ ...x, ux: (ring[j + 2]! - ring[j]!) / l, uy: (ring[j + 3]! - ring[j + 1]!) / l, half: rl.width / 2 + 2 });
    }
  }
  const pieces: number[][] = [];
  const towers: number[][] = [];
  for (const run of runs(ring, dry)) {
    if (run.wet) continue;
    const pts = run.pts;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!, ay = pts[i + 1]!, bx = pts[i + 2]!, by = pts[i + 3]!;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.5) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      let cuts: [number, number][] = [[0, len]];
      for (const g of gates) {
        const t = (g.x - ax) * ux + (g.y - ay) * uy;
        if (Math.abs((g.x - ax) * -uy + (g.y - ay) * ux) > 2 || t < -g.half || t > len + g.half) continue;
        cuts = cuts.flatMap(([s0, e0]): [number, number][] => (t + g.half <= s0 || t - g.half >= e0 ? [[s0, e0]] : ([[s0, t - g.half], [t + g.half, e0]] as [number, number][]).filter(([a, b]) => b - a > 0.5)));
      }
      // Each piece runs half the thickness past its ends so the corners close.
      for (const [s0, e0] of cuts) {
        const s2 = s0 === 0 ? -WALL_THICKNESS / 2 : s0, e2 = e0 === len ? e0 + WALL_THICKNESS / 2 : e0;
        pieces.push(rect(ax + (ux * (s2 + e2)) / 2, ay + (uy * (s2 + e2)) / 2, ux, uy, e2 - s2, WALL_THICKNESS));
      }
    }
  }
  // Towers at even spacing along the line, half outside it.
  alongLine(ring, 48, (x, y, ux, uy) => {
    if (gates.some((g) => Math.hypot(g.x - x, g.y - y) < g.half + 10)) return;
    const o = octagon(x + uy * 1.8, y - ux * 1.8, 3.8);
    if (allDry(o, dry)) towers.push(o);
  });
  town.wall = { pieces, thickness: WALL_THICKNESS, line: ring, ditch: { pts: closed(offsetLoop(line, () => WALL_THICKNESS / 2 + DITCH / 2)), width: DITCH - 4 } };
  if (towers.length) town.landmarks.push({ parts: towers, kind: "tower", storeys: 3, people: 0 });
  // Gatehouses: a tower each side of the passage, standing out from the wall.
  for (const g of gates) {
    const parts = [-1, 1].map((s0) => rect(g.x + g.ux * s0 * (g.half + 3) + g.uy * 1.5, g.y + g.uy * s0 * (g.half + 3) - g.ux * 1.5, g.ux, g.uy, 6, 9));
    if (parts.every((q) => allDry(q, dry))) town.landmarks.push({ parts, kind: "gatehouse", storeys: 3, people: 0 });
  }
}

/** Cottages along the roads out of town, both sides, thinning with distance. */
function ribbon(town: FineTown, ctx: Ctx, roadLines: { pts: number[]; width: number; main: boolean }[], r: () => number, dry: (x: number, y: number) => boolean): void {
  const R = town.radius;
  if (R <= 0) return;
  const reach = Math.min(1500, Math.max(120, R * 0.45));
  const edge = town.blocks.filter((b) => Math.hypot(b.x, b.y) + b.r > R - 60);
  for (const rl of roadLines) {
    if (!rl.main) continue;
    const pts = rl.pts;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!, ay = pts[i + 1]!, bx = pts[i + 2]!, by = pts[i + 3]!;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      for (let t = 0; t < len; t += 9 + r() * 14) {
        const x = ax + ux * t, y = ay + uy * t;
        const d = Math.hypot(x, y);
        if (d < R - 10 || d > R + reach) continue;
        if (r() < (d - R) / reach) continue; // thinner farther out
        for (const s of [-1, 1]) {
          if (r() < 0.35) continue;
          const w = 6 + r() * 4, dd = 6 + r() * 3, off = rl.width / 2 + 3 + dd / 2 + r() * 3;
          const hx = x - uy * s * off, hy = y + ux * s * off;
          const h = rect(hx, hy, ux, uy, w, dd);
          if (!allDry(h, dry) || edge.some((b) => Math.hypot(b.x - hx, b.y - hy) < b.r + 8)) continue;
          const b: FineBuilding = { parts: [h], kind: "cottage", storeys: 1, people: 0 };
          if (blockedBy(b, ctx, rl.pts)) continue;
          b.people = peopleOf(b);
          town.landmarks.push(b);
          if (r() < 0.5) {
            const tx = x - uy * s * (off + dd / 2 + 5), ty = y + ux * s * (off + dd / 2 + 5);
            if (dry(tx, ty)) town.trees.push(tx, ty);
          }
        }
      }
    }
  }
}

// ---------- trades ----------

const PICK_ORDER: TradeKind[] = ["dock", "school", "hall", "chapel", "guard", "tannery", "pottery", "brewery", "smithy", "tavern", "shop"];
const CRAFT = new Set<Guild>(["metal", "leather", "textile", "building", "brewing", "pottery"]);

/** Hand the profile's trades to blocks; when a block is built its trades take some of its buildings. */
function placeTrades(town: FineTown): void {
  const ctx = CTX.get(town)!;
  const profile = ctx.input.profile;
  if (!profile || !town.blocks.length) return;
  const R = Math.max(1, town.radius);
  const wetAt = profile.trades.some((t) => t.kind === "dock") ? waterField(R + 40, ctx.dry) : null;
  const feat = town.blocks.map((b) => {
    let onMain = false;
    for (const rs of ctx.roadSegs) if (distToSegs(rs.segs, b.x, b.y) < b.r + rs.half + 2) onMain = true;
    return { dn: Math.hypot(b.x, b.y) / R, onMain, wet: wetAt ? wetAt(b.x, b.y, b.r) : Infinity, big: Math.sqrt(b.area) / 50, guild: town.districts[b.district]!.guild };
  });
  // Room for trades: about one front in three.
  const room = town.blocks.map((b) => (b.zone === "farm" || b.zone === "military" ? 0 : Math.max(1, Math.floor((perimeter(b.poly) / 7) * 0.35))));
  const groups = profile.trades
    .map((t, i) => ({ ...t, i }))
    .filter((t) => t.kind !== "mill")
    .sort((a, b) => PICK_ORDER.indexOf(a.kind) - PICK_ORDER.indexOf(b.kind) || a.i - b.i);
  const score = new Float64Array(town.blocks.length);
  const r = rng(ctx.input.seed * 131 + 17);
  const jitter = town.blocks.map(() => r());
  for (const t of groups) {
    const idx: number[] = [];
    for (let j = 0; j < town.blocks.length; j++) {
      if (room[j]! <= 0) continue;
      const s = blockScore(t.kind, t.guild, town.blocks[j]!, feat[j]!, jitter[j]!);
      if (s <= -1e8) continue;
      score[j] = s;
      idx.push(j);
    }
    bucketOrder(idx, score);
    let left = t.count;
    for (let at = 0; left > 0 && idx.length && at < idx.length * 4; at++) {
      const j = idx[at % idx.length]!;
      if (room[j]! <= 0) continue;
      const blk = town.blocks[j]!;
      // A parish needs its own churchyard block; a small one keeps a chapel among the houses.
      if (t.kind === "chapel" && !blk.church && blk.zone !== "dense" && blk.area > 1500 && blk.area < 7000 && allDry(blk.poly, ctx.dry)) {
        blk.church = true;
        blk.trades = [];
        room[j] = 0;
      } else if (!blk.church) {
        blk.trades.push({ name: t.name, kind: t.kind });
        room[j]!--;
      } else continue;
      left--;
    }
  }
}

/** Sort `idx` by score, high first, ties by index (stable). Linear: scores binned to 1/64 of their range. */
function bucketOrder(idx: number[], score: Float64Array): void {
  if (idx.length < 64) {
    idx.sort((a, b) => score[b]! - score[a]! || a - b);
    return;
  }
  let lo = Infinity, hi = -Infinity;
  for (const j of idx) {
    lo = Math.min(lo, score[j]!);
    hi = Math.max(hi, score[j]!);
  }
  const B = 1024, span = hi - lo || 1;
  const count = new Int32Array(B + 1);
  const bin = (j: number) => B - 1 - Math.min(B - 1, Math.floor(((score[j]! - lo) / span) * B));
  for (const j of idx) count[bin(j) + 1]!++;
  for (let b = 0; b < B; b++) count[b + 1]! += count[b]!;
  const out = new Array<number>(idx.length);
  for (const j of idx) out[count[bin(j)]!++] = j;
  for (let i = 0; i < out.length; i++) idx[i] = out[i]!;
}

function blockScore(kind: TradeKind, guild: Guild, b: FineBlock, f: { dn: number; onMain: boolean; wet: number; big: number; guild?: string }, h: number): number {
  if (b.zone === "farm" || b.zone === "military" || b.zone === "castle") return -1e9;
  const quarter = CRAFT.has(guild) && f.guild === guild ? 5 : 0;
  const posh = b.ward === "patriciate" ? 1 : 0;
  switch (kind) {
    case "dock": return f.wet < Infinity ? 10 - f.wet / 20 - f.dn + h : -1e9;
    case "school": return posh * 3 + f.big * 2 - Math.abs(f.dn - 0.5) * 3 + h * 0.5;
    case "hall": return (b.ward === "merchant" || b.ward === "market" ? 4 : 0) + f.big - f.dn * 8 + h * 0.3;
    case "chapel": return (b.zone === "inner" ? 2 : 0) + f.big * 2 - Math.abs(f.dn - 0.5) * 4 + h * 2;
    case "guard": return (f.onMain ? 3 : -3) + f.dn * 3 + h * 0.2;
    case "tannery": return (f.wet < 60 ? 4 : 0) + quarter * 0.6 + f.dn * 5 - posh * 4 + h * 0.3;
    case "pottery":
    case "brewery": return quarter + f.dn - posh * 3 + h * 0.6;
    case "smithy": return quarter + (f.onMain ? 1.5 : 0) - Math.abs(f.dn - 0.5) * 2 - posh * 3 + h * 0.6;
    case "tavern": return (f.onMain ? 3 : 0.3) + (b.ward === "merchant" || b.ward === "market" ? 1 : 0) - Math.abs(f.dn - 0.3) * 2.5 + h * 0.8;
    case "shop":
      return CRAFT.has(guild)
        ? quarter + (f.onMain ? 1 : 0) - f.dn * 0.5 - posh * 2 + h * 0.4
        : (b.ward === "merchant" || b.ward === "market" ? 3 : 0) + (f.onMain ? 2 : 0) - f.dn * (guild === "luxury" ? 3.5 : 1.5) - (b.zone === "dense" ? 2 : 0) + h * 0.4;
    case "mill": return -1e9;
  }
}

const TRADE_BUILDING: Record<TradeKind, BuildingKind> = {
  shop: "shop", smithy: "workshop", tannery: "workshop", pottery: "workshop", brewery: "workshop", mill: "workshop",
  tavern: "tavern", chapel: "chapel", guard: "guard", dock: "warehouse", hall: "hall", school: "school",
};

/** The block's trades take its houses (halls, schools, inns and warehouses the biggest); some get a back wing. */
function giveTrades(blk: FineBlock, out: FineBuilding[], r: () => number, dry: ((x: number, y: number) => boolean) | null): void {
  const homes = out.filter((b) => b.kind === "house" || b.kind === "cottage" || b.kind === "hovel");
  const area = (b: FineBuilding) => b.parts.reduce((s, p) => s + Math.abs(polyArea(p)), 0);
  for (const t of blk.trades) {
    if (!homes.length) break;
    const big = t.kind === "hall" || t.kind === "school" || t.kind === "dock" || t.kind === "tavern";
    let pick = Math.floor(r() * homes.length);
    if (big) {
      pick = 0;
      for (let j = 1; j < homes.length; j++) if (area(homes[j]!) > area(homes[pick]!)) pick = j;
    }
    const b = homes.splice(pick, 1)[0]!;
    b.kind = TRADE_BUILDING[t.kind];
    b.trade = t.name;
    if (big) b.storeys = Math.max(b.storeys, 2);
    // Inns and workshops: a wing or shed reaching into the courtyard behind.
    if ((t.kind === "tavern" || b.kind === "workshop") && b.parts[0]!.length === 8) {
      const q = b.parts[0]!;
      const fx = (q[0]! + q[2]!) / 2, fy = (q[1]! + q[3]!) / 2, bx = (q[4]! + q[6]!) / 2, by = (q[5]! + q[7]!) / 2;
      const dl = Math.hypot(bx - fx, by - fy);
      if (dl > 3 && r() < 0.8) {
        const w = Math.hypot(q[2]! - q[0]!, q[3]! - q[1]!) * 0.5;
        const ln = t.kind === "tavern" ? 8 : 5;
        // Behind the house is whichever end stays in the block, off the street, clear of the neighbours.
        for (const sg of [1, -1]) {
          const ux = (sg * (bx - fx)) / dl, uy = (sg * (by - fy)) / dl;
          const ox = sg > 0 ? bx : fx, oy = sg > 0 ? by : fy;
          const wing = rect(ox + ux * (ln / 2 - 0.3), oy + uy * (ln / 2 - 0.3), ux, uy, ln, Math.max(3, w));
          const probe = rect(ox + ux * (ln / 2 + 0.2), oy + uy * (ln / 2 + 0.2), ux, uy, ln - 0.6, Math.max(3, w) - 0.6);
          if (!pointsIn(wing, blk.poly) || (dry && !allDry(wing, dry)) || out.some((o) => o !== b && o.parts.some((op) => overlaps(op, probe)))) continue;
          b.parts.push(wing);
          break;
        }
      }
    }
  }
}

function peopleOf(b: FineBuilding): number {
  if (STONE.has(b.kind) || b.kind === "barn" || b.kind === "shed") return 0;
  let floor = 0;
  for (const p of b.parts) floor += Math.abs(polyArea(p));
  floor *= b.storeys;
  // Shopkeepers and craftsmen live above the shop; a warehouse holds few.
  const use = b.kind === "warehouse" ? 0.3 : b.kind === "shop" || b.kind === "workshop" || b.kind === "tavern" ? 0.8 : b.kind === "barracks" ? 1.4 : 1;
  return Math.max(1, Math.round((floor * use) / FLOOR_PER_PERSON));
}

// ---------- geometry helpers ----------

function longestEdge(p: number[]): { i: number; len: number; dx: number; dy: number } {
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

function perimeter(p: number[]): number {
  let s = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) s += Math.hypot(p[((i + 1) % n) * 2]! - p[i * 2]!, p[((i + 1) % n) * 2 + 1]! - p[i * 2 + 1]!);
  return s;
}

/** Cut off sharp corners (under ~65°): a wedge house there would be a long spike. */
function chamfer(p: number[]): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2]!, y = p[i * 2 + 1]!;
    const ax = p[((i + n - 1) % n) * 2]! - x, ay = p[((i + n - 1) % n) * 2 + 1]! - y;
    const bx = p[((i + 1) % n) * 2]! - x, by = p[((i + 1) % n) * 2 + 1]! - y;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-6 || lb < 1e-6 || (ax * bx + ay * by) / (la * lb) < 0.42) {
      out.push(x, y);
      continue;
    }
    const c = Math.min(7, la * 0.3, lb * 0.3);
    out.push(x + (ax / la) * c, y + (ay / la) * c, x + (bx / lb) * c, y + (by / lb) * c);
  }
  return out;
}

/** Point in a (possibly concave) ring. */
export function inRing(r: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A closed loop moved outward by a distance per edge (mitred, the mitre capped). */
function offsetLoop(p: number[], dist: (ax: number, ay: number, bx: number, by: number) => number): number[] {
  const n = p.length / 2;
  const sign = polyArea(p) > 0 ? 1 : -1; // outward normal of a positive loop is (dy, −dx)
  const lines = [];
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2]!, ay = p[i * 2 + 1]!, bx = p[((i + 1) % n) * 2]!, by = p[((i + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const dx = (bx - ax) / len, dy = (by - ay) / len, d = dist(ax, ay, bx, by) * sign;
    lines.push({ px: ax + dy * d, py: ay - dx * d, dx, dy, d: Math.abs(d) });
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = lines[(i + n - 1) % n]!, b = lines[i]!;
    const den = a.dx * b.dy - a.dy * b.dx;
    const vx = p[i * 2]!, vy = p[i * 2 + 1]!;
    if (Math.abs(den) < 1e-6) {
      out.push(b.px, b.py);
      continue;
    }
    const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / den;
    let x = a.px + a.dx * t, y = a.py + a.dy * t;
    const cap = Math.max(a.d, b.d) * 2;
    const m = Math.hypot(x - vx, y - vy);
    if (m > cap && m > 0) [x, y] = [vx + ((x - vx) / m) * cap, vy + ((y - vy) / m) * cap];
    out.push(x, y);
  }
  return out;
}

/** The wall or ring line, with what lies within it (the lane inside) and a coarse hull of what lies outside it. */
interface Ring {
  line: number[];
  inner: number[] | null;
  outer: number[];
}

/** A loop with its first point repeated at the end. */
function closed(p: number[]): number[] {
  return p.length >= 2 ? [...p, p[0]!, p[1]!] : p;
}

/** Call `f` every `step` metres along a polyline, with the direction there. */
function alongLine(pts: number[], step: number, f: (x: number, y: number, ux: number, uy: number) => void): void {
  let carry = step / 2;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]!, ay = pts[i + 1]!, bx = pts[i + 2]!, by = pts[i + 3]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let t = carry;
    for (; t < len; t += step) f(ax + ux * t, ay + uy * t, ux, uy);
    carry = t - len;
  }
}

/** Convex hull (ccw), rounded (Chaikin) and thinned to segments of 25+ m: the line of a town wall (W1). */
export function smoothHull(pts: number[]): number[] {
  const ps: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) ps.push([pts[i]!, pts[i + 1]!]);
  ps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of ps) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  let h = [...lower.slice(0, -1), ...upper.slice(0, -1)].flat();
  for (let it = 0; it < 3; it++) {
    const n = h.length / 2, next: number[] = [];
    for (let i = 0; i < n; i++) {
      const ax = h[i * 2]!, ay = h[i * 2 + 1]!, bx = h[((i + 1) % n) * 2]!, by = h[((i + 1) % n) * 2 + 1]!;
      next.push(ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25, ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75);
    }
    h = next;
  }
  const minSeg = Math.max(25, perimeter(h) / 160);
  const out: number[] = [h[0]!, h[1]!];
  for (let i = 2; i < h.length; i += 2) if (Math.hypot(h[i]! - out[out.length - 2]!, h[i + 1]! - out[out.length - 1]!) >= minSeg) out.push(h[i]!, h[i + 1]!);
  return ccw(out.length >= 6 ? out : h);
}

/** A convex polygon with a few vertices (one per ~120 m) that contains `p` (convex): cheap to cut blocks with. */
function coarse(p: number[]): number[] {
  const n = p.length / 2;
  const m = Math.max(8, Math.min(64, Math.round(perimeter(p) / 120)));
  if (m >= n) return p;
  const lines: { px: number; py: number; dx: number; dy: number }[] = [];
  for (let j = 0; j < m; j++) {
    const a = Math.floor((j * n) / m), b = Math.floor(((j + 1) * n) / m);
    const ax = p[a * 2]!, ay = p[a * 2 + 1]!, bx = p[(b % n) * 2]!, by = p[(b % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const dx = (bx - ax) / len, dy = (by - ay) / len, ox = dy, oy = -dx; // outward
    let push = 0;
    for (let i = a; i <= b; i++) push = Math.max(push, (p[(i % n) * 2]! - ax) * ox + (p[(i % n) * 2 + 1]! - ay) * oy);
    lines.push({ px: ax + ox * push, py: ay + oy * push, dx, dy });
  }
  const out: number[] = [];
  for (let j = 0; j < m; j++) {
    const a = lines[(j + m - 1) % m]!, b = lines[j]!;
    const den = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / den;
    out.push(a.px + a.dx * t, a.py + a.dy * t);
  }
  return ccw(out);
}

/** The part of convex `p` inside convex `c` (null if none worth keeping). */
function clipConvex(p: number[], c: number[]): number[] | null {
  let rest = p;
  const n = c.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = c[i * 2]!, ay = c[i * 2 + 1]!, bx = c[((i + 1) % n) * 2]!, by = c[((i + 1) % n) * 2 + 1]!;
    rest = splitConvex(rest, ax, ay, bx - ax, by - ay)[0];
    if (rest.length < 6) return null;
  }
  const q = cleanPoly(rest);
  return q.length >= 6 && Math.abs(polyArea(q)) > 30 ? ccw(q) : null;
}

/** On (or in the ditch beside) the town wall's line. */
function onWall(town: FineTown, ctx: Ctx, x: number, y: number): boolean {
  void town;
  return ctx.wallSegs.length > 0 && distToSegs(ctx.wallSegs, x, y) < WALL_THICKNESS / 2 + 0.4;
}

/**
 * A door for each building (A1): just outside the longest free side of it, the street side first (outside `block`),
 * then a courtyard. Free: `open` there and no other building. Buildings that get none are left out (but not
 * fortifications, which have none).
 */
/**
 * Ground of a block that can be walked to from the street round it (A1): the block and a margin rastered at
 * 0.5 m, its buildings and `open`-failing cells blocked, flooded from outside the block. A door opens only onto
 * reached ground, so no house faces a sealed courtyard or a gap between back-to-back rows.
 */
function blockReach(poly: number[], bs: FineBuilding[], open: ((x: number, y: number) => boolean) | null): (x: number, y: number) => boolean {
  const C = 0.5, M = 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    x0 = Math.min(x0, poly[i]!);
    x1 = Math.max(x1, poly[i]!);
    y0 = Math.min(y0, poly[i + 1]!);
    y1 = Math.max(y1, poly[i + 1]!);
  }
  x0 -= M;
  y0 -= M;
  const w = Math.ceil((x1 + M - x0) / C), h = Math.ceil((y1 + M - y0) / C);
  const cells = new Uint8Array(w * h).fill(1);
  for (const b of bs) for (const p of b.parts) {
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      a0 = Math.min(a0, p[i]!);
      a1 = Math.max(a1, p[i]!);
      b0 = Math.min(b0, p[i + 1]!);
      b1 = Math.max(b1, p[i + 1]!);
    }
    const i0 = Math.max(0, Math.floor((a0 - x0) / C)), i1 = Math.min(w - 1, Math.floor((a1 - x0) / C));
    const j0 = Math.max(0, Math.floor((b0 - y0) / C)), j1 = Math.min(h - 1, Math.floor((b1 - y0) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (pointInConvex(p, x0 + (i + 0.5) * C, y0 + (j + 0.5) * C)) cells[j * w + i] = 0;
  }
  // A way must be wide enough to walk (about a metre): grow the buildings by a cell.
  const solid = cells.slice();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = j * w + i;
    if (solid[c] && ((i > 0 && !solid[c - 1]) || (i < w - 1 && !solid[c + 1]) || (j > 0 && !solid[c - w]) || (j < h - 1 && !solid[c + w]))) cells[c] = 0;
  }
  const queue = new Int32Array(w * h);
  let qn = 0;
  // Water or wall inside the block, sampled every 2 m (the map's water is far coarser than that).
  const G = 4, gw = Math.ceil(w / G), shut = open ? new Int8Array(gw * Math.ceil(h / G)).fill(-1) : null;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = j * w + i;
    if (!cells[c]) continue;
    const x = x0 + (i + 0.5) * C, y = y0 + (j + 0.5) * C;
    if (!pointInConvex(poly, x, y)) {
      cells[c] = 2;
      queue[qn++] = c;
    } else if (shut) {
      const g = ((j / G) | 0) * gw + ((i / G) | 0);
      if (shut[g] === -1) shut[g] = open!(x0 + (((i / G) | 0) + 0.5) * G * C, y0 + (((j / G) | 0) + 0.5) * G * C) ? 0 : 1;
      if (shut[g]) cells[c] = 0;
    }
  }
  const n = w * h;
  const visit = (d: number) => {
    if (cells[d] === 1) {
      cells[d] = 2;
      queue[qn++] = d;
    }
  };
  for (let q = 0; q < qn; q++) {
    const c = queue[q]!, i = c % w;
    if (i > 0) visit(c - 1);
    if (i < w - 1) visit(c + 1);
    if (c >= w) visit(c - w);
    if (c + w < n) visit(c + w);
  }
  return (x, y) => {
    const i = Math.floor((x - x0) / C), j = Math.floor((y - y0) / C);
    return i < 0 || j < 0 || i >= w || j >= h || cells[j * w + i] === 2;
  };
}

function giveDoors(bs: FineBuilding[], block: number[] | null, open: (x: number, y: number) => boolean): FineBuilding[] {
  const disc = bs.map((b) => radiusOf(b.parts[0]!));
  const blocked = (x: number, y: number) => {
    for (let j = 0; j < bs.length; j++) {
      const d = disc[j]!;
      if ((x - d.x) ** 2 + (y - d.y) ** 2 > (d.rad + 12) ** 2 && bs[j]!.parts.length === 1) continue;
      for (const q of bs[j]!.parts) if (pointInConvex(q, x, y)) return true;
    }
    return false;
  };
  return bs.filter((b) => {
    if (NO_DOOR.has(b.kind)) return true;
    // Candidate doors, best first: onto the street, on the main part, on a long wall.
    const cand: { x: number; y: number; nx: number; ny: number; s: number }[] = [];
    b.parts.forEach((q, pi) => {
      const n = q.length / 2;
      for (let i = 0; i < n; i++) {
        const ax = q[i * 2]!, ay = q[i * 2 + 1]!, bx = q[((i + 1) % n) * 2]!, by = q[((i + 1) % n) * 2 + 1]!;
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1.2) continue;
        const nx = (by - ay) / len, ny = -(bx - ax) / len;
        const x = (ax + bx) / 2 + nx * 0.7, y = (ay + by) / 2 + ny * 0.7;
        cand.push({ x, y, nx, ny, s: (block && !pointInConvex(block, x, y) ? 1000 : 0) + (pi === 0 ? 100 : 0) + len });
      }
    });
    cand.sort((a, c) => c.s - a.s);
    // Room to step out: free ground 0.7 m and 1.4 m from the wall (not a seam between two houses).
    const d = cand.find((c) => !blocked(c.x, c.y) && !blocked(c.x + c.nx * 0.7, c.y + c.ny * 0.7) && open(c.x + c.nx * 0.5, c.y + c.ny * 0.5));
    if (!d) return false;
    b.door = [d.x, d.y];
    return true;
  });
}

/** Drop vertices closer than 1 m to the previous one (short edges break insets). */
function cleanPoly(p: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    if (out.length >= 2 && Math.hypot(p[i]! - out[out.length - 2]!, p[i + 1]! - out[out.length - 1]!) < 1) continue;
    out.push(p[i]!, p[i + 1]!);
  }
  if (out.length >= 6 && Math.hypot(out[0]! - out[out.length - 2]!, out[1]! - out[out.length - 1]!) < 1) out.splice(-2);
  return out.length >= 6 ? out : p;
}

/** Each inner edge runs the same way as its outer edge (the inset did not fold). */
function sameWay(p: number[], q: number[]): boolean {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ox = p[j * 2]! - p[i * 2]!, oy = p[j * 2 + 1]! - p[i * 2 + 1]!;
    const ix = q[j * 2]! - q[i * 2]!, iy = q[j * 2 + 1]! - q[i * 2 + 1]!;
    if (ox * ix + oy * iy <= 0.5) return false;
  }
  return true;
}

function pointsIn(q: number[], p: number[]): boolean {
  for (let i = 0; i < q.length; i += 2) if (!pointInConvex(p, q[i]!, q[i + 1]!)) return false;
  return true;
}

function overlaps(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i += 2) if (pointInConvex(b, a[i]!, a[i + 1]!)) return true;
  for (let i = 0; i < b.length; i += 2) if (pointInConvex(a, b[i]!, b[i + 1]!)) return true;
  return false;
}

function scatter(p: number[], n: number, r: () => number, out: number[]): void {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    minX = Math.min(minX, p[i]!);
    maxX = Math.max(maxX, p[i]!);
    minY = Math.min(minY, p[i + 1]!);
    maxY = Math.max(maxY, p[i + 1]!);
  }
  for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
    const x = minX + (maxX - minX) * r(), y = minY + (maxY - minY) * r();
    if (pointInConvex(p, x, y)) {
      out.push(x, y);
      k++;
    }
  }
}

function radiusOf(p: number[]): { x: number; y: number; rad: number } {
  const c = centroid(p);
  let rad = 0;
  for (let i = 0; i < p.length; i += 2) rad = Math.max(rad, Math.hypot(p[i]! - c.x, p[i + 1]! - c.y));
  return { x: c.x, y: c.y, rad };
}

/** A building on the town wall or a main road is not built. */
function blocked(b: FineBuilding, ctx: Ctx): boolean {
  for (const p of b.parts) {
    const { x, y, rad } = radiusOf(p);
    if (ctx.wallSegs.length && distToSegs(ctx.wallSegs, x, y) < rad + WALL_THICKNESS / 2 + 1) return true;
    for (const rs of ctx.roadSegs) if (distToSegs(rs.segs, x, y) < rad * 0.7 + rs.half) return true;
  }
  return false;
}

/** As `blocked`, but its own road is fine (roadside houses stand beside it, not on it). */
function blockedBy(b: FineBuilding, ctx: Ctx, own: number[]): boolean {
  const { x, y, rad } = radiusOf(b.parts[0]!);
  if (ctx.wallSegs.length && distToSegs(ctx.wallSegs, x, y) < rad + WALL_THICKNESS / 2 + 6) return true;
  const mine = distToLine(own, x, y);
  for (const rs of ctx.roadSegs) {
    const d = distToSegs(rs.segs, x, y);
    if (d < rad * 0.5 + rs.half && d < mine - 0.5) return true;
  }
  return false;
}

function toSegs(pts: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < pts.length; i += 2) out.push(pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!);
  return out;
}

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
}

function distToSegs(s: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < s.length; i += 4) best = Math.min(best, segDist(x, y, s[i]!, s[i + 1]!, s[i + 2]!, s[i + 3]!));
  return best;
}

function distToLine(l: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 2) best = Math.min(best, segDist(x, y, l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!));
  return best;
}

function segX(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): { x: number; y: number } | null {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den, u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: ax + rx * t, y: ay + ry * t } : null;
}

/** A line up to `reach` metres from the centre (cut where it crosses). */
function clipLine(p: number[], reach: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i]!, y = p[i + 1]!, d = Math.hypot(x, y);
    if (out.length >= 2 && d > reach) {
      const px = out[out.length - 2]!, py = out[out.length - 1]!, pd = Math.hypot(px, py);
      const t = Math.max(0, Math.min(1, (reach - pd) / Math.max(1e-6, d - pd)));
      out.push(px + (x - px) * t, py + (y - py) * t);
      break;
    }
    out.push(x, y);
  }
  return out;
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

const FIELD_REACH = 320;

/** Distance to water (metres, 8-way steps on a grid) over a square of half-side `half`; Infinity past FIELD_REACH. */
function waterField(half: number, dry: (x: number, y: number) => boolean): (x: number, y: number, slack?: number) => number {
  const ext = half + FIELD_REACH;
  const step = Math.max(12, ext / 400); // a metropolis gets a coarser field
  const n = Math.ceil((ext * 2) / step) + 1;
  const dist = new Float64Array(n * n).fill(Infinity);
  const queue: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (!dry(-ext + i * step, -ext + j * step)) {
      dist[j * n + i] = 0;
      queue.push(j * n + i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!, i = c % n, j = (c / n) | 0, d = dist[c]!;
    if (d >= FIELD_REACH) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const e = d + (di && dj ? step * 1.414 : step);
      if (e < dist[b * n + a]!) {
        dist[b * n + a] = e;
        queue.push(b * n + a);
      }
    }
  }
  return (x, y, slack = 0) => {
    const i = Math.round((x + ext) / step), j = Math.round((y + ext) / step);
    if (i < 0 || j < 0 || i >= n || j >= n) return Infinity;
    const d = dist[j * n + i]! - slack;
    return d <= FIELD_REACH ? Math.max(0, d) : Infinity;
  };
}
