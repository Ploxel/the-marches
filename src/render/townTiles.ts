// A town at real scale on the RPG's grid: 1 tile = 1 m, every street, wall and building on tile lines
// (axis-aligned, roads and ward edges also at 45°). The map plan gives only the skeleton: its wards (snapped to
// the grid), its main roads, the wall and the square. Everything else is cut on the raster:
//   districts → blocks by recursive cuts (streets 3–6 m, alleys 2 m, the odd dog-leg), left-over scraps become
//   small squares; blocks → houses as rectangles on every frontage (narrow fronts, deep plots, CITY-MORPHOLOGY),
//   courtyards with a gateway; landmarks from templates: square with town hall and market hall, cathedral close,
//   parish churches (about one per 4–8,000 people), friaries and an abbey, castle, wall with towers, gates and
//   ditch, windmills, cottages along the roads, fields round about.
// Districts are built on demand, so a metropolis costs only what is looked at. Pure and deterministic: no Pixi,
// no DOM. The same raster is what the RPG would load and what NPCs would path on.
import { polyArea, rng, type WardKind } from "./townPlan";
import { closeWard, inRing, smoothHull, standingWards, zoneOf, type FineInput, type Zone } from "./townFine";
import type { TradeKind } from "../sim/game/towns";

/** Ground of a tile. */
export const T = {
  GRASS: 0, WATER: 1, ROAD: 2, STREET: 3, ALLEY: 4, PLAZA: 5, YARD: 6, GARDEN: 7, FIELD: 8, WALL: 9, DITCH: 10,
  BRIDGE: 11, QUAY: 12, BUILDING: 13, CHURCHYARD: 14, LANE: 15, FIELD2: 16, HEDGE: 17,
  /** Unpaved road out in the country; a farm track between the fields. */
  DIRT: 18, TRACK: 19,
  /** A timber bridge (country roads); BRIDGE is stone. */
  WOODBRIDGE: 23,
  /** A well (2×2) and a fountain (in squares): street furniture that blocks the way. */
  WELL: 20, FOUNTAIN: 21,
  /** Fallow strip and meadow (walkable grass, but read as farmland). */
  FALLOW: 22,
} as const;
export type Ground = (typeof T)[keyof typeof T];
/** Public ways: a door must open onto one (or a yard reached from one). */
/** Country ground the town builds over. */
const OPEN = new Set<number>([T.GRASS, T.FIELD, T.FIELD2, T.HEDGE, T.TRACK, T.FALLOW]);
const WAY = new Set<number>([T.ROAD, T.STREET, T.ALLEY, T.PLAZA, T.LANE, T.QUAY, T.BRIDGE, T.DIRT, T.TRACK, T.WOODBRIDGE]);
/** Ground nobody walks on. */
export const SOLID = new Set<number>([T.WATER, T.WALL, T.DITCH, T.BUILDING, T.WELL, T.FOUNTAIN]);

/**
 * The building catalogue: one row per kind. Adding a kind = a row here (and a rule that places it).
 * stone: masonry (drawn grey, no lodgers); door: has its own door; lit: chance of a light at night; roof: colour;
 * group: how the catalogue sorts it.
 */
export const BUILDING_TYPES = {
  house: { label: "Row house", group: "homes", stone: false, door: true, lit: 0.5, roof: 0xa8604a },
  hovel: { label: "Hovel", group: "homes", stone: false, door: true, lit: 0.3, roof: 0x9a7f60 },
  cottage: { label: "Cottage", group: "homes", stone: false, door: true, lit: 0.4, roof: 0xb48c58 },
  townhouse: { label: "Merchant's house", group: "homes", stone: false, door: true, lit: 0.6, roof: 0xa35a48 },
  farmhouse: { label: "Farmhouse", group: "homes", stone: false, door: true, lit: 0.5, roof: 0xb08a58 },
  shop: { label: "Shop", group: "trade", stone: false, door: true, lit: 0.45, roof: 0xb4674a },
  workshop: { label: "Workshop", group: "trade", stone: false, door: true, lit: 0.3, roof: 0x8d5c40 },
  tavern: { label: "Inn / tavern", group: "trade", stone: false, door: true, lit: 1, roof: 0xbf7f3e },
  warehouse: { label: "Warehouse", group: "trade", stone: false, door: true, lit: 0.08, roof: 0x7d6a54 },
  watermill: { label: "Watermill", group: "trade", stone: false, door: true, lit: 0.2, roof: 0x9a7b55 },
  windmill: { label: "Windmill", group: "trade", stone: false, door: true, lit: 0, roof: 0xd7d0c0 },
  granary: { label: "Granary", group: "trade", stone: false, door: true, lit: 0.05, roof: 0xa0804e },
  barn: { label: "Barn", group: "trade", stone: false, door: false, lit: 0, roof: 0x96784c },
  shed: { label: "Shed", group: "trade", stone: false, door: false, lit: 0, roof: 0x8a7458 },
  townhall: { label: "Town hall", group: "civic", stone: true, door: true, lit: 0.5, roof: 0x9a8f86 },
  markethall: { label: "Market hall", group: "civic", stone: true, door: true, lit: 0.15, roof: 0xa98b6a },
  guildhall: { label: "Guildhall", group: "civic", stone: true, door: true, lit: 0.4, roof: 0x9c8a7a },
  courthouse: { label: "Courthouse & gaol", group: "civic", stone: true, door: true, lit: 0.3, roof: 0x8f8a84 },
  hospital: { label: "Hospital", group: "civic", stone: true, door: true, lit: 0.8, roof: 0x9b9890 },
  customs: { label: "Customs house", group: "civic", stone: true, door: true, lit: 0.3, roof: 0x8a8e86 },
  mint: { label: "Mint", group: "civic", stone: true, door: true, lit: 0.5, roof: 0x8c8478 },
  school: { label: "School", group: "civic", stone: true, door: true, lit: 0.3, roof: 0x96908a },
  bathhouse: { label: "Bathhouse", group: "civic", stone: true, door: true, lit: 0.6, roof: 0x8d9aa0 },
  church: { label: "Parish church", group: "church", stone: true, door: true, lit: 0.35, roof: 0x8e949c },
  friary: { label: "Friary", group: "church", stone: true, door: true, lit: 0.5, roof: 0x939aa1 },
  abbey: { label: "Abbey", group: "church", stone: true, door: true, lit: 0.6, roof: 0x8c939b },
  cathedral: { label: "Cathedral", group: "church", stone: true, door: true, lit: 0.7, roof: 0x868d97 },
  keep: { label: "Keep", group: "defence", stone: true, door: true, lit: 0.8, roof: 0x777d85 },
  castlehall: { label: "Castle hall", group: "defence", stone: true, door: true, lit: 0.9, roof: 0x858b93 },
  curtain: { label: "Curtain wall", group: "defence", stone: true, door: false, lit: 0, roof: 0x6f757c },
  tower: { label: "Tower", group: "defence", stone: true, door: false, lit: 0.25, roof: 0x7b8189 },
  gatehouse: { label: "Gatehouse", group: "defence", stone: true, door: false, lit: 1, roof: 0x737980 },
  barracks: { label: "Barracks", group: "defence", stone: false, door: true, lit: 0.7, roof: 0x8a4f42 },
} as const satisfies Record<string, { label: string; group: string; stone: boolean; door: boolean; lit: number; roof: number }>;
export type TileKind = keyof typeof BUILDING_TYPES;
export const STONE_KINDS = new Set<TileKind>((Object.keys(BUILDING_TYPES) as TileKind[]).filter((k) => BUILDING_TYPES[k].stone));
/** Buildings without a door of their own (entered through something else, or not at all). */
export const NO_DOOR_KINDS = new Set<TileKind>((Object.keys(BUILDING_TYPES) as TileKind[]).filter((k) => !BUILDING_TYPES[k].door));

export interface TileBuilding {
  /** Rectangles x, y, w, h (tiles, from the town centre). The first is the main body. */
  rects: number[];
  kind: TileKind;
  storeys: number;
  people: number;
  trade?: string;
  /** The walkable tile in front of the door. */
  door: [number, number] | null;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Ward {
  poly: number[];
  kind: WardKind;
  zone: Zone;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Centre (metres). */
  cx: number;
  cy: number;
  area: number;
  church: "parish" | "friary" | "abbey" | null;
  /** Holds the square, the cathedral close or the castle (no parish church there). */
  role?: "plaza" | "close" | "castle";
  trades: { name: string; kind: TradeKind }[];
  /** Public buildings this ward holds (guildhall, courthouse, hospital…). */
  civic: TileKind[];
}

export type RoofKind = "tile" | "thatch" | "slate" | "shingle";
export interface TownStyle {
  roof: RoofKind;
  roundTowers: boolean;
}

export interface TileTown {
  /** Metres per map tile, and the map point at the centre. */
  k: number;
  cx: number;
  cy: number;
  population: number;
  capacity: number;
  /** Every district built (small towns); otherwise capacity is estimated. */
  complete: boolean;
  /** Extent in tiles (metres from the centre), the country round included. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Radius of the built-up town (m). */
  radius: number;
  /** How far out the town's farmland reaches (m from the centre); meadow and woods beyond. */
  fields: number;
  /** Regional look (from the seed for now; later from the map's culture and biome). */
  style: TownStyle;
  wards: Ward[];
  roads: { pts: number[]; width: number; ring?: boolean }[];
  /** Bridges square to the grid where a 45° road crosses water: the deck, and road links from the road to its ends. */
  bridges: { r: Rect; links: number[]; width: number }[];
  wall: { line: number[]; gates: { x: number; y: number }[] } | null;
  plaza: Rect | null;
  squares: Rect[];
  landmarks: TileBuilding[];
  /** Reserved grounds of landmarks (cathedral close, castle bailey…), stamped before the districts. */
  grounds: { r: Rect; g: Ground }[];
  /** Street furniture on the squares (fountains, wells), stamped over them. */
  features: { r: Rect; g: Ground }[];
}

/** A window of tiles: ground, building index per tile (−1 none), the buildings, trees (x, y pairs). */
export interface Raster {
  x0: number;
  y0: number;
  w: number;
  h: number;
  g: Uint8Array;
  b: Int32Array;
  bs: TileBuilding[];
  trees: number[];
}

// ---------- measures ----------

const WALL_HALF = 1.5;
const WALL_LANE = 4;
const DITCH_GAP = 2;
const DITCH = 6;
const FLOOR_PER_PERSON = 18;
/** Towns whose wards cover more tiles than this build districts on demand. */
const EAGER_TILES = 4e6;

interface ZoneRule {
  /** Block area (tiles) range. */
  block: [number, number];
  /** First street width, and the narrowest cut. */
  street: number;
  narrow: number;
  front: [number, number];
  depth: [number, number];
  storeys: [number, number];
  style: "terrace" | "detached" | "farm" | "barracks";
  home: TileKind;
  /** Chance a house gets a back wing. */
  wing: number;
}

const ZONES: Record<Zone, ZoneRule> = {
  core: { block: [1600, 3600], street: 6, narrow: 3, front: [5, 8], depth: [9, 13], storeys: [2, 4], style: "terrace", home: "house", wing: 0.35 },
  inner: { block: [1200, 3000], street: 5, narrow: 3, front: [5, 8], depth: [8, 11], storeys: [1, 3], style: "terrace", home: "house", wing: 0.3 },
  dense: { block: [500, 1100], street: 4, narrow: 2, front: [4, 6], depth: [6, 9], storeys: [1, 2], style: "terrace", home: "hovel", wing: 0 },
  close: { block: [1400, 3200], street: 5, narrow: 3, front: [6, 9], depth: [9, 12], storeys: [2, 3], style: "terrace", home: "house", wing: 0.3 },
  castle: { block: [1400, 3200], street: 5, narrow: 3, front: [6, 9], depth: [8, 11], storeys: [1, 2], style: "terrace", home: "house", wing: 0.2 },
  outer: { block: [2500, 6000], street: 4, narrow: 3, front: [6, 9], depth: [6, 8], storeys: [1, 2], style: "detached", home: "cottage", wing: 0.2 },
  farm: { block: [8000, 20000], street: 4, narrow: 4, front: [9, 12], depth: [7, 9], storeys: [1, 1], style: "farm", home: "farmhouse", wing: 0 },
  military: { block: [3000, 6000], street: 6, narrow: 4, front: [18, 30], depth: [8, 10], storeys: [1, 2], style: "barracks", home: "barracks", wing: 0 },
};
/** People per m² of ward ground, by zone (measured on generated towns; solves the scale in one step). */
const DENSITY: Record<Zone, number> = { core: 0.056, inner: 0.047, dense: 0.033, close: 0.034, castle: 0.027, outer: 0.017, farm: 0.003, military: 0.043 };

const between = (r: () => number, [a, b]: [number, number]) => a + Math.floor(r() * (b - a + 1));

// ---------- grid geometry ----------

/** a → b on the grid: a 45° run then a straight one (or the reverse), the same tiles whichever end it starts from. */
function octiPath(ax: number, ay: number, bx: number, by: number): number[] {
  const flip = ax > bx || (ax === bx && ay > by);
  const [px, py, qx, qy] = flip ? [bx, by, ax, ay] : [ax, ay, bx, by];
  const dx = qx - px, dy = qy - py, d = Math.min(Math.abs(dx), Math.abs(dy));
  const kx = px + Math.sign(dx) * d, ky = py + Math.sign(dy) * d;
  const path = kx === px && ky === py ? [px, py, qx, qy] : kx === qx && ky === qy ? [px, py, qx, qy] : [px, py, kx, ky, qx, qy];
  if (!flip) return path;
  const rev: number[] = [];
  for (let i = path.length - 2; i >= 0; i -= 2) rev.push(path[i]!, path[i + 1]!);
  return rev;
}

/** A closed polygon (rounded to whole metres) with every edge on the grid's 8 directions. */
function octiPoly(p: number[]): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const seg = octiPath(Math.round(p[i * 2]!), Math.round(p[i * 2 + 1]!), Math.round(p[((i + 1) % n) * 2]!), Math.round(p[((i + 1) % n) * 2 + 1]!));
    for (let j = 0; j < seg.length - 2; j += 2) out.push(seg[j]!, seg[j + 1]!);
  }
  return dedupe(out);
}

/** A closed loop on the grid's directions that bulges outward (for the wall round a convex hull, ccw). */
function octiLoop(p: number[]): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const ax = Math.round(p[i * 2]!), ay = Math.round(p[i * 2 + 1]!), bx = Math.round(p[((i + 1) % n) * 2]!), by = Math.round(p[((i + 1) % n) * 2 + 1]!);
    const dx = bx - ax, dy = by - ay, d = Math.min(Math.abs(dx), Math.abs(dy));
    const k1 = [ax + Math.sign(dx) * d, ay + Math.sign(dy) * d], k2 = [bx - Math.sign(dx) * d, by - Math.sign(dy) * d];
    // The knee that bulges outward (outside the loop), so the line contains what it goes round.
    const k = insidePoly(p, k1[0]!, k1[1]!) ? k2 : k1;
    out.push(ax, ay);
    if (!(k[0] === ax && k[1] === ay) && !(k[0] === bx && k[1] === by)) out.push(k[0]!, k[1]!);
  }
  return dedupe(out);
}

/** Drop repeated points and points in the middle of a straight run. */
/** Douglas–Peucker: drop the points of an open line that stray less than `tol` from it. */
function straighten(p: number[], tol: number): number[] {
  const n = p.length / 2;
  if (n < 3) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const ax = p[a * 2]!, ay = p[a * 2 + 1]!, dx = p[b * 2]! - ax, dy = p[b * 2 + 1]! - ay, l = Math.hypot(dx, dy) || 1;
    let far = -1, fd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((p[i * 2]! - ax) * dy - (p[i * 2 + 1]! - ay) * dx) / l;
      if (d > fd) [far, fd] = [i, d];
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push(a, far, far, b);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2]!, p[i * 2 + 1]!);
  return out;
}

function dedupe(p: number[]): number[] {
  let pts: number[] = [];
  for (let i = 0; i < p.length; i += 2) if (!pts.length || pts[pts.length - 2] !== p[i] || pts[pts.length - 1] !== p[i + 1]) pts.push(p[i]!, p[i + 1]!);
  if (pts.length > 2 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1]) pts = pts.slice(0, -2);
  for (let changed = true; changed && pts.length > 6; ) {
    changed = false;
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const cr = (pts[i * 2]! - pts[a * 2]!) * (pts[b * 2 + 1]! - pts[i * 2 + 1]!) - (pts[i * 2 + 1]! - pts[a * 2 + 1]!) * (pts[b * 2]! - pts[i * 2]!);
      if (cr === 0) {
        pts.splice(i * 2, 2);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** The part of polygon `p` on one side of the line x = c (vertical) or y = c: side −1 below c, +1 above. */
function clipHalf(p: number[], vertical: boolean, c: number, side: number): number[] {
  const out: number[] = [];
  const n = p.length / 2;
  const val = (i: number) => (vertical ? p[i * 2]! : p[i * 2 + 1]!) - c;
  const inn = (i: number) => side * val(i) >= 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = inn(i), b = inn(j);
    if (a) out.push(p[i * 2]!, p[i * 2 + 1]!);
    if (a !== b) {
      const t = val(i) / (val(i) - val(j));
      out.push(Math.round(p[i * 2]! + (p[j * 2]! - p[i * 2]!) * t), Math.round(p[i * 2 + 1]! + (p[j * 2 + 1]! - p[i * 2 + 1]!) * t));
    }
  }
  return dedupe(out);
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function segX(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): { x: number; y: number } | null {
  const r1 = bx - ax, r2 = by - ay, s1 = dx - cx, s2 = dy - cy, den = r1 * s2 - r2 * s1;
  if (!den) return null;
  const t = ((cx - ax) * s2 - (cy - ay) * s1) / den, u = ((cx - ax) * r2 - (cy - ay) * r1) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: ax + r1 * t, y: ay + r2 * t } : null;
}

function bbox(p: number[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    y0 = Math.min(y0, p[i + 1]!);
    y1 = Math.max(y1, p[i + 1]!);
  }
  return { x0, y0, x1, y1 };
}

function insidePoly(p: number[], x: number, y: number): boolean {
  let c = false;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2]!, yi = p[i * 2 + 1]!, xj = p[j * 2]!, yj = p[j * 2 + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const rect = (x: number, y: number, w: number, h: number): number[] => [Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
/** A tower `s` m across: square, or round (an octagon on the grid: two crossed rects). */
const towerRects = (x: number, y: number, s: number, round: boolean): number[] => {
  if (!round || s < 5) return rect(x, y, s, s);
  const c = Math.max(1, Math.round(s * 0.22));
  return [...rect(x + c, y, s - 2 * c, s), ...rect(x, y + c, s, s - 2 * c)];
};

// ---------- the town ----------

interface Ctx {
  input: FineInput;
  /** Dry ground at a metre point. */
  dry: (x: number, y: number) => boolean;
  built: (District | undefined)[];
  /** Ward edges shared with another ward (key "x,y,x,y" in path order and reversed). */
  shared: Set<string>;
  seed: number;
}
const CTX = new WeakMap<TileTown, Ctx>();

interface District {
  r: Raster;
  /** Tiles this district fills (its interior). */
  own: Uint8Array;
  people: number;
}

/** A town's look from its seed alone, until the map's culture and biome choose it. */
export function styleOf(seed: number): TownStyle {
  const roofs: RoofKind[] = ["tile", "tile", "thatch", "slate", "shingle"];
  return { roof: roofs[Math.floor(hash(seed, 3, 71) * roofs.length)]!, roundTowers: hash(seed, 5, 73) < 0.5 };
}

/** The town on the tile grid, sized for `population`. */
/** What the tile town is made from: the map plan's input, and optionally its regional style. */
/** Metres per map tile for a hamlet when none is given (about what a small town's density gives). */
export const HAMLET_K = 140;
const isHamlet = (input: FineInput) => !input.profile && input.population < 250;

export type TileInput = FineInput & {
  style?: TownStyle;
  /** Metres per map tile, fixed (hamlets: their plans are too small to size them by); otherwise from the density. */
  k?: number;
};

export function tileTown(input: TileInput): TileTown {
  const { plan } = input;
  // A hamlet (no trades, a few hundred people at most) is a cluster of farmsteads on its road: no wards, no square.
  const hamlet = isHamlet(input);
  const standing = hamlet ? [] : standingWards(input);
  const pop = input.population;
  const close = closeWard(input, standing);
  let far = 0;
  for (const p of standing) far = Math.max(far, Math.hypot(plan.patches[p]!.x - plan.x, plan.patches[p]!.y - plan.y));
  // Scale in one step: each ward's ground holds its zone's people per m².
  let need = 0;
  const zones = standing.map((p) => {
    const pt = plan.patches[p]!;
    const dn = Math.min(1, Math.hypot(pt.x - plan.x, pt.y - plan.y) / Math.max(1e-6, far));
    const z: Zone = p === plan.plaza ? "core" : p === close ? "close" : zoneOf(pt.ward, dn, pop);
    need += Math.abs(polyArea(pt.poly)) * DENSITY[z];
    return z;
  });
  let k = input.k ?? (hamlet ? HAMLET_K : standing.length ? Math.max(15, Math.sqrt(pop / Math.max(1e-9, need))) : 250);
  let town = layout(input, standing, zones, k, close);
  const fixedK = input.k !== undefined;
  // The cottages along the roads and the landmarks house people too: the wards make up the rest.
  let fixed0 = 0;
  for (const b of town.landmarks) fixed0 += b.people;
  if (!fixedK && fixed0 > pop * 0.02 && fixed0 < pop * 0.6) {
    k = Math.max(15, k * Math.sqrt((pop - fixed0) / pop));
    town = layout(input, standing, zones, k, close);
  }
  let tiles = 0;
  for (const w of town.wards) tiles += (w.x1 - w.x0) * (w.y1 - w.y0);
  const count = (t: TileTown) => {
    let n = 0;
    for (const b of t.landmarks) n += b.people;
    for (let i = 0; i < t.wards.length; i++) if (t.wards[i]!.poly.length >= 6) n += districtOf(t, i).people;
    return n;
  };
  let fixed = 0;
  for (const b of town.landmarks) fixed += b.people;
  if (tiles <= EAGER_TILES) {
    town.capacity = count(town);
    town.complete = true;
    // Built whole, so measured: one correction if the zones' densities were off for this town.
    // Up to two tries: a small town's layout can jump when k moves (a block more or less).
    // Once over and once under: split the difference.
    let kb = k, over = town.capacity > pop ? k : 0, under = town.capacity <= pop ? k : 0;
    for (let n = 0; n < 2 && !fixedK && Math.abs(town.capacity / pop - 1) > 0.08 && town.capacity > fixed && pop > fixed; n++) {
      const kk = over && under ? Math.sqrt(over * under) : Math.max(15, kb * Math.sqrt((pop - fixed) / (town.capacity - fixed)));
      const again = layout(input, standing, zones, kk, close);
      again.capacity = count(again);
      again.complete = true;
      if (again.capacity > pop) over = kk;
      else under = kk;
      if (Math.abs(again.capacity / pop - 1) < Math.abs(town.capacity / pop - 1)) [town, kb] = [again, kk];
    }
  } else {
    let est = fixed;
    for (const w of town.wards) est += w.area * DENSITY[w.zone];
    town.capacity = Math.round(est);
  }
  return town;
}

function layout(input: TileInput, standing: number[], zones: Zone[], k: number, close: number): TileTown {
  const { plan } = input;
  const cx = plan.x, cy = plan.y, pop = input.population;
  const r = rng(input.seed * 977 + 13);
  const dry = (x: number, y: number) => input.isLand(cx + x / k, cy + y / k);
  const town: TileTown = {
    k, cx, cy, population: pop, capacity: 0, complete: false, x0: 0, y0: 0, x1: 0, y1: 0, radius: 0, fields: 0, style: input.style ?? styleOf(input.seed),
    wards: [], roads: [], bridges: [], wall: null, plaza: null, squares: [], landmarks: [], grounds: [], features: [],
  };
  const ctx: Ctx = { input, dry, built: [], shared: new Set(), seed: input.seed };
  CTX.set(town, ctx);
  const M = (p: number[]) => p.map((v, i) => (i % 2 ? (v - cy) * k : (v - cx) * k));

  // Wards on the grid; edges two wards share are streets, the others back lanes.
  standing.forEach((p, wi) => {
    const pt = plan.patches[p]!;
    const poly = octiPoly(M(pt.poly));
    const bb = poly.length >= 6 ? bbox(poly) : { x0: 0, y0: 0, x1: 0, y1: 0 };
    const c = { x: (pt.x - cx) * k, y: (pt.y - cy) * k };
    const role = p === plan.plaza ? "plaza" : p === close ? "close" : pt.ward === "castle" ? "castle" : undefined;
    town.wards.push({ poly, kind: pt.ward, zone: zones[wi]!, ...bb, cx: c.x, cy: c.y, area: Math.abs(polyArea(poly)), church: null, ...(role ? { role } : {}), trades: [], civic: [] });
  });
  for (const w of town.wards) for (let i = 0; i < w.poly.length; i += 2) town.radius = Math.max(town.radius, Math.hypot(w.poly[i]!, w.poly[i + 1]!));
  if (isHamlet(input)) town.radius = 30 + 5 * Math.sqrt(pop);
  const R = town.radius;
  // The town's own farmland: a few hundred metres of fields, more for a bigger town; meadow and woods beyond.
  town.fields = R + Math.max(220, Math.min(700, 140 + 2.4 * Math.sqrt(pop)));

  // Main roads on the grid, running on into the country.
  const main = Math.round(Math.max(6, Math.min(10, 6 + 1.5 * Math.log10(Math.max(1000, pop) / 1000))));
  for (const rd of plan.roads) {
    if (rd.minor) continue;
    const raw = M([...rd.pts, rd.out.x, rd.out.y]);
    const n = raw.length;
    if (n < 4) continue;
    const ex = raw[n - 2]!, ey = raw[n - 1]!, d = Math.hypot(ex, ey), want = R + 700;
    if (d < want && d > 1) {
      // On out, straight away from the centre on the grid direction nearest the road's own.
      const a = Math.round(Math.atan2(ey, ex) / (Math.PI / 4)) * (Math.PI / 4);
      raw.push(ex + Math.cos(a) * (want - d), ey + Math.sin(a) * (want - d));
    }
    // Straighten the map's cell-to-cell zigzag: a main road runs straight, bending only where it must.
    const way = straighten(raw, Math.max(20, R * 0.12));
    const pts: number[] = [];
    for (let i = 0; i + 3 < way.length; i += 2) {
      const seg = octiPath(Math.round(way[i]!), Math.round(way[i + 1]!), Math.round(way[i + 2]!), Math.round(way[i + 3]!));
      for (let j = pts.length ? 2 : 0; j < seg.length; j += 2) pts.push(seg[j]!, seg[j + 1]!);
    }
    town.roads.push({ pts, width: main });
  }

  // A 45° road over water gets a bridge square to the grid (straight across, as built), linked to the road.
  for (const rd of town.roads) {
    for (let i = 0; i + 3 < rd.pts.length; i += 2) {
      const ax = rd.pts[i]!, ay = rd.pts[i + 1]!, bx = rd.pts[i + 2]!, by = rd.pts[i + 3]!;
      if (ax === bx || ay === by) continue;
      const len = Math.hypot(bx - ax, by - ay), n = Math.ceil(len);
      let t = 0;
      while (t <= n) {
        if (dry(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n)) {
          t++;
          continue;
        }
        const t0 = t;
        while (t <= n && !dry(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n)) t++;
        const pin = [ax + ((bx - ax) * Math.max(0, t0 - 1)) / n, ay + ((by - ay) * Math.max(0, t0 - 1)) / n];
        const pout = [ax + ((bx - ax) * Math.min(n, t)) / n, ay + ((by - ay) * Math.min(n, t)) / n];
        const mx = Math.round((pin[0]! + pout[0]!) / 2), my = Math.round((pin[1]! + pout[1]!) / 2);
        const span = (dx: number, dy: number) => {
          let a = 0, b = 0;
          while (a < 300 && !dry(mx - dx * a, my - dy * a)) a++;
          while (b < 300 && !dry(mx + dx * b, my + dy * b)) b++;
          return [a, b] as const;
        };
        const sx = span(1, 0), sy = span(0, 1);
        const horiz = sx[0] + sx[1] <= sy[0] + sy[1];
        const [a, b] = horiz ? sx : sy, half = rd.width / 2;
        const r2: Rect = horiz ? { x: mx - a - 2, y: Math.round(my - half), w: a + b + 4, h: rd.width } : { x: Math.round(mx - half), y: my - a - 2, w: rd.width, h: a + b + 4 };
        const e1 = horiz ? [r2.x, my] : [mx, r2.y], e2 = horiz ? [r2.x + r2.w, my] : [mx, r2.y + r2.h];
        // Each bank's end of the road links to the nearer end of the deck.
        const near = (p: number[]) => (Math.hypot(p[0]! - e1[0]!, p[1]! - e1[1]!) < Math.hypot(p[0]! - e2[0]!, p[1]! - e2[1]!) ? e1 : e2);
        const n1 = near(pin), n2 = near(pout) === n1 ? (n1 === e1 ? e2 : e1) : near(pout);
        town.bridges.push({ r: r2, links: [pin[0]!, pin[1]!, n1[0]!, n1[1]!, pout[0]!, pout[1]!, n2[0]!, n2[1]!], width: rd.width });
      }
    }
  }

  // The square at a real size, with the town hall on its north side and the market hall in it.
  const pz = standing.indexOf(plan.plaza);
  if (pz >= 0) {
    const w = town.wards.find((_, i) => i === pz) ?? null;
    if (w) {
      // A hamlet or village has a small green with a well; a market town a square with its halls.
      const village = !input.profile || pop < 400;
      const area = village ? 12 * Math.sqrt(pop) + 250 : 30 * Math.sqrt(pop) + 1500;
      const asp = 1.2 + r() * 0.4;
      let sw = Math.round(Math.sqrt(area * asp)), sh = Math.round(area / sw);
      if (r() < 0.5) [sw, sh] = [sh, sw];
      const sq = { x: Math.round(w.cx - sw / 2), y: Math.round(w.cy - sh / 2), w: sw, h: sh };
      town.plaza = sq;
      const hw = Math.min(sw - 8, Math.round(18 + Math.sqrt(pop) / 12)), hh = Math.round(hw * 0.5);
      if (!village) town.landmarks.push({ rects: [...rect(sq.x + (sw - hw) / 2, sq.y + 1, hw, hh), ...rect(sq.x + (sw - hw) / 2 + hw - 6, sq.y - 1, 6, 6)], kind: "townhall", storeys: 3, people: 0, door: [Math.round(sq.x + sw / 2), sq.y + 1 + hh] });
      if (!village && pop >= 1500 && sh > hh + 22) town.landmarks.push({ rects: rect(sq.x + sw / 2 - 10, sq.y + hh + 10, 20, 9), kind: "markethall", storeys: 1, people: 0, door: [Math.round(sq.x + sw / 2), sq.y + hh + 19] });
      // The fountain (a well in a small town) in the lower part of the square, clear of the doors.
      const fs = pop >= 4000 ? 4 : 2, fy = village ? Math.round(sq.y + sh / 2 - 1) : sh > hh + 40 ? sq.y + sh - 12 : sq.y + sh - 6;
      town.features.push({ r: { x: Math.round(village ? sq.x + sw / 2 - 1 : sq.x + sw * 0.3), y: fy, w: fs, h: fs }, g: pop >= 4000 ? T.FOUNTAIN : T.WELL });
    }
  }

  // The wall (W1–W4): round the walled wards, on the grid, a lane inside, the ditch outside, gates at the roads.
  const wallMap = input.wall ?? plan.wall?.pts ?? null;
  if (wallMap && wallMap.length >= 6) {
    const pts: number[] = [];
    standing.forEach((p, wi) => {
      const pt = plan.patches[p]!;
      if (inRing(wallMap, pt.x, pt.y)) pts.push(...town.wards[wi]!.poly);
    });
    if (pts.length >= 6) {
      const hull = smoothHull(pts);
      // Coarser than the hull: a wall bends every 40 m or more.
      const coarse: number[] = [hull[0]!, hull[1]!];
      for (let i = 2; i < hull.length; i += 2) if (Math.hypot(hull[i]! - coarse[coarse.length - 2]!, hull[i + 1]! - coarse[coarse.length - 1]!) > 45) coarse.push(hull[i]!, hull[i + 1]!);
      const line = octiLoop(coarse.length >= 6 ? coarse : hull);
      const gates: { x: number; y: number }[] = [];
      const n = line.length / 2;
      for (const rd of town.roads) for (let i = 0; i + 3 < rd.pts.length; i += 2) for (let j = 0; j < n; j++) {
        const x = segX(rd.pts[i]!, rd.pts[i + 1]!, rd.pts[i + 2]!, rd.pts[i + 3]!, line[j * 2]!, line[j * 2 + 1]!, line[((j + 1) % n) * 2]!, line[((j + 1) % n) * 2 + 1]!);
        if (!x || gates.some((g) => Math.hypot(g.x - x.x, g.y - x.y) < 30) || !dry(x.x, x.y)) continue;
        gates.push(x);
        // Gatehouse: a tower each side of the road; a small square just inside (A4).
        const ux = line[((j + 1) % n) * 2]! - line[j * 2]!, uy = line[((j + 1) % n) * 2 + 1]! - line[j * 2 + 1]!, ul = Math.hypot(ux, uy) || 1;
        const off = main / 2 + 4;
        for (const s of [-1, 1]) town.landmarks.push({ rects: rect(x.x + (ux / ul) * off * s - 3.5, x.y + (uy / ul) * off * s - 3.5, 7, 7), kind: "gatehouse", storeys: 3, people: 0, door: null });
        const rx = rd.pts[i + 2]! - rd.pts[i]!, ry = rd.pts[i + 3]! - rd.pts[i + 1]!, rl = Math.hypot(rx, ry) || 1;
        const inward = Math.sign(-(rx * x.x + ry * x.y)) || 1;
        const sx = x.x + (rx / rl) * inward * (WALL_HALF + WALL_LANE + 12), sy = x.y + (ry / rl) * inward * (WALL_HALF + WALL_LANE + 12);
        town.squares.push({ x: Math.round(sx - 9), y: Math.round(sy - 9), w: 18, h: 18 });
      }
      town.wall = { line, gates };
      // Towers every ~40 m, standing out from the wall.
      for (let j = 0; j < n; j++) {
        const ax = line[j * 2]!, ay = line[j * 2 + 1]!, bx = line[((j + 1) % n) * 2]!, by = line[((j + 1) % n) * 2 + 1]!;
        const len = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.round(len / 40));
        for (let s = 0; s < m; s++) {
          const t = s / m, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
          if (gates.some((g) => Math.hypot(g.x - x, g.y - y) < main / 2 + 14) || !dry(x, y)) continue;
          let ox = (by - ay) / len, oy = -(bx - ax) / len;
          if (insidePoly(line, x + ox * 4, y + oy * 4)) [ox, oy] = [-ox, -oy];
          town.landmarks.push({ rects: towerRects(x + ox * 1.5 - 3, y + oy * 1.5 - 3, 6, town.style.roundTowers), kind: "tower", storeys: 3, people: 0, door: null });
        }
      }
      // W6: a big city keeps an older circuit inside as a ring boulevard.
      if (pop >= 50000) {
        let mx = 0, my = 0;
        for (let i = 0; i < line.length; i += 2) [mx, my] = [mx + line[i]!, my + line[i + 1]!];
        mx /= n;
        my /= n;
        const inner = octiLoop(coarse.map((v, i) => (i % 2 ? my + (v - my) * 0.5 : mx + (v - mx) * 0.5)));
        town.roads.push({ pts: [...inner, inner[0]!, inner[1]!], width: 12, ring: true });
      }
    }
  }

  // The cathedral in its close (a city of 8,000+, or the plan's cathedral ward); a castle where the plan has one.
  const closeIdx = standing.indexOf(close);
  if (closeIdx >= 0 && town.wards[closeIdx]) cathedral(town, town.wards[closeIdx]!, pop, dry);
  const castleIdx = town.wards.findIndex((w) => w.kind === "castle");
  if (castleIdx >= 0) castle(town, town.wards[castleIdx]!, dry);

  // A big ward (a metropolis has wards of square kilometres) is cut into pieces of ≤ 20 ha along straight avenues:
  // cheaper to build on demand, and how big cities were laid out between their old quarters.
  const pieces: Ward[] = [];
  const cut = (w: Ward, depth: number) => {
    if (w.area <= 200000 || depth > 8) return pieces.push(w);
    const vertical = w.x1 - w.x0 >= w.y1 - w.y0;
    const c = Math.round(vertical ? (w.x0 + w.x1) / 2 : (w.y0 + w.y1) / 2);
    for (const side of [-1, 1]) {
      const poly = clipHalf(w.poly, vertical, c, side);
      if (poly.length < 6) continue;
      const bb = bbox(poly);
      let mx = 0, my = 0;
      for (let i = 0; i < poly.length; i += 2) [mx, my] = [mx + poly[i]!, my + poly[i + 1]!];
      const piece: Ward = { ...w, poly, ...bb, cx: mx / (poly.length / 2), cy: my / (poly.length / 2), area: Math.abs(polyArea(poly)), trades: [], civic: [] };
      // The square, close and castle stay where they are: only the piece holding the ward's middle keeps the role.
      if (w.role && !insidePoly(poly, w.cx, w.cy)) delete piece.role;
      if (w.role && piece.role) [piece.cx, piece.cy] = [w.cx, w.cy];
      cut(piece, depth + 1);
    }
    return 0;
  };
  for (const w of town.wards) w.poly.length >= 6 ? cut(w, 0) : pieces.push(w);
  town.wards = pieces;
  // Ward edges with another ward on the far side are streets (shared); the town's outer edges are back lanes.
  town.wards.forEach((w, wi) => {
    const p = w.poly, n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2]!, ay = p[i * 2 + 1]!, bx = p[((i + 1) % n) * 2]!, by = p[((i + 1) % n) * 2 + 1]!;
      const len = Math.hypot(bx - ax, by - ay) || 1, mx = (ax + bx) / 2, my = (ay + by) / 2;
      let ox = (by - ay) / len, oy = -(bx - ax) / len;
      if (insidePoly(p, mx + ox * 3, my + oy * 3)) [ox, oy] = [-ox, -oy];
      const qx = mx + ox * 4, qy = my + oy * 4;
      if (town.wards.some((o, oi) => oi !== wi && o.poly.length >= 6 && qx >= o.x0 && qx <= o.x1 && qy >= o.y0 && qy <= o.y1 && insidePoly(o.poly, qx, qy))) {
        ctx.shared.add(`${ax},${ay}|${bx},${by}`);
      }
    }
  });

  // Parish churches: about one per 4–8,000 people (fewer in a big city), spread out; friaries by the wall; an abbey.
  const nChurch = Math.max(1, Math.round(Math.sqrt(pop) / 28)) - (closeIdx >= 0 ? 1 : 0);
  const nFriary = pop >= 8000 ? Math.round(Math.sqrt(pop) / 70) : 0;
  const order = town.wards.map((_, i) => i).filter((i) => {
    if (town.wards[i]!.poly.length < 6) return false;
    const z = town.wards[i]!.zone;
    return z !== "farm" && z !== "military" && !town.wards[i]!.role;
  });
  // Farthest-point spread from the square.
  const picks: number[] = [];
  const dist = (i: number, j: number) => Math.hypot(town.wards[i]!.cx - town.wards[j]!.cx, town.wards[i]!.cy - town.wards[j]!.cy);
  const want = Math.min(order.length, nChurch + nFriary);
  while (picks.length < want) {
    let best = -1, score = -Infinity;
    for (const i of order) {
      if (picks.includes(i)) continue;
      const w = town.wards[i]!;
      const d0 = picks.length ? Math.min(...picks.map((j) => dist(i, j))) : R - Math.hypot(w.cx, w.cy);
      const s = d0 + r() * 30;
      if (s > score) [score, best] = [s, i];
    }
    if (best < 0) break;
    picks.push(best);
  }
  // The outermost picks get the friaries (mendicants settled at the edge), the largest outer one an abbey.
  const byEdge = picks.slice().sort((a, b) => Math.hypot(town.wards[b]!.cx, town.wards[b]!.cy) - Math.hypot(town.wards[a]!.cx, town.wards[a]!.cy));
  // A precinct needs room: friaries and the abbey go to outer picks big enough to hold one (else a parish).
  for (const i of byEdge) town.wards[i]!.church = "parish";
  let friaries = nFriary, abbey = pop >= 20000 && nFriary > 0;
  for (const i of byEdge) {
    if (!friaries) break;
    const a = town.wards[i]!.area;
    if (abbey && a >= 9000) [town.wards[i]!.church, abbey, friaries] = ["abbey", false, friaries - 1];
    else if (a >= 6000 && (!abbey || friaries > 1)) [town.wards[i]!.church, friaries] = ["friary", friaries - 1];
  }

  giveTrades(town, input, r);

  // Windmills on the rise outside town, cottages along the roads out.
  if (!isHamlet(input)) ribbon(town, r, dry, main);
  countryside(town, r, dry, input.seed, isHamlet(input));
  const ext = Math.max(R + 820, town.fields + 300);
  [town.x0, town.y0, town.x1, town.y1] = [-ext, -ext, ext, ext].map(Math.round) as [number, number, number, number];
  return town;
}

function nearLine(pts: number[], x: number, y: number, d: number): boolean {
  for (let i = 0; i + 3 < pts.length; i += 2) if (segDist(x, y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!) <= d) return true;
  return false;
}

/** Cathedral (nave, transept, choir with apse, two west towers) in a close of grass, a paved square at its west front. */
function cathedral(town: TileTown, w: Ward, pop: number, dry: (x: number, y: number) => boolean): void {
  const L = Math.round(Math.min(110, 55 + Math.sqrt(pop) / 12)), W = Math.round(L * 0.2);
  const x = Math.round(w.cx - L / 2), y = Math.round(w.cy - W / 2);
  const tw = Math.round(W * 0.55), trW = Math.round(W * 2.4), trD = Math.round(W * 0.9);
  const rects = [
    ...rect(x, y, L, W),
    ...rect(x + L * 0.62, y + W / 2 - trW / 2, trD, trW),
    ...rect(x + L, y + W * 0.15, Math.round(W * 0.6), Math.round(W * 0.7)),
    ...rect(x - 2, y - tw * 0.35, tw, tw),
    ...rect(x - 2, y + W - tw * 0.65, tw, tw),
  ];
  const all = { x: x - 36, y: y + W / 2 - trW / 2 - 12, w: L + 36 + 12 + Math.round(W * 0.6), h: trW + 24 };
  if (!dry(all.x, all.y) || !dry(all.x + all.w, all.y + all.h) || !dry(w.cx, w.cy)) return;
  town.grounds.push({ r: { x: all.x, y: all.y, w: all.w, h: all.h }, g: T.CHURCHYARD });
  town.grounds.push({ r: { x: all.x, y: y - 8, w: 30, h: W + 16 }, g: T.PLAZA });
  town.landmarks.push({ rects, kind: "cathedral", storeys: 4, people: 0, door: [x - 3, Math.round(y + W / 2)] });
}

/** Castle: a walled bailey with corner towers, a gatehouse toward the town, the keep and the hall inside. */
function castle(town: TileTown, w: Ward, dry: (x: number, y: number) => boolean): void {
  const S = Math.round(Math.min(90, Math.max(48, Math.sqrt(w.area) * 0.45)));
  const x = Math.round(w.cx - S / 2), y = Math.round(w.cy - S / 2);
  if (!dry(x, y) || !dry(x + S, y + S)) return;
  town.grounds.push({ r: { x: x - 8, y: y - 8, w: S + 16, h: S + 16 }, g: T.GRASS });
  town.grounds.push({ r: { x, y, w: S, h: S }, g: T.YARD });
  // The gate faces the town centre.
  const side = Math.abs(w.cx) > Math.abs(w.cy) ? (w.cx > 0 ? "W" : "E") : w.cy > 0 ? "N" : "S";
  const t = 3, gap = 6, h = S / 2;
  const walls: number[] = [];
  const run = (s: string, r: number[]) => {
    if (s !== side) return walls.push(...r);
    // Two halves either side of the gate.
    const [rx, ry, rw, rh] = r as [number, number, number, number];
    if (rw > rh) walls.push(...rect(rx, ry, rw / 2 - gap / 2, rh), ...rect(rx + rw / 2 + gap / 2, ry, rw / 2 - gap / 2, rh));
    else walls.push(...rect(rx, ry, rw, rh / 2 - gap / 2), ...rect(rx, ry + rh / 2 + gap / 2, rw, rh / 2 - gap / 2));
    return 0;
  };
  run("N", rect(x, y, S, t));
  run("S", rect(x, y + S - t, S, t));
  run("W", rect(x, y, t, S));
  run("E", rect(x + S - t, y, t, S));
  town.landmarks.push({ rects: walls, kind: "curtain", storeys: 2, people: 0, door: null });
  const towers: number[] = [];
  for (const [tx, ty] of [[x - 3, y - 3], [x + S - 5, y - 3], [x - 3, y + S - 5], [x + S - 5, y + S - 5]]) towers.push(...towerRects(tx!, ty!, 8, town.style.roundTowers));
  town.landmarks.push({ rects: towers, kind: "tower", storeys: 3, people: 0, door: null });
  const gx = side === "W" ? x : side === "E" ? x + S : x + h, gy = side === "N" ? y : side === "S" ? y + S : y + h;
  const along = side === "N" || side === "S";
  town.landmarks.push({ rects: [...rect(along ? gx - gap / 2 - 7 : gx - 4, along ? gy - 4 : gy - gap / 2 - 7, 7, 7), ...rect(along ? gx + gap / 2 : gx - 4, along ? gy - 4 : gy + gap / 2, 7, 7)], kind: "gatehouse", storeys: 3, people: 0, door: null });
  // Keep on the far side, hall along a wall.
  const kx = side === "W" ? x + S - 24 : side === "E" ? x + 6 : x + h - 9, ky = side === "N" ? y + S - 24 : side === "S" ? y + 6 : y + h - 9;
  town.landmarks.push({ rects: [...rect(kx, ky, 18, 18), ...rect(kx - 2, ky - 2, 5, 5), ...rect(kx + 15, ky - 2, 5, 5), ...rect(kx - 2, ky + 15, 5, 5), ...rect(kx + 15, ky + 15, 5, 5)], kind: "keep", storeys: 4, people: 30, door: [kx + 9, side === "N" ? ky - 3 : ky + 20] });
  const hx = along ? x + 6 : x + h - 4, hy = along ? y + h - 4 : y + 6;
  town.landmarks.push({ rects: along ? rect(hx, hy, 20, 9) : rect(hx, hy, 9, 20), kind: "castlehall", storeys: 2, people: 20, door: along ? [hx + 10, hy + 9] : [hx + 9, hy + 10] });
}

/** Cottages along the roads out of town, both sides, thinning with distance. */
function ribbon(town: TileTown, r: () => number, dry: (x: number, y: number) => boolean, main: number): void {
  const R = town.radius;
  const reach = Math.min(700, Math.max(150, R * 0.5));
  const clearOf = (x: number, y: number) => town.roads.every((o) => !nearLine(o.pts, x, y, o.width / 2 + 1));
  for (const rd of town.roads) {
    if (rd.ring) continue;
    for (let i = 0; i + 3 < rd.pts.length; i += 2) {
      const ax = rd.pts[i]!, ay = rd.pts[i + 1]!, bx = rd.pts[i + 2]!, by = rd.pts[i + 3]!;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      for (let t = 0; t < len; t += 12 + r() * 10) {
        const x = ax + ux * t, y = ay + uy * t, d = Math.hypot(x, y);
        if (d < R + 30 || d > R + reach || r() > 1 - (d - R) / reach) continue;
        for (const s of [-1, 1]) {
          if (r() < 0.35) continue;
          const nx = -uy * s, ny = ux * s;
          const fw = 6 + Math.floor(r() * 3), dp = 7 + Math.floor(r() * 2);
          // Face the road: the long side along it (axis roads), any way on a 45° road.
          const along = Math.abs(ux) >= Math.abs(uy);
          const rw = along ? fw : dp, rh = along ? dp : fw;
          const off = main / 2 + 2 + (Math.abs(nx) * rw + Math.abs(ny) * rh) / 2;
          const rr = rect(x + nx * off - rw / 2, y + ny * off - rh / 2, rw, rh);
          const corners = [[rr[0]!, rr[1]!], [rr[0]! + rr[2]!, rr[1]!], [rr[0]!, rr[1]! + rr[3]!], [rr[0]! + rr[2]!, rr[1]! + rr[3]!]];
          if (!corners.every(([cx, cy]) => dry(cx!, cy!) && clearOf(cx!, cy!))) continue;
          if (town.wards.some((w) => w.poly.length >= 6 && insidePoly(w.poly, rr[0]! + rr[2]! / 2, rr[1]! + rr[3]! / 2))) continue;
          if (town.wall && corners.some(([cx, cy]) => distLoop(town.wall!.line, cx!, cy!) < WALL_HALF + DITCH_GAP + DITCH + 4)) continue;
          if (town.landmarks.some((b) => b.rects[0]! < rr[0]! + rr[2]! + 3 && rr[0]! < b.rects[0]! + b.rects[2]! + 3 && b.rects[1]! < rr[1]! + rr[3]! + 3 && rr[1]! < b.rects[1]! + b.rects[3]! + 3)) continue;
          // Door: the middle of the side nearest the road.
          const sides: [number, number][] = [[rr[0]! + (rr[2]! >> 1), rr[1]! - 1], [rr[0]! + (rr[2]! >> 1), rr[1]! + rr[3]!], [rr[0]! - 1, rr[1]! + (rr[3]! >> 1)], [rr[0]! + rr[2]!, rr[1]! + (rr[3]! >> 1)]];
          const dist = (p: [number, number]) => {
            let m = Infinity;
            for (let q = 0; q + 3 < rd.pts.length; q += 2) m = Math.min(m, segDist(p[0] + 0.5, p[1] + 0.5, rd.pts[q]!, rd.pts[q + 1]!, rd.pts[q + 2]!, rd.pts[q + 3]!));
            return m;
          };
          const door = sides.reduce((a, b) => (dist(b) < dist(a) ? b : a));
          const b: TileBuilding = { rects: rr, kind: "cottage", storeys: 1, people: 0, door };
          b.people = peopleOf(b);
          town.landmarks.push(b);
        }
      }
    }
  }
}

function distLoop(p: number[], x: number, y: number): number {
  let d = Infinity;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) d = Math.min(d, segDist(x, y, p[i * 2]!, p[i * 2 + 1]!, p[((i + 1) % n) * 2]!, p[((i + 1) % n) * 2 + 1]!));
  return d;
}

/** The profile's trades to wards (a building each later): docks by water, workshops off the centre, shops and inns central. */
function giveTrades(town: TileTown, input: FineInput, r: () => number): void {
  const prof = input.profile;
  if (!prof) return;
  const wet = town.wards.map((w) => {
    let n = 0;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) if (!CTX.get(town)!.dry(w.x0 + ((i + 0.5) / 5) * (w.x1 - w.x0), w.y0 + ((j + 0.5) / 5) * (w.y1 - w.y0))) n++;
    return n > 0;
  });
  const homesOf = (w: Ward) => w.area * DENSITY[w.zone];
  const score = (w: Ward, i: number, kind: TradeKind) => {
    const dn = Math.hypot(w.cx, w.cy) / Math.max(1, town.radius);
    if (w.zone === "farm" || w.zone === "military") return 0;
    switch (kind) {
      case "dock": return wet[i] ? 1 : 0;
      case "tannery": return (wet[i] ? 2 : 0.2) * (0.5 + dn);
      case "smithy": case "pottery": case "brewery": return 0.4 + dn;
      case "hall": case "school": return Math.max(0.05, 1 - dn);
      default: return Math.max(0.1, 1.2 - dn);
    }
  };
  for (const t of prof.trades) {
    if (t.kind === "chapel" || t.kind === "mill") continue;
    const ws = town.wards.map((w, i) => score(w, i, t.kind) * homesOf(w));
    const tot = ws.reduce((a, b) => a + b, 0);
    if (tot <= 0) continue;
    for (let c = 0; c < t.count; c++) {
      let x = r() * tot, i = 0;
      while (i < ws.length - 1 && x > ws[i]!) x -= ws[i++]!;
      town.wards[i]!.trades.push({ name: t.name, kind: t.kind });
    }
  }
  giveCivic(town, wet, r);
}

/** The town's public buildings, by size (rough medieval thresholds), each to the ward that suits it. */
function giveCivic(town: TileTown, wet: boolean[], r: () => number): void {
  const pop = town.population;
  const n = (from: number, per: number, cap: number) => (pop < from ? 0 : Math.min(cap, 1 + Math.floor(pop / per)));
  const want: [TileKind, number][] = [
    ["guildhall", n(5000, 40000, 6)], ["courthouse", n(8000, 200000, 4)], ["hospital", n(2500, 50000, 6)],
    ["granary", n(4000, 80000, 4)], ["customs", wet.some(Boolean) ? n(8000, 300000, 3) : 0], ["mint", n(40000, 1e9, 1)],
    ["school", n(15000, 150000, 4)], ["bathhouse", n(10000, 100000, 4)],
  ];
  const ok = (w: Ward) => w.zone !== "farm" && w.zone !== "military" && w.role !== "castle" && w.poly.length >= 6;
  for (const [kind, count] of want) for (let c = 0; c < count; c++) {
    let best = -1, score = -Infinity;
    town.wards.forEach((w, i) => {
      if (!ok(w)) return;
      const dn = Math.hypot(w.cx, w.cy) / Math.max(1, town.radius);
      // Halls and courts by the square; the hospital by a gate; granary and customs by the water; baths wherever.
      const fit = kind === "hospital" ? (dn > 0.5 ? 1.5 - Math.abs(dn - 0.8) : 0.2)
        : kind === "customs" ? (wet[i] ? 2 - dn : -9)
        : kind === "granary" ? (wet[i] ? 1.6 : 0.6) - dn * 0.5
        : kind === "bathhouse" ? (wet[i] ? 1.2 : 0.8) - dn * 0.4
        : 1.5 - dn * 1.4;
      const s2 = fit - w.civic.length * 0.6 - w.trades.length * 0.02 + r() * 0.3;
      if (s2 > score) [score, best] = [s2, i];
    });
    if (best >= 0) town.wards[best]!.civic.push(kind);
  }
}

// ---------- rasters ----------

function newRaster(x0: number, y0: number, w: number, h: number): Raster {
  return { x0, y0, w, h, g: new Uint8Array(w * h), b: new Int32Array(w * h).fill(-1), bs: [], trees: [] };
}

/** Fill the tiles whose centres lie in polygon `p` (any shape): `f(index)` per tile. */
function fillPoly(R: Raster, p: number[], f: (c: number) => void): void {
  const n = p.length / 2;
  const bb = bbox(p);
  const j0 = Math.max(0, Math.floor(bb.y0 - R.y0)), j1 = Math.min(R.h - 1, Math.ceil(bb.y1 - R.y0));
  const xs: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const y = R.y0 + j + 0.5;
    xs.length = 0;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const ya = p[a * 2 + 1]!, yb = p[b * 2 + 1]!;
      if (ya > y !== yb > y) xs.push(p[a * 2]! + ((y - ya) * (p[b * 2]! - p[a * 2]!)) / (yb - ya));
    }
    xs.sort((u, v) => u - v);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil(xs[q]! - R.x0 - 0.5)), i1 = Math.min(R.w - 1, Math.ceil(xs[q + 1]! - R.x0 - 0.5) - 1);
      for (let i = i0; i <= i1; i++) f(j * R.w + i);
    }
  }
}

/** Tiles within `half` of segment a–b: `f(index, distance)`. */
function stampSeg(R: Raster, ax: number, ay: number, bx: number, by: number, half: number, f: (c: number, d: number) => void): void {
  const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - half - R.x0 - 1)), i1 = Math.min(R.w - 1, Math.ceil(Math.max(ax, bx) + half - R.x0 + 1));
  const j0 = Math.max(0, Math.floor(Math.min(ay, by) - half - R.y0 - 1)), j1 = Math.min(R.h - 1, Math.ceil(Math.max(ay, by) + half - R.y0 + 1));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = segDist(R.x0 + i + 0.5, R.y0 + j + 0.5, ax, ay, bx, by);
    if (d <= half) f(j * R.w + i, d);
  }
}

function fillRect(R: Raster, x: number, y: number, w: number, h: number, f: (c: number) => void): void {
  const i0 = Math.max(0, x - R.x0), i1 = Math.min(R.w, x + w - R.x0), j0 = Math.max(0, y - R.y0), j1 = Math.min(R.h, y + h - R.y0);
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) f(j * R.w + i);
}

const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Everything that is not a district's own work, over a window: country (fields, hedges), water, wall, ditch,
 * roads and bridges, the square, landmark grounds and landmarks, ward edge streets. `wid` gets the ward that owns
 * each still-open tile (−1 none). Per tile it does not depend on the window, so districts fit together.
 */
// ---------- the country ----------

/** Furlongs: blocks of fields 192 × 128 m on a fixed lattice, a track and a hedge along their north and west sides. */
const FW = 192, FH = 128, FOFF = 1 << 15;
/** Each row of furlongs is shifted by its own amount (like brickwork), so tracks do not run straight across the land. */
const rowOff = (fy: number) => Math.floor(hash(fy, 7, 991) * FW);
/** The furlong at (x, y) and where (x, y) lies in it (m from its north-west corner). */
function furlongOf(x: number, y: number): { fx: number; fy: number; lx: number; ly: number } {
  const fy = Math.floor((y + FOFF) / FH), xx = x + FOFF + rowOff(fy), fx = Math.floor(xx / FW);
  return { fx, fy, lx: xx - fx * FW, ly: y + FOFF - fy * FH };
}
/** A furlong's north-west corner (m). */
const furlongX0 = (fx: number, fy: number) => fx * FW - FOFF - rowOff(fy);
const furlongY0 = (fy: number) => fy * FH - FOFF;

/** What a furlong is: −1 under the town, 0 meadow (past the farmland), 1 pasture, 2 ploughland. */
function furlongKind(town: TileTown, s: number, fx: number, fy: number): number {
  const d = Math.hypot(furlongX0(fx, fy) + FW / 2, furlongY0(fy) + FH / 2);
  if (d < town.radius * 0.5) return -1;
  if (d > town.fields * (0.82 + 0.36 * hash(fx, fy, s + 11))) return 0;
  return hash(fx, fy, s) < 0.16 ? 1 : 2;
}

/** Is the furlong at (x, y) farmed (pasture or ploughland), and how far is its middle from the town's centre (m)? */
export function farmedAt(town: TileTown, x: number, y: number): { farmed: boolean; d: number } {
  const seed = CTX.get(town)!.seed;
  const { fx, fy } = furlongOf(x, y);
  return { farmed: furlongKind(town, seed, fx, fy) > 0, d: Math.hypot(furlongX0(fx, fy) + FW / 2, furlongY0(fy) + FH / 2) };
}

/** The country's ground at (x, y), before the town is laid over it. */
function countryAt(town: TileTown, s: number, x: number, y: number): number {
  const { fx, fy, lx, ly } = furlongOf(x, y);
  const kind = furlongKind(town, s, fx, fy);
  if (kind <= 0) return T.GRASS;
  if (lx < 3 || ly < 3) return T.TRACK;
  if (lx === 3 || ly === 3) return T.HEDGE;
  if (kind === 1) return T.GRASS;
  // Some furlongs are two, side by side, a hedge between, their strips running different ways.
  const split = hash(fx, fy, s + 29) < 0.45, half = split && lx >= FW / 2 ? 1 : 0;
  if (split && lx === FW / 2) return T.HEDGE;
  // Strips of 10–18 m, one way or the other per furlong; each strip its own crop, some lying fallow.
  const along = hash(fx * 2 + half, fy, s + 3) < (split ? (half ? 0.8 : 0.2) : 0.5), sw = 10 + Math.floor(hash(fx * 2 + half, fy, s + 5) * 3) * 4;
  const strip = Math.floor(((along ? ly : lx - half * (FW / 2)) - 4) / sw);
  const v = hash(fx * 62 + half * 31 + strip, fy * 17 - strip, s + 17);
  return v < 0.42 ? T.FIELD : v < 0.82 ? T.FIELD2 : T.FALLOW;
}

/** Woods past the farmland, thicker further out. */
function woodAt(town: TileTown, s: number, x: number, y: number): boolean {
  const d = Math.hypot(x, y);
  if (d < town.fields) return false;
  return hash(Math.floor((x + FOFF) / 40), Math.floor((y + FOFF) / 40), s + 23) < Math.min(0.6, 0.12 + (d - town.fields) / 500);
}

/** Windmills out in the ploughland, farmsteads at the furlong corners, watermills on the banks. */
function countryside(town: TileTown, r: () => number, dry: (x: number, y: number) => boolean, s: number, hamlet = false): void {
  const R = town.radius, pop = town.population;
  const clear = (x: number, y: number, d: number) =>
    !town.roads.some((rd) => nearLine(rd.pts, x, y, rd.width / 2 + d)) && !town.landmarks.some((b) => Math.hypot(b.rects[0]! - x, b.rects[1]! - y) < d + 30);
  // Windmills: on a mound in the middle of a ploughed furlong.
  const mills = hamlet ? 0 : Math.min(10, 1 + Math.floor(pop / 6000));
  for (let m = 0, tries = 0; m < mills && tries < 200; tries++) {
    const a = r() * Math.PI * 2, d = R + 80 + r() * Math.max(60, town.fields - R - 100);
    const { fx, fy } = furlongOf(Math.cos(a) * d, Math.sin(a) * d);
    if (furlongKind(town, s, fx, fy) !== 2) continue;
    // Off the middle hedge of a split furlong.
    const x = furlongX0(fx, fy) + FW / 4 - 3, y = furlongY0(fy) + FH / 2 - 3;
    if (!dry(x, y) || !dry(x + 6, y + 6) || !clear(x + 3, y + 3, 14) || town.landmarks.some((b) => b.kind === "windmill" && Math.hypot(b.rects[0]! - x, b.rects[1]! - y) < 150)) continue;
    town.grounds.push({ r: { x: x - 5, y: y - 5, w: 16, h: 16 }, g: T.GRASS });
    town.landmarks.push({ rects: rect(x, y, 6, 6), kind: "windmill", storeys: 2, people: 0, door: [x + 3, y + 6] });
    m++;
  }
  // A hamlet: its farmsteads gathered round the middle, either side of the road, yards facing it.
  if (hamlet) {
    const n = Math.max(1, Math.min(14, Math.round(pop / 6)));
    const homes: number[] = [];
    for (let m = 0, tries = 0; m < n && tries < 400; tries++) {
      const a = r() * Math.PI * 2, d = 16 + r() * (24 + 9 * Math.sqrt(n)) + tries / 8;
      const turn = r() < 0.5;
      const yw = turn ? 26 : 34, yh = turn ? 34 : 26;
      const cx = Math.round(Math.cos(a) * d - yw / 2), cy = Math.round(Math.sin(a) * d - yh / 2);
      if (!dry(cx, cy) || !dry(cx + yw, cy + yh) || !dry(cx + yw, cy) || !dry(cx, cy + yh)) continue;
      if (town.roads.some((rd) => nearLine(rd.pts, cx + yw / 2, cy + yh / 2, rd.width / 2 + Math.max(yw, yh) / 2 + 1))) continue;
      if (homes.some((_, q) => q % 2 === 0 && Math.abs(homes[q]! - cx) < 36 && Math.abs(homes[q + 1]! - cy) < 36)) continue;
      homes.push(cx, cy);
      town.grounds.push({ r: { x: cx, y: cy, w: yw, h: yh }, g: T.YARD });
      if (turn) {
        town.landmarks.push({ rects: rect(cx + 3, cy + 3, 7, 10), kind: "farmhouse", storeys: 1, people: 6, door: [cx + 10, cy + 8] });
        town.landmarks.push({ rects: rect(cx + 4, cy + 17, 8, 14), kind: "barn", storeys: 1, people: 0, door: null });
      } else {
        town.landmarks.push({ rects: rect(cx + 3, cy + 3, 10, 7), kind: "farmhouse", storeys: 1, people: 6, door: [cx + 8, cy + 10] });
        town.landmarks.push({ rects: rect(cx + 17, cy + 4, 14, 8), kind: "barn", storeys: 1, people: 0, door: null });
      }
      m++;
    }
    // The well, by the road in the middle.
    for (let t = 0; t < 40; t++) {
      const x = Math.round((r() - 0.5) * 30), y = Math.round((r() - 0.5) * 30);
      if (!dry(x, y) || town.roads.some((rd) => nearLine(rd.pts, x + 1, y + 1, rd.width / 2 + 1.5))) continue;
      if (homes.some((_, q) => q % 2 === 0 && x > homes[q]! - 3 && x < homes[q]! + 37 && y > homes[q + 1]! - 3 && y < homes[q + 1]! + 37)) continue;
      town.features.push({ r: { x, y, w: 2, h: 2 }, g: T.WELL });
      break;
    }
    return;
  }
  // Farmsteads: house, barn and yard just inside a furlong corner, off the tracks.
  const farms = Math.min(30, 2 + Math.round(pop / 1000));
  for (let m = 0, tries = 0; m < farms && tries < 400; tries++) {
    const a = r() * Math.PI * 2, d = R + 60 + r() * Math.max(60, town.fields - R - 80);
    const { fx, fy } = furlongOf(Math.cos(a) * d, Math.sin(a) * d);
    if (furlongKind(town, s, fx, fy) <= 0) continue;
    const cx = furlongX0(fx, fy) + 4, cy = furlongY0(fy) + 4;
    if (!dry(cx, cy) || !dry(cx + 32, cy + 24) || !clear(cx + 16, cy + 12, 22)) continue;
    town.grounds.push({ r: { x: cx, y: cy, w: 34, h: 26 }, g: T.YARD });
    town.landmarks.push({ rects: rect(cx + 3, cy + 3, 10, 7), kind: "farmhouse", storeys: 1, people: 6, door: [cx + 8, cy + 10] });
    town.landmarks.push({ rects: rect(cx + 17, cy + 4, 14, 8), kind: "barn", storeys: 1, people: 0, door: null });
    m++;
  }
  // Watermills: on the bank, out of town, away from the bridges.
  const wmills = Math.min(4, 1 + Math.floor(pop / 15000));
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  for (let m = 0, tries = 0; m < wmills && tries < 300; tries++) {
    const a = r() * Math.PI * 2, d = R + 30 + r() * 400;
    const x = Math.round(Math.cos(a) * d), y = Math.round(Math.sin(a) * d);
    if (!dry(x, y)) continue;
    for (const [dx, dy] of dirs) {
      let t = 1;
      while (t < 12 && dry(x + dx * t, y + dy * t)) t++;
      if (t >= 12) continue;
      // The bank is t m off: the mill's 6 m run up to it, 8 m wide along it.
      const bx = x + dx * (t - 1), by = y + dy * (t - 1);
      const mx = dx > 0 ? bx - 5 : dx < 0 ? bx : bx - 4, my = dy > 0 ? by - 5 : dy < 0 ? by : by - 4;
      const mw = dx ? 6 : 8, mh = dx ? 8 : 6;
      let ok = true;
      for (let q = 0; q <= 4 && ok; q++) ok = dry(mx + (mw * q) / 4, my) && dry(mx + (mw * q) / 4, my + mh - 0.01) && dry(mx, my + (mh * q) / 4);
      if (!ok || !clear(mx + mw / 2, my + mh / 2, 30)) continue;
      const door: [number, number] = dx > 0 ? [mx - 1, my + 4] : dx < 0 ? [mx + mw, my + 4] : dy > 0 ? [mx + 4, my - 1] : [mx + 4, my + mh];
      town.landmarks.push({ rects: rect(mx, my, mw, mh), kind: "watermill", storeys: 2, people: 3, door });
      m++;
      break;
    }
  }
}

function stampGlobal(town: TileTown, x0: number, y0: number, w: number, h: number): { R: Raster; wid: Int16Array; inWall: Uint8Array | null } {
  const ctx = CTX.get(town)!;
  const R = newRaster(x0, y0, w, h);
  const g = R.g;
  const Rt = town.radius;
  // Country: the furlongs of fields, tracks and hedges; meadow beyond.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g[j * w + i] = countryAt(town, ctx.seed, x0 + i, y0 + j);
  // Water, sampled every 2 m on a fixed lattice (the map's water is far coarser).
  const sx0 = Math.floor(x0 / 2), sy0 = Math.floor(y0 / 2), sw = Math.floor((x0 + w - 1) / 2) - sx0 + 1, sh = Math.floor((y0 + h - 1) / 2) - sy0 + 1;
  const wet = new Uint8Array(sw * sh);
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) wet[j * sw + i] = ctx.dry((sx0 + i) * 2 + 1, (sy0 + j) * 2 + 1) ? 0 : 1;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (wet[(Math.floor((y0 + j) / 2) - sy0) * sw + Math.floor((x0 + i) / 2) - sx0]) g[j * w + i] = T.WATER;
  // Wall: wall, lane inside, berm and ditch outside.
  let inWall: Uint8Array | null = null;
  if (town.wall) {
    const line = town.wall.line, n = line.length / 2;
    inWall = new Uint8Array(w * h);
    const iw = inWall;
    fillPoly(R, line, (c) => (iw[c] = 1));
    const dist = new Float32Array(w * h).fill(1e9);
    const band = WALL_HALF + DITCH_GAP + DITCH;
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      stampSeg(R, line[a * 2]!, line[a * 2 + 1]!, line[b * 2]!, line[b * 2 + 1]!, band, (c, d) => {
        if (d < dist[c]!) dist[c] = d;
      });
    }
    for (let c = 0; c < w * h; c++) {
      const d = dist[c]!;
      if (d > band) continue;
      if (g[c] === T.WATER) continue;
      if (d <= WALL_HALF) g[c] = T.WALL;
      else if (iw[c]) g[c] = d <= WALL_HALF + WALL_LANE ? T.LANE : g[c]!;
      else g[c] = d <= WALL_HALF + DITCH_GAP ? T.GRASS : T.DITCH;
    }
  }
  // Ward edges: streets between wards, back lanes on the town's edge; then which ward owns each open tile.
  const wid = new Int16Array(w * h).fill(-1);
  const S = 5;
  town.wards.forEach((wd, wi) => {
    if (wd.poly.length < 6 || wd.x1 < x0 - 8 || wd.x0 > x0 + w + 8 || wd.y1 < y0 - 8 || wd.y0 > y0 + h + 8) return;
    const p = wd.poly, n = p.length / 2;
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      const sh2 = ctx.shared.has(`${p[a * 2]},${p[a * 2 + 1]}|${p[b * 2]},${p[b * 2 + 1]}`);
      stampSeg(R, p[a * 2]!, p[a * 2 + 1]!, p[b * 2]!, p[b * 2 + 1]!, sh2 ? S / 2 : 1.5, (c) => {
        if (OPEN.has(g[c]!)) g[c] = sh2 ? T.STREET : T.ALLEY;
      });
    }
    fillPoly(R, p, (c) => {
      if (OPEN.has(g[c]!)) {
        g[c] = T.GRASS;
        wid[c] = wi;
      }
    });
  });
  // Roads (bridges over water and ditch); they cut the wall at the gates.
  for (const rd of town.roads) {
    for (let a = 0; a + 3 < rd.pts.length; a += 2) {
      const ax = rd.pts[a]!, ay = rd.pts[a + 1]!, bx = rd.pts[a + 2]!, by = rd.pts[a + 3]!;
      if (Math.max(ax, bx) < x0 - 20 || Math.min(ax, bx) > x0 + w + 20 || Math.max(ay, by) < y0 - 20 || Math.min(ay, by) > y0 + h + 20) continue;
      const diag = ax !== bx && ay !== by;
      stampSeg(R, ax, ay, bx, by, rd.width / 2, (c) => {
        if (diag && g[c] === T.WATER) return;
        // Paved in town and within a stone's throw of it; a dirt road out in the country.
        const paved = (inWall && inWall[c]) || Math.hypot(x0 + (c % w), y0 + ((c / w) | 0)) < Rt + 40;
        // Stone bridges in and by the town; timber ones out in the country.
        g[c] = g[c] === T.WATER || g[c] === T.DITCH || g[c] === T.BRIDGE || g[c] === T.WOODBRIDGE ? (paved ? T.BRIDGE : T.WOODBRIDGE) : paved ? T.ROAD : T.DIRT;
        wid[c] = -1;
      });
    }
  }
  for (const br of town.bridges) {
    fillRect(R, br.r.x, br.r.y, br.r.w, br.r.h, (c) => {
      const paved = Math.hypot(x0 + (c % w), y0 + ((c / w) | 0)) < Rt + 40;
      g[c] = g[c] === T.WATER || g[c] === T.DITCH || g[c] === T.BRIDGE || g[c] === T.WOODBRIDGE ? (paved ? T.BRIDGE : T.WOODBRIDGE) : paved ? T.ROAD : T.DIRT;
      wid[c] = -1;
    });
    for (let q = 0; q + 3 < br.links.length; q += 4) stampSeg(R, br.links[q]!, br.links[q + 1]!, br.links[q + 2]!, br.links[q + 3]!, br.width / 2, (c) => {
      if (g[c] === T.WATER || g[c] === T.BRIDGE || g[c] === T.WOODBRIDGE) return;
      g[c] = Math.hypot(x0 + (c % w), y0 + ((c / w) | 0)) < Rt + 40 ? T.ROAD : T.DIRT;
      wid[c] = -1;
    });
  }
  if (town.roads.some((rd) => rd.ring)) for (const rd of town.roads) if (rd.ring) {
    // Trees along the boulevard.
    for (let a = 0; a + 3 < rd.pts.length; a += 2) {
      const ax = rd.pts[a]!, ay = rd.pts[a + 1]!, bx = rd.pts[a + 2]!, by = rd.pts[a + 3]!, len = Math.hypot(bx - ax, by - ay);
      for (let t = 4; t < len - 2; t += 10) for (const s of [-1, 1]) {
        const x = ax + ((bx - ax) * t) / len + (-(by - ay) / len) * s * (rd.width / 2 - 2), y = ay + ((by - ay) * t) / len + ((bx - ax) / len) * s * (rd.width / 2 - 2);
        const i = Math.floor(x - x0), j = Math.floor(y - y0);
        if (i >= 0 && j >= 0 && i < w && j < h && g[j * w + i] === T.ROAD) R.trees.push(Math.floor(x), Math.floor(y));
      }
    }
  }
  // Landmark grounds, squares, landmarks.
  const ground = (r: Rect, v: Ground) => fillRect(R, r.x, r.y, r.w, r.h, (c) => {
    if (g[c] === T.WATER || g[c] === T.WALL || g[c] === T.DITCH || g[c] === T.BRIDGE || g[c] === T.WOODBRIDGE) return;
    g[c] = v;
    wid[c] = -1;
  });
  for (const gr of town.grounds) ground(gr.r, gr.g);
  if (town.plaza) ground(town.plaza, T.PLAZA);
  for (const s of town.squares) ground(s, T.PLAZA);
  for (const f of town.features) ground(f.r, f.g);
  for (const b of town.landmarks) {
    const bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let q = 0; q < b.rects.length; q += 4) {
      bb.x0 = Math.min(bb.x0, b.rects[q]!);
      bb.y0 = Math.min(bb.y0, b.rects[q + 1]!);
      bb.x1 = Math.max(bb.x1, b.rects[q]! + b.rects[q + 2]!);
      bb.y1 = Math.max(bb.y1, b.rects[q + 1]! + b.rects[q + 3]!);
    }
    if (bb.x1 < x0 || bb.x0 > x0 + w || bb.y1 < y0 || bb.y0 > y0 + h) continue;
    const id = R.bs.length;
    R.bs.push(b);
    for (let q = 0; q < b.rects.length; q += 4) fillRect(R, b.rects[q]!, b.rects[q + 1]!, b.rects[q + 2]!, b.rects[q + 3]!, (c) => {
      if (g[c] === T.WATER) return;
      g[c] = T.BUILDING;
      R.b[c] = id;
      wid[c] = -1;
    });
  }
  // Trees: woods past the farmland, a few along the hedges and in the meadows.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = j * w + i, v = g[c]!;
    if (wid[c] !== -1 || (v !== T.GRASS && v !== T.HEDGE)) continue;
    const x = x0 + i, y = y0 + j;
    const p = v === T.HEDGE ? 0.035 : woodAt(town, ctx.seed, x, y) ? ((x + FOFF) % 5 === (Math.floor((y + FOFF) / 5) * 2) % 5 && (y + FOFF) % 5 === 0 ? 0.85 : 0) : 0.0015;
    if (p && hash(x, y, ctx.seed + 29) < p) R.trees.push(x, y);
  }
  return { R, wid, inWall };
}

// ---------- districts ----------

/** The district of ward `i`: its streets, blocks and buildings (made on first need, then kept). */
function districtOf(town: TileTown, wi: number): District {
  const ctx = CTX.get(town)!;
  let d = ctx.built[wi];
  if (!d) {
    d = buildDistrict(town, wi);
    ctx.built[wi] = d;
  }
  return d;
}

function buildDistrict(town: TileTown, wi: number): District {
  const ctx = CTX.get(town)!;
  const wd = town.wards[wi]!;
  const pad = 10;
  const x0 = Math.floor(wd.x0) - pad, y0 = Math.floor(wd.y0) - pad;
  const { R, wid, inWall } = stampGlobal(town, x0, y0, Math.ceil(wd.x1) + pad - x0, Math.ceil(wd.y1) + pad - y0);
  const { w, h, g } = R;
  const r = rng(ctx.seed * 7919 + wi * 104729 + 5);
  const own = new Uint8Array(w * h);
  for (let c = 0; c < w * h; c++) if (wid[c] === wi) own[c] = 1;
  // Quays along the water (A5): a paved strip on the bank.
  const dw = new Uint8Array(w * h).fill(255);
  const front: number[] = [];
  for (let c = 0; c < w * h; c++) if (g[c] === T.WATER) {
    dw[c] = 0;
    front.push(c);
  }
  for (let k = 0; k < front.length; k++) {
    const c = front[k]!, i = c % w, j = (c / w) | 0;
    if (dw[c]! >= 3) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= w || b >= h) continue;
      const n = b * w + a;
      if (dw[n]! > dw[c]! + 1) {
        dw[n] = dw[c]! + 1;
        front.push(n);
      }
    }
  }
  for (let c = 0; c < w * h; c++) if (own[c] && dw[c]! <= 3 && g[c] === T.GRASS) g[c] = T.QUAY;
  // Cut the ward into blocks.
  const rule0 = ZONES[wd.zone];
  const blocks: Int32Array[] = [];
  const free = (c: number) => own[c] === 1 && g[c] === T.GRASS;
  // A friary or abbey needs its precinct whole: reserve it before the ward is cut into blocks, nearest the middle,
  // with an alley round it.
  let precinct: Int32Array | null = null;
  if (wd.church === "friary" || wd.church === "abbey") {
    const ring = 3;
    const sat = new Int32Array((w + 1) * (h + 1));
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) sat[(j + 1) * (w + 1) + i + 1] = (free(j * w + i) ? 1 : 0) + sat[j * (w + 1) + i + 1]! + sat[(j + 1) * (w + 1) + i]! - sat[j * (w + 1) + i]!;
    const sum = (i: number, j: number, a: number, b: number) => sat[(j + b) * (w + 1) + i + a]! - sat[j * (w + 1) + i + a]! - sat[(j + b) * (w + 1) + i]! + sat[j * (w + 1) + i]!;
    let best = Infinity, bi = -1, bj = -1, bw = 0, bh = 0;
    // The full precinct if it fits, else a smaller one (the church and cloister shrink to it).
    const friary = [[70, 50], [62, 46], [54, 42]], abbey = [[84, 60], [74, 54], [64, 48]];
    // An abbey that finds no room is built as a friary.
    const sizes = (wd.church === "friary" ? friary : [...abbey, ...friary]).map(([a, b], k) => [a!, b!, wd.church === "abbey" && k >= abbey.length ? 1 : 0] as const);
    for (const [pw, ph, down] of sizes) {
      if (down && bi < 0) wd.church = "friary";
      for (const [a, b] of [[pw, ph], [ph, pw]] as const) for (let j = 0; j + b <= h; j += 2) for (let i = 0; i + a <= w; i += 2) {
        if (sum(i, j, a, b) !== a * b) continue;
        const d = Math.hypot(x0 + i + a / 2 - wd.cx, y0 + j + b / 2 - wd.cy);
        if (d < best) [best, bi, bj, bw, bh] = [d, i, j, a, b];
      }
      if (bi >= 0) break;
    }
    if (bi >= 0) {
      const cells: number[] = [];
      for (let j = bj; j < bj + bh; j++) for (let i = bi; i < bi + bw; i++) {
        const c = j * w + i;
        if (i < bi + ring || j < bj + ring || i >= bi + bw - ring || j >= bj + bh - ring) g[c] = T.ALLEY;
        else {
          g[c] = T.CHURCHYARD;
          cells.push(c);
        }
      }
      precinct = Int32Array.from(cells);
      // Lanes from the middle of each side out to the nearest street, so the precinct is never shut in.
      for (const [di, dj, si, sj] of [[-1, 0, bi, bj + (bh >> 1)], [1, 0, bi + bw - 1, bj + (bh >> 1)], [0, -1, bi + (bw >> 1), bj], [0, 1, bi + (bw >> 1), bj + bh - 1]] as const) {
        for (let t = 1; t < 400; t++) {
          const i = si + di * t, j = sj + dj * t;
          if (i < 1 || j < 1 || i >= w - 1 || j >= h - 1) break;
          let any = false;
          for (let o = -1; o <= 1; o++) {
            const c = (j + (di ? o : 0)) * w + i + (dj ? o : 0);
            if (free(c)) {
              g[c] = T.ALLEY;
              any = true;
            }
          }
          if (!any) break;
        }
      }
    }
  }
  const seeds: number[] = [];
  for (let c = 0; c < w * h; c++) if (free(c)) seeds.push(c);
  const mark = new Int32Array(w * h).fill(-1);
  let stamp = 0;
  const comps = (cells: Int32Array | number[]): Int32Array[] => {
    const out: Int32Array[] = [];
    const id = ++stamp;
    for (const c of cells) if (free(c)) mark[c] = id;
    const tag = -id - 1;
    for (const c0 of cells) {
      if (mark[c0] !== id) continue;
      const q: number[] = [c0];
      mark[c0] = tag;
      for (let k = 0; k < q.length; k++) {
        const c = q[k]!, i = c % w;
        for (const n of [i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c >= w ? c - w : -1, c < w * (h - 1) ? c + w : -1]) if (n >= 0 && mark[n] === id) {
          mark[n] = tag;
          q.push(n);
        }
      }
      out.push(Int32Array.from(q));
    }
    return out;
  };
  const split = (cells: Int32Array, depth: number) => {
    let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
    for (const c of cells) {
      const i = c % w, j = (c / w) | 0;
      i0 = Math.min(i0, i);
      i1 = Math.max(i1, i);
      j0 = Math.min(j0, j);
      j1 = Math.max(j1, j);
    }
    const bw = i1 - i0 + 1, bh = j1 - j0 + 1, area = cells.length;
    // Scraps: a little square (paved) or a garden.
    if (area < 70 || Math.min(bw, bh) < 7) {
      // A sliver against a square joins the square (no ragged strip along its edge).
      let onSquare = false;
      for (const c of cells) if (g[c - 1] === T.PLAZA || g[c + 1] === T.PLAZA || g[c - w] === T.PLAZA || g[c + w] === T.PLAZA) { onSquare = true; break; }
      const f = onSquare ? T.PLAZA : area < 30 ? T.STREET : r() < 0.6 ? T.PLAZA : T.GARDEN;
      for (const c of cells) g[c] = f;
      return;
    }
    const target = rule0.block[0] + r() * (rule0.block[1] - rule0.block[0]);
    const long = Math.max(bw, bh), short = Math.min(bw, bh);
    if (depth > 14 || (area <= target && long <= Math.sqrt(target) * 1.8) || short < rule0.depth[0] * 2 + 4) {
      blocks.push(cells);
      return;
    }
    const vertical = bw > bh * 1.15 ? true : bh > bw * 1.15 ? false : r() < 0.5;
    const span = vertical ? bw : bh;
    const sw = Math.max(rule0.narrow, rule0.street - Math.floor(depth / 2));
    const code = sw <= 2 ? T.ALLEY : T.STREET;
    const at = (vertical ? i0 : j0) + Math.floor(span * (0.35 + r() * 0.3)) - (sw >> 1);
    // A dog-leg: past a point along the cut, the street steps aside.
    const cross = vertical ? bh : bw;
    const jog = cross > 60 && r() < 0.35 ? Math.round((r() < 0.5 ? -1 : 1) * (sw + 3 + r() * 6)) : 0;
    const q = (vertical ? j0 : i0) + Math.floor(cross * (0.3 + r() * 0.4));
    for (const c of cells) {
      const i = c % w, j = (c / w) | 0;
      const u = vertical ? i : j, v = vertical ? j : i;
      const a = v < q ? at : at + jog;
      const onCut = u >= a && u < a + sw;
      const onJog = jog !== 0 && v >= q - (sw >> 1) && v < q - (sw >> 1) + sw && u >= Math.min(at, at + jog) && u < Math.max(at, at + jog) + sw;
      if (onCut || onJog) g[c] = code;
    }
    for (const part of comps(cells)) split(part, depth + 1);
  };
  for (const part of comps(seeds)) split(part, 0);

  // Which block gets the church: a big one near the ward's middle.
  // The church: in the precinct, or the best block that holds it (big, near the ward's middle), else the next.
  let churchBlock = -1;
  if (precinct) {
    blocks.push(precinct);
    if (church(R, precinct, wd.church!, r)) churchBlock = blocks.length - 1;
  }
  if (wd.church && churchBlock < 0) {
    const need = wd.church === "parish" ? 1100 : wd.church === "friary" ? 2400 : 4500;
    const order = blocks
      .map((b, bi) => {
        let sx = 0, sy = 0;
        for (const c of b) [sx, sy] = [sx + (c % w), sy + ((c / w) | 0)];
        return { bi, n: b.length, d: Math.hypot(x0 + sx / b.length - wd.cx, y0 + sy / b.length - wd.cy) };
      })
      .filter((o) => o.n >= 300 && blocks[o.bi] !== precinct)
      .sort((a, b) => (a.n >= need * 0.7 ? 0 : 1) - (b.n >= need * 0.7 ? 0 : 1) || a.d - a.n * 0.01 - (b.d - b.n * 0.01));
    for (const o of order.slice(0, 6)) if (church(R, blocks[o.bi]!, wd.church, r)) {
      churchBlock = o.bi;
      break;
    }
  }
  const homes: number[] = [];
  blocks.forEach((cells, bi) => {
    let sx = 0, sy = 0;
    for (const c of cells) [sx, sy] = [sx + (c % w), sy + ((c / w) | 0)];
    const bx = x0 + sx / cells.length, by = y0 + sy / cells.length;
    let zone: Zone = wd.zone;
    const outside = inWall && !inWall[Math.round(sy / cells.length) * w + Math.round(sx / cells.length)];
    if (outside && zone !== "farm" && zone !== "military") {
      // Suburbs (W5): rows along the roads out, cottages elsewhere.
      zone = town.roads.some((rd) => !rd.ring && nearLine(rd.pts, bx, by, 60)) ? "inner" : "outer";
    } else if (!town.wall && (zone === "inner" || zone === "core" || zone === "dense") && Math.hypot(bx, by) > town.radius * 0.85) zone = "outer";
    if (bi === churchBlock) return;
    if (cells === precinct) for (const c of cells) g[c] = T.PLAZA;
    else infill(R, cells, ZONES[zone], r, homes);
  });
  // Public buildings, then trades take homes: shops and inns on the busiest ways, docks on the quay.
  civicIn(R, wd, homes, r);
  tradesIn(R, wd, homes, r);
  streetTrades(R, wd.zone, homes, r);
  shapes(R, own, homes, wd.zone, r);
  for (let c = 0; c < w * h; c++) if (own[c] && g[c] === T.GRASS) g[c] = T.YARD;
  // Wells in the yards: one in most courtyards of the town, fewer out in the suburbs.
  const pWell = wd.zone === "outer" ? 0.25 : wd.zone === "farm" || wd.zone === "military" ? 0.15 : 0.6;
  for (const cells of blocks) {
    if (cells.length < 400 || r() > pWell) continue;
    let sx = 0, sy = 0, n = 0;
    for (const c of cells) if (g[c] === T.YARD) [sx, sy, n] = [sx + (c % w), sy + ((c / w) | 0), n + 1];
    if (n < 120) continue;
    const ci = Math.round(sx / n) - 1, cj = Math.round(sy / n) - 1;
    let clear = ci > 1 && cj > 1 && ci < w - 4 && cj < h - 4;
    for (let dj = -2; dj < 4 && clear; dj++) for (let di = -2; di < 4 && clear; di++) clear = own[(cj + dj) * w + ci + di] === 1 && g[(cj + dj) * w + ci + di] === T.YARD;
    if (clear) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) g[(cj + dj) * w + ci + di] = T.WELL;
  }
  let people = 0;
  const seen = new Set<number>();
  for (let c = 0; c < w * h; c++) if (own[c] && R.b[c]! >= 0 && !seen.has(R.b[c]!)) {
    seen.add(R.b[c]!);
    people += R.bs[R.b[c]!]!.people;
  }
  return { r: R, own, people };
}

/** A church in its block: churchyard round it; a friary adds a cloister, an abbey a cloister and ranges. */
function church(R: Raster, cells: Int32Array, kind: "parish" | "friary" | "abbey", r: () => number): boolean {
  // Smaller if it must: abbey, then friary, then a parish church. Nothing changes if none fits.
  const chain = kind === "abbey" ? (["abbey", "friary", "parish"] as const) : kind === "friary" ? (["friary", "parish"] as const) : (["parish"] as const);
  return chain.some((k) => churchIn(R, cells, k, r));
}

function churchIn(R: Raster, cells: Int32Array, kind: "parish" | "friary" | "abbey", r: () => number): boolean {
  const { w, g } = R;
  let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (const c of cells) {
    const i = c % w, j = (c / w) | 0;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const inBlock = new Set<number>(cells);
  const fits = (x: number, y: number, ww: number, hh: number) => {
    for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) if (!inBlock.has(j * w + i)) return false;
    return true;
  };
  const cw = i1 - i0 + 1, ch = j1 - j0 + 1;
  const big = kind === "parish" ? 1 : kind === "friary" ? 1.3 : 1.6;
  let L = Math.min(cw - 8, Math.round((24 + r() * 10) * big)), W = Math.max(7, Math.round(L * 0.32));
  for (let tries = 0; tries < 8 && L >= 14; tries++, L -= 3, W = Math.max(7, Math.round(L * 0.32))) {
    const cloister = kind !== "parish" ? Math.round(L * 0.7) : 0;
    const tower = Math.max(5, Math.round(W * 0.6));
    // Oriented east–west: tower at the west, chancel at the east; the cloister to the south.
    const totalW = tower + L + Math.round(L * 0.25), totalH = W + (cloister ? cloister + 1 : 0);
    if (totalW > cw - 4 || totalH > ch - 4) continue;
    const x = i0 + Math.floor((cw - totalW) / 2), y = j0 + Math.floor((ch - totalH) / 2);
    if (!fits(x, y, totalW, totalH)) continue;
    const X = R.x0 + x, Y = R.y0 + y;
    const cL = Math.round(L * 0.25), cW = Math.max(5, Math.round(W * 0.7));
    const rects = [...rect(X + tower, Y, L, W), ...rect(X + tower + L, Y + (W - cW) / 2, cL, cW), ...rect(X, Y + (W - tower) / 2, tower, tower)];
    if (kind !== "parish") {
      // Cloister: four ranges round a garth, against the nave's south wall.
      const cx = X + tower + Math.round((L - cloister) / 2), cy = Y + W + 1, t = 5;
      rects.push(...rect(cx, cy, cloister, t), ...rect(cx, cy + cloister - t, cloister, t), ...rect(cx, cy + t, t, cloister - 2 * t), ...rect(cx + cloister - t, cy + t, t, cloister - 2 * t));
    }
    for (const c of cells) g[c] = T.CHURCHYARD;
    const kindOf: TileKind = kind === "parish" ? "church" : kind;
    const b: TileBuilding = { rects, kind: kindOf, storeys: 2, people: kind === "parish" ? 2 : kind === "friary" ? 20 : 40, door: null };
    place(R, b);
    // The west door onto the churchyard.
    b.door = [X - 1, Y + (W >> 1)];
    if (g[(b.door[1] - R.y0) * w + b.door[0] - R.x0] !== T.CHURCHYARD) b.door = [X + tower + (L >> 1), Y + W];
    // Trees in the churchyard.
    for (let k = 0; k < 6; k++) {
      const c = cells[Math.floor(r() * cells.length)]!;
      if (g[c] === T.CHURCHYARD) R.trees.push(R.x0 + (c % w), R.y0 + ((c / w) | 0));
    }
    return true;
  }
  return false;
}

/** Put building `b` on the raster (its tiles become BUILDING). */
function place(R: Raster, b: TileBuilding): number {
  const id = R.bs.length;
  R.bs.push(b);
  for (let q = 0; q < b.rects.length; q += 4) fillRect(R, b.rects[q]!, b.rects[q + 1]!, b.rects[q + 2]!, b.rects[q + 3]!, (c) => {
    R.g[c] = T.BUILDING;
    R.b[c] = id;
  });
  return id;
}

function peopleOf(b: TileBuilding): number {
  if (b.kind === "warehouse" || b.kind === "barn" || b.kind === "shed" || STONE_KINDS.has(b.kind)) return 0;
  const floor = b.rects.reduce((s, _, q) => (q % 4 === 2 ? s + b.rects[q]! * b.rects[q + 1]! : s), 0) * b.storeys;
  const f = b.kind === "shop" || b.kind === "workshop" || b.kind === "tavern" ? 0.8 : b.kind === "barracks" ? 2 : 1;
  return Math.max(1, Math.round((floor / FLOOR_PER_PERSON) * f));
}

/**
 * Buildings round a block, every one fronting a way (A1). The block (any tile shape) is scanned from each side in
 * turn; along a side, plots of the zone's frontage take the first tiles in from the way, a house as deep as the zone
 * allows (set back a little where the side steps, e.g. a 45° street). The middle stays a shared yard, entered
 * through a gateway left open on the longest side (A2).
 */
function infill(R: Raster, cells: Int32Array, rule: ZoneRule, r: () => number, homes: number[]): void {
  const { w, g } = R;
  let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (const c of cells) {
    const i = c % w, j = (c / w) | 0;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const W = i1 - i0 + 1, H = j1 - j0 + 1;
  // Local mask: 1 block tile free, 2 taken (house or kept open).
  const m = new Uint8Array(W * H);
  for (const c of cells) m[(((c / w) | 0) - j0) * W + (c % w) - i0] = 1;
  const way = (i: number, j: number) => {
    const a = i + i0, b = j + j0;
    if (a < 0 || b < 0 || a >= w || b >= R.h) return false;
    return WAY.has(g[b * w + a]!);
  };
  if (rule.style === "farm") return farmstead(R, m, W, H, i0, j0, way, rule, r);
  // Rotations: (u, v) in a frame where the front is the top edge → (i, j) in the block.
  const frames = [
    { U: W, V: H, map: (u: number, v: number) => [u, v] as const },
    { U: W, V: H, map: (u: number, v: number) => [W - 1 - u, H - 1 - v] as const },
    { U: H, V: W, map: (u: number, v: number) => [W - 1 - v, u] as const },
    { U: H, V: W, map: (u: number, v: number) => [v, H - 1 - u] as const },
  ];
  // The gateway into the yard: a 3-tile passage in from the middle of the longest side.
  const gateSide = W >= H ? (r() < 0.5 ? 0 : 1) : r() < 0.5 ? 2 : 3;
  const detached = rule.style === "detached";
  const barracks = rule.style === "barracks";
  const sweep = (F: (typeof frames)[number], fi: number, gaps: boolean) => {
    const get = (u: number, v: number) => {
      const [i, j] = F.map(u, v);
      return m[j * W + i]!;
    };
    const set = (u: number, v: number, val: number) => {
      const [i, j] = F.map(u, v);
      m[j * W + i] = val;
    };
    // Front row per column: first block tile from the top, if a way is right above it.
    const top = new Int32Array(F.U).fill(-1);
    for (let u = 0; u < F.U; u++) {
      for (let v = 0; v < F.V; v++) {
        const val = get(u, v);
        if (!val) continue;
        const [pi, pj] = F.map(u, v - 1);
        if (val === 1 && way(pi, pj)) top[u] = v;
        break;
      }
    }
    if (!gaps && !detached && fi === gateSide && F.U > 20) {
      const gu = (F.U >> 1) - 1;
      if (top[gu]! >= 0) for (let v = top[gu]!; v < Math.min(F.V, top[gu]! + rule.depth[1] + 2); v++) for (let du = 0; du < 3; du++) if (get(gu + du, v) === 1) set(gu + du, v, 3);
    }
    const open = (u: number) => top[u]! >= 0 && get(u, top[u]!) === 1;
    /** A house `fw` wide at column u, as deep as the first of `depths` that fits. */
    const tryPlace = (u: number, fw: number, depths: number[]): boolean => {
      if (u + fw > F.U) return false;
      let lo = Infinity, hi = -Infinity;
      for (let q = u; q < u + fw; q++) {
        if (top[q]! < 0) return false;
        lo = Math.min(lo, top[q]!);
        hi = Math.max(hi, top[q]!);
      }
      if (hi - lo > 4) return false;
      const front = hi + (detached ? between(r, [1, 3]) : 0);
      let dp = 0;
      for (const d of depths) {
        let bad = false;
        for (let q = u; q < u + fw && !bad; q++) for (let v = front; v < front + d; v++) if (v >= F.V || get(q, v) !== 1) {
          bad = true;
          break;
        }
        if (!bad) {
          dp = d;
          break;
        }
      }
      if (!dp) return false;
      for (let q = u; q < u + fw; q++) {
        // The steps in front of a set-back house: paved forecourt (detached: front garden).
        for (let v = top[q]!; v < front; v++) set(q, v, 4);
        for (let v = front; v < front + dp; v++) set(q, v, 2);
      }
      const [ai, aj] = F.map(u, front), [bi, bj] = F.map(u + fw - 1, front + dp - 1);
      const X = R.x0 + i0 + Math.min(ai, bi), Y = R.y0 + j0 + Math.min(aj, bj);
      const rects = rect(X, Y, Math.abs(bi - ai) + 1, Math.abs(bj - aj) + 1);
      // Door: the middle of the front, one tile out.
      const [di, dj] = F.map(u + (fw >> 1), front - 1);
      const b: TileBuilding = { rects, kind: rule.home, storeys: between(r, rule.storeys), people: 0, door: [R.x0 + i0 + di, R.y0 + j0 + dj] };
      // A back wing into the yard, narrower, if a yard is left behind it.
      if (rule.wing && fw >= 6 && r() < rule.wing) {
        const ww = Math.max(4, fw - 2 - Math.floor(r() * 2)), wl = 4 + Math.floor(r() * 3);
        let room = true;
        for (let q = u; q < u + ww && room; q++) for (let v = front + dp; v < front + dp + wl + 2; v++) if (v >= F.V || get(q, v) !== 1) {
          room = false;
          break;
        }
        if (room) {
          for (let q = u; q < u + ww; q++) for (let v = front + dp; v < front + dp + wl; v++) set(q, v, 2);
          const [ci, cj] = F.map(u, front + dp), [ei, ej] = F.map(u + ww - 1, front + dp + wl - 1);
          b.rects.push(...rect(R.x0 + i0 + Math.min(ci, ei), R.y0 + j0 + Math.min(cj, ej), Math.abs(ei - ci) + 1, Math.abs(ej - cj) + 1));
        }
      }
      b.people = peopleOf(b);
      homes.push(place(R, b));
      return true;
    };
    const shallow = (d: number) => {
      const out: number[] = [];
      for (let x = d; x >= Math.max(5, rule.depth[0] - 3); x--) out.push(x);
      return out;
    };
    let u = 0;
    while (u < F.U) {
      if (!open(u)) {
        u++;
        continue;
      }
      if (gaps) {
        // A run of open frontage left between houses: filled with as many houses as fit, evenly.
        let e = u;
        while (e < F.U && open(e) && Math.abs(top[e]! - top[u]!) <= 4) e++;
        const L = e - u;
        if (L >= 4) {
          const n = Math.max(1, Math.round(L / ((rule.front[0] + rule.front[1]) / 2)));
          let x = u;
          for (let q = 0; q < n; q++) {
            const fw = q === n - 1 ? e - x : Math.floor(L / n);
            if (fw >= 4) tryPlace(x, fw, shallow(rule.depth[1]));
            x += fw;
          }
        }
        u = e;
        continue;
      }
      let done = false;
      for (let fw = between(r, rule.front); fw >= rule.front[0] && !done; fw--) done = tryPlace(u, fw, shallow(between(r, rule.depth)));
      if (!done) {
        u++;
        continue;
      }
      while (u < F.U && get(u, top[u]! < 0 ? 0 : top[u]!) !== 1 && top[u]! >= 0) u++;
      // Detached: a gap to the next house (garden, path).
      if (detached || barracks) u += between(r, detached ? [2, 5] : [3, 5]);
    }
  };
  frames.forEach((F, fi) => sweep(F, fi, false));
  if (!detached && !barracks) frames.forEach((F, fi) => sweep(F, fi, true));
  // What is left: the yard (gardens in the suburbs), forecourts paved.
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = m[j * W + i]!;
    if (!v) continue;
    const c = (j + j0) * w + i + i0;
    if (g[c] === T.BUILDING) continue;
    g[c] = v === 4 ? (detached ? T.GARDEN : T.PLAZA) : v === 3 ? T.ALLEY : detached ? T.GARDEN : barracks ? T.PLAZA : T.YARD;
    if ((v === 1 && detached && hash(i + i0, j + j0, 7) < 0.03) || (v === 1 && !detached && hash(i + i0, j + j0, 9) < 0.006)) R.trees.push(R.x0 + i + i0, R.y0 + j + j0);
  }
}

/** A farmstead at the front of a farm block (farmhouse and barn round a yard); fields behind. */
function farmstead(R: Raster, m: Uint8Array, W: number, H: number, i0: number, j0: number, way: (i: number, j: number) => boolean, rule: ZoneRule, r: () => number): void {
  const { w, g } = R;
  // The side with a way: the first row/column of block tiles that touches one.
  let fx = -1, fy = -1;
  for (let j = 0; j < H && fx < 0; j++) for (let i = 0; i < W; i++) if (m[j * W + i] && way(i, j - 1)) {
    [fx, fy] = [i, j];
    break;
  }
  const fw = between(r, rule.front), dp = between(r, rule.depth);
  const fits = (x: number, y: number, ww: number, hh: number) => {
    for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) if (i < 0 || j < 0 || i >= W || j >= H || m[j * W + i] !== 1) return false;
    return true;
  };
  if (fx >= 0 && fits(fx, fy, fw, dp)) {
    const house: TileBuilding = { rects: rect(R.x0 + i0 + fx, R.y0 + j0 + fy, fw, dp), kind: "farmhouse", storeys: 1, people: 0, door: [R.x0 + i0 + fx + (fw >> 1), R.y0 + j0 + fy - 1] };
    house.people = peopleOf(house);
    place(R, house);
    for (let j = fy; j < fy + dp; j++) for (let i = fx; i < fx + fw; i++) m[j * W + i] = 2;
    const bw = 8 + Math.floor(r() * 3), bl = 14 + Math.floor(r() * 6);
    if (fits(fx + fw + 6, fy, bw, bl)) place(R, { rects: rect(R.x0 + i0 + fx + fw + 6, R.y0 + j0 + fy, bw, bl), kind: "barn", storeys: 1, people: 0, door: null });
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const c = (j + j0) * w + i + i0;
    if (m[j * W + i] !== 1 || g[c] === T.BUILDING) continue;
    const near = fx >= 0 && Math.abs(i - fx) < 30 && Math.abs(j - fy) < 24;
    g[c] = near ? T.YARD : (Math.floor((i + i0) / 3) + Math.floor((j + j0) / 40)) % 2 ? T.FIELD : T.FIELD2;
  }
}

/** The ward's trades take its homes: inns and shops where the door is on a road or square, docks on the quay. */
function tradesIn(R: Raster, wd: Ward, homes: number[], r: () => number): void {
  if (!wd.trades.length || !homes.length) return;
  const doorOn = (b: TileBuilding) => {
    if (!b.door) return T.GRASS;
    const i = b.door[0] - R.x0, j = b.door[1] - R.y0;
    return i >= 0 && j >= 0 && i < R.w && j < R.h ? R.g[j * R.w + i]! : T.GRASS;
  };
  const left = homes.slice();
  const kindOf: Record<TradeKind, TileKind> = {
    shop: "shop", tavern: "tavern", smithy: "workshop", tannery: "workshop", mill: "workshop", chapel: "house", guard: "house",
    brewery: "workshop", pottery: "workshop", dock: "warehouse", hall: "guildhall", school: "house",
  };
  for (const t of wd.trades) {
    if (!left.length) break;
    const want = (b: TileBuilding) => {
      const on = doorOn(b);
      switch (t.kind) {
        case "dock": return on === T.QUAY ? 3 : 0;
        case "tavern": return on === T.ROAD || on === T.PLAZA ? 3 : 1;
        case "shop": return on === T.ROAD || on === T.PLAZA ? 2 : on === T.STREET ? 1 : 0.3;
        case "hall": return on === T.PLAZA || on === T.ROAD ? 3 : 1;
        default: return on === T.ALLEY || on === T.STREET ? 2 : 1;
      }
    };
    let best = 0, score = -Infinity;
    for (let q = 0; q < Math.min(left.length, 24); q++) {
      const k = Math.floor(r() * left.length);
      const s = want(R.bs[left[k]!]!) + r() * 0.5;
      if (s > score) [score, best] = [s, k];
    }
    const id = left.splice(best, 1)[0]!;
    const b = R.bs[id]!;
    b.kind = kindOf[t.kind];
    b.trade = t.name;
    if (t.kind === "tavern" || t.kind === "hall") b.storeys = Math.max(b.storeys, 2);
    b.people = peopleOf(b);
  }
}

const TRADE_NAMES: Record<"shop" | "workshop" | "tavern", string[]> = {
  shop: ["baker", "butcher", "draper", "mercer", "chandler", "apothecary", "spicer", "fishmonger", "cordwainer", "goldsmith", "haberdasher", "grocer"],
  workshop: ["smith", "cooper", "carpenter", "weaver", "dyer", "potter", "wheelwright", "saddler", "fuller", "joiner", "glover", "cutler"],
  tavern: ["inn", "alehouse", "tavern"],
};
/** Share of homes with a shop or workshop on the ground floor, by zone, and the mix (shop, workshop, tavern). */
const STREET_TRADE: Record<Zone, [number, number, number, number]> = {
  core: [0.4, 0.5, 0.4, 0.1], inner: [0.28, 0.25, 0.65, 0.1], close: [0.12, 0.6, 0.3, 0.1], castle: [0.1, 0.3, 0.6, 0.1],
  dense: [0.2, 0.15, 0.7, 0.15], outer: [0.09, 0.05, 0.8, 0.15], farm: [0, 0, 0, 0], military: [0, 0, 0, 0],
};

/** Ground-floor shops, workshops and alehouses: the family lives above, so the people stay. */
function streetTrades(R: Raster, zone: Zone, homes: number[], r: () => number): void {
  const [share, ps, pw] = STREET_TRADE[zone];
  if (!share) return;
  for (const id of homes) {
    const b = R.bs[id]!;
    if (b.kind !== "house" && b.kind !== "hovel" && b.kind !== "cottage") continue;
    const on = b.door ? R.g[(b.door[1] - R.y0) * R.w + b.door[0] - R.x0] : T.GRASS;
    const busy = on === T.ROAD || on === T.PLAZA ? 1.7 : on === T.STREET || on === T.DIRT ? 1 : 0.45;
    if (r() > share * busy) continue;
    const v = r(), kind = v < ps ? "shop" : v < ps + pw ? "workshop" : "tavern";
    const names = TRADE_NAMES[kind];
    b.kind = kind;
    b.trade = names[Math.floor(r() * names.length)]!;
  }
}

// ---------- building shapes ----------

type Side = "N" | "S" | "E" | "W";
/** Which side of its main body a building's door is on (the street side). */
function frontOf(b: TileBuilding): Side | null {
  if (!b.door) return null;
  const [x, y, w, h] = b.rects as [number, number, number, number];
  const [dx, dy] = b.door;
  return dy < y ? "N" : dy >= y + h ? "S" : dx < x ? "W" : dx >= x + w ? "E" : null;
}

/**
 * Shapes beyond the box (CITY-MORPHOLOGY, building typology), grown into the yard behind:
 * inns round a stable yard (U), corner houses (L), merchants' houses round a closed court, halls with a tower,
 * the hospital with its chapel, a shed behind workshops.
 */
function shapes(R: Raster, own: Uint8Array, homes: number[], zone: Zone, r: () => number): void {
  const { w, h, g } = R;
  const tile = (x: number, y: number) => (x < R.x0 || y < R.y0 || x >= R.x0 + w || y >= R.y0 + h ? -1 : (y - R.y0) * w + x - R.x0);
  /** Open yard (or the building's own tiles, if `self` is given) all over the rect. */
  const freeRect = (x: number, y: number, rw: number, rh: number, self = -1) => {
    for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) {
      const c = tile(i, j);
      if (c < 0 || !own[c]) return false;
      if (self >= 0 && R.b[c] === self) continue;
      if (R.b[c]! >= 0 || (g[c] !== T.YARD && g[c] !== T.GARDEN)) return false;
    }
    return true;
  };
  const claim = (id: number, x: number, y: number, rw: number, rh: number) => {
    fillRect(R, x, y, rw, rh, (c) => {
      g[c] = T.BUILDING;
      R.b[c] = id;
    });
    R.bs[id]!.rects.push(x, y, rw, rh);
  };
  /** A strip behind the main body: `off` along the back, `along` wide, `depth` deep, `gap` off the wall. */
  const behind = (b: TileBuilding, side: Side, off: number, along: number, depth: number, gap = 0): [number, number, number, number] => {
    const [x, y, bw, bh] = b.rects as [number, number, number, number];
    switch (side) {
      case "N": return [x + off, y + bh + gap, along, depth];
      case "S": return [x + off, y - gap - depth, along, depth];
      case "W": return [x + bw + gap, y + off, depth, along];
      case "E": return [x - gap - depth, y + off, depth, along];
    }
  };
  const width = (b: TileBuilding, side: Side) => (side === "N" || side === "S" ? b.rects[2]! : b.rects[3]!);
  const merge = (id: number, nid: number) => {
    const n = R.bs[nid]!, b = R.bs[id]!;
    for (let k = 0; k < n.rects.length; k += 4) fillRect(R, n.rects[k]!, n.rects[k + 1]!, n.rects[k + 2]!, n.rects[k + 3]!, (c) => (R.b[c] = id));
    // The main body grows along the street when the neighbour shares the front line.
    const [x, y, bw, bh] = b.rects as [number, number, number, number], [nx, ny, nw, nh] = n.rects as [number, number, number, number];
    const side = frontOf(b);
    if ((side === "N" || side === "S") && bh === nh && y === ny && (nx === x + bw || nx + nw === x)) b.rects.splice(0, 4, Math.min(x, nx), y, bw + nw, bh);
    else if ((side === "E" || side === "W") && bw === nw && x === nx && (ny === y + bh || ny + nh === y)) b.rects.splice(0, 4, x, Math.min(y, ny), bw, bh + nh);
    else if ((side === "N" || side === "S") && (nx === x + bw || nx + nw === x)) {
      // Same street front, different depths: the front range runs across both at the shallower depth, the rest stays.
      const d = Math.min(bh, nh), fy = side === "N" ? y : y + bh - d;
      const rest = (rx: number, ry: number, rw: number, rh: number) => (rh > d ? [rx, side === "N" ? ry + d : ry, rw, rh - d] : []);
      const extra = [...rest(x, y, bw, bh), ...rest(nx, ny, nw, nh)];
      b.rects.splice(0, 4, Math.min(x, nx), fy, bw + nw, d, ...extra);
    } else if ((side === "E" || side === "W") && (ny === y + bh || ny + nh === y)) {
      const d = Math.min(bw, nw), fx = side === "W" ? x : x + bw - d;
      const rest = (rx: number, ry: number, rw: number, rh: number) => (rw > d ? [side === "W" ? rx + d : rx, ry, rw - d, rh] : []);
      const extra = [...rest(x, y, bw, bh), ...rest(nx, ny, nw, nh)];
      b.rects.splice(0, 4, fx, Math.min(y, ny), d, bh + nh, ...extra);
    }
    else b.rects.push(n.rects[0]!, n.rects[1]!, n.rects[2]!, n.rects[3]!);
    for (let k = 4; k < n.rects.length; k += 4) b.rects.push(n.rects[k]!, n.rects[k + 1]!, n.rects[k + 2]!, n.rects[k + 3]!);
    b.people += n.people;
    const q = homes.indexOf(nid);
    if (q >= 0) homes.splice(q, 1);
  };
  const neighbour = (id: number, same: boolean) => {
    const b = R.bs[id]!, side = frontOf(b);
    return homes.find((h2) => {
      if (h2 === id) return false;
      const n = R.bs[h2]!;
      if (n.kind !== "house" && n.kind !== "hovel" && n.kind !== "cottage") return false;
      const ns = frontOf(n);
      if (!ns || !touches(b, n)) return false;
      return same ? ns === side && frontLine(n, side) === frontLine(b, side) : ns !== side;
    });
  };
  const frontLine = (b: TileBuilding, side: Side) =>
    side === "N" ? b.rects[1]! : side === "S" ? b.rects[1]! + b.rects[3]! : side === "W" ? b.rects[0]! : b.rects[0]! + b.rects[2]!;
  const tight = zone === "core" || zone === "inner" || zone === "close" || zone === "castle";
  for (const id of homes.slice()) {
    if (!homes.includes(id)) continue;
    const b = R.bs[id]!, side = frontOf(b);
    if (!side) continue;
    if (b.kind === "tavern") {
      // An inn: wider than a house, two wings back round the stable yard.
      if (width(b, side) < 10) {
        const n = neighbour(id, true);
        if (n !== undefined) merge(id, n);
      }
      const W = width(b, side), d = 6 + Math.floor(r() * 4), ww = W >= 12 ? 4 : 3;
      if (W >= 9) {
        for (const off of [0, W - ww]) {
          const a = behind(b, side, off, ww, d);
          if (freeRect(...a, id)) claim(id, ...a);
        }
      } else {
        const a = behind(b, side, 0, Math.max(3, W - 2), d);
        if (freeRect(...a)) claim(id, ...a);
      }
      b.storeys = Math.max(2, b.storeys);
    } else if (b.kind === "workshop") {
      // A shed in the yard behind (forge, store), a tile off the back wall.
      const a = behind(b, side, 1, Math.min(4, width(b, side) - 2), 3, 2);
      if (r() < 0.55 && freeRect(a[0] - 1, a[1] - 1, a[2] + 2, a[3] + 2)) {
        const sid = R.bs.length;
        R.bs.push({ rects: [], kind: "shed", storeys: 1, people: 0, door: null });
        claim(sid, ...a);
      }
    } else if ((b.kind === "house" || b.kind === "hovel") && tight) {
      if ((zone === "core" && r() < 0.3) || (zone === "inner" && r() < 0.08)) {
        // A merchant's house: two plots, ranges round a closed court.
        if (width(b, side) < 11) {
          const n = neighbour(id, true);
          if (n !== undefined) merge(id, n);
        }
        const W = width(b, side), d = 5 + Math.floor(r() * 2);
        const closed = W >= 11 && freeRect(...behind(b, side, 0, W, d + 3), id);
        const open = !closed && W >= 10 && freeRect(...behind(b, side, 0, 3, d), id) && freeRect(...behind(b, side, W - 3, 3, d), id);
        if (closed || open) {
          claim(id, ...behind(b, side, 0, 3, d));
          claim(id, ...behind(b, side, W - 3, 3, d));
          if (closed) claim(id, ...behind(b, side, 0, W, 3, d));
          b.kind = "townhouse";
          b.storeys = Math.max(3, b.storeys);
          b.people = peopleOf(b);
          continue;
        }
      }
      // A corner house: two fronts on two streets become one L.
      if (r() < 0.5) {
        const n = neighbour(id, false);
        if (n !== undefined && R.bs[n]!.rects.length === 4 && b.rects.length === 4) merge(id, n);
      }
    }
  }
  // Public buildings: halls with a tower at the front corner, the hospital with its chapel.
  const seen = new Set<number>();
  for (let c = 0; c < w * h; c++) {
    const id = R.b[c]!;
    if (id < 0 || !own[c] || seen.has(id)) continue;
    seen.add(id);
    const b = R.bs[id]!, side = frontOf(b);
    if (!side) continue;
    const [x, y, bw, bh] = b.rects as [number, number, number, number];
    if ((b.kind === "guildhall" || b.kind === "courthouse") && Math.min(bw, bh) >= 7) {
      const t = 5, left = r() < 0.5;
      const tx = side === "N" || side === "S" ? (left ? x : x + bw - t) : side === "W" ? x : x + bw - t;
      const ty = side === "E" || side === "W" ? (left ? y : y + bh - t) : side === "N" ? y : y + bh - t;
      b.rects.push(tx, ty, t, t);
      b.storeys = Math.max(3, b.storeys);
    } else if (b.kind === "hospital") {
      // The chapel at the end of the infirmary hall, into the yard.
      const a = behind(b, side, Math.max(0, width(b, side) - 7), 6, 7);
      if (freeRect(...a)) claim(id, ...a);
    }
  }
}

/** Do two buildings share a wall at least 3 m long? */
function touches(a: TileBuilding, b: TileBuilding): boolean {
  for (let p = 0; p < a.rects.length; p += 4) for (let q = 0; q < b.rects.length; q += 4) {
    const ax = a.rects[p]!, ay = a.rects[p + 1]!, aw = a.rects[p + 2]!, ah = a.rects[p + 3]!;
    const bx = b.rects[q]!, by = b.rects[q + 1]!, bw = b.rects[q + 2]!, bh = b.rects[q + 3]!;
    const oy = Math.min(ay + ah, by + bh) - Math.max(ay, by), ox = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
    if ((ax + aw === bx || bx + bw === ax) && oy >= 3) return true;
    if ((ay + ah === by || by + bh === ay) && ox >= 3) return true;
  }
  return false;
}

/** The ward's public buildings take its biggest homes on a good way (customs on the quay). */
function civicIn(R: Raster, wd: Ward, homes: number[], r: () => number): void {
  for (const kind of wd.civic) {
    let best = -1, score = -Infinity;
    for (let q = 0; q < homes.length; q++) {
      const b = R.bs[homes[q]!]!;
      if (b.kind !== "house" && b.kind !== "hovel" && b.kind !== "cottage") continue;
      const on = b.door ? R.g[(b.door[1] - R.y0) * R.w + b.door[0] - R.x0] : T.GRASS;
      let area = 0;
      for (let k = 0; k < b.rects.length; k += 4) area += b.rects[k + 2]! * b.rects[k + 3]!;
      const way = kind === "customs" ? (on === T.QUAY ? 200 : 0) : on === T.PLAZA ? 120 : on === T.ROAD ? 90 : on === T.STREET ? 40 : 0;
      const s2 = area + way + r() * 20;
      if (s2 > score) [score, best] = [s2, q];
    }
    if (best < 0) break;
    const id = homes.splice(best, 1)[0]!;
    const b = R.bs[id]!;
    // A hall takes in its neighbours on the street: a public building is two to four house plots wide.
    const more = kind === "hospital" ? 3 : kind === "guildhall" || kind === "courthouse" ? 2 : 1;
    for (let m = 0; m < more; m++) {
      const q = homes.findIndex((h2) => {
        const n = R.bs[h2]!;
        return (n.kind === "house" || n.kind === "hovel" || n.kind === "cottage") && touches(b, n);
      });
      if (q < 0) break;
      const n = R.bs[homes.splice(q, 1)[0]!]!;
      for (let k = 0; k < n.rects.length; k += 4) fillRect(R, n.rects[k]!, n.rects[k + 1]!, n.rects[k + 2]!, n.rects[k + 3]!, (c) => (R.b[c] = id));
      b.rects.push(...n.rects);
    }
    b.kind = kind;
    b.storeys = Math.max(b.storeys, kind === "granary" ? 3 : 2);
    b.people = kind === "hospital" ? 12 : 2;
  }
}

// ---------- reading the town ----------

/**
 * The town's tiles over a window (whole metres from the centre): what the RPG would load and NPCs path on.
 * Builds the districts it touches.
 */
export function tileWindow(town: TileTown, x0: number, y0: number, x1: number, y1: number): Raster {
  const { R } = stampGlobal(town, x0, y0, x1 - x0, y1 - y0);
  const ids = new Map<TileBuilding, number>();
  R.bs.forEach((b, i) => ids.set(b, i));
  town.wards.forEach((wd, wi) => {
    if (wd.poly.length < 6 || wd.x1 + 10 < x0 || wd.x0 - 10 > x1 || wd.y1 + 10 < y0 || wd.y0 - 10 > y1) return;
    const D = districtOf(town, wi), S = D.r;
    const a0 = Math.max(x0, S.x0), a1 = Math.min(x1, S.x0 + S.w), b0 = Math.max(y0, S.y0), b1 = Math.min(y1, S.y0 + S.h);
    for (let y = b0; y < b1; y++) for (let x = a0; x < a1; x++) {
      const s = (y - S.y0) * S.w + x - S.x0;
      if (!D.own[s]) continue;
      const c = (y - y0) * R.w + x - x0;
      R.g[c] = S.g[s]!;
      const bi = S.b[s]!;
      if (bi >= 0) {
        const b = S.bs[bi]!;
        let id = ids.get(b);
        if (id === undefined) {
          id = R.bs.length;
          R.bs.push(b);
          ids.set(b, id);
        }
        R.b[c] = id;
      } else R.b[c] = -1;
    }
    for (let t = 0; t < S.trees.length; t += 2) {
      const x = S.trees[t]!, y = S.trees[t + 1]!;
      if (x >= x0 && x < x1 && y >= y0 && y < y1 && D.own[(y - S.y0) * S.w + x - S.x0]) R.trees.push(x, y);
    }
  });
  return R;
}

/** Every building of the town (builds every district). */
export function allTileBuildings(town: TileTown): TileBuilding[] {
  const out = town.landmarks.slice();
  const seen = new Set(out);
  town.wards.forEach((wd, wi) => {
    if (wd.poly.length < 6) return;
    const D = districtOf(town, wi);
    for (let c = 0; c < D.own.length; c++) {
      const bi = D.r.b[c]!;
      if (!D.own[c] || bi < 0) continue;
      const b = D.r.bs[bi]!;
      if (!seen.has(b)) {
        seen.add(b);
        out.push(b);
      }
    }
  });
  return out;
}

/** Can people walk from the window's edge to every door in it? Flood over the window's walkable tiles. */
export function tileAccess(town: TileTown, x0: number, y0: number, x1: number, y1: number, inset = 0): { R: Raster; total: number; unreached: TileBuilding[] } {
  const R = tileWindow(town, x0, y0, x1, y1);
  const { w, h, g } = R;
  const reach = new Uint8Array(w * h);
  const q: number[] = [];
  const seed = (c: number) => {
    if (!reach[c] && !SOLID.has(g[c]!)) {
      reach[c] = 1;
      q.push(c);
    }
  };
  for (let i = 0; i < w; i++) seed(i), seed((h - 1) * w + i);
  for (let j = 0; j < h; j++) seed(j * w), seed(j * w + w - 1);
  for (let k = 0; k < q.length; k++) {
    const c = q[k]!, i = c % w;
    if (i > 0) seed(c - 1);
    if (i < w - 1) seed(c + 1);
    if (c >= w) seed(c - w);
    if (c < w * (h - 1)) seed(c + w);
  }
  const unreached: TileBuilding[] = [];
  let total = 0;
  for (const b of R.bs) {
    if (NO_DOOR_KINDS.has(b.kind)) continue;
    let inside = true;
    for (let q2 = 0; q2 < b.rects.length && inside; q2 += 4) {
      if (b.rects[q2]! < x0 + inset || b.rects[q2 + 1]! < y0 + inset || b.rects[q2]! + b.rects[q2 + 2]! > x1 - inset || b.rects[q2 + 1]! + b.rects[q2 + 3]! > y1 - inset) inside = false;
    }
    const d = b.door;
    const i = d ? d[0] - x0 : -1, j = d ? d[1] - y0 : -1;
    // A door just past the window's edge is judged by a window that holds it.
    if (!inside || (d && (i < 0 || j < 0 || i >= w || j >= h))) continue;
    total++;
    if (!d || !reach[j * w + i]) unreached.push(b);
  }
  return { R, total, unreached };
}

/**
 * Lit windows at night (x, y pairs in metres, on the building's edge): deterministic per building and night
 * (`night` varies which houses are up late). No real light: a cue for the renderer.
 */
export function buildingLights(b: TileBuilding, night = 0): number[] {
  const x = b.rects[0]!, y = b.rects[1]!, w = b.rects[2]!, h = b.rects[3]!;
  const p: number = BUILDING_TYPES[b.kind].lit;
  if (!p || hash(x, y, 4099 + night) >= p) return [];
  const out: number[] = [];
  const n = Math.min(b.kind === "tavern" || b.kind === "cathedral" || b.kind === "castlehall" ? 5 : 3, 1 + Math.floor((w + h) / 9));
  const per = 2 * (w + h);
  for (let i = 0; i < n; i++) {
    // A point round the perimeter, just inside the wall.
    let t = Math.floor(hash(x + i * 7, y - i * 13, 4111 + night) * per);
    if (t < w) out.push(x + t + 0.5, y + 0.6);
    else if ((t -= w) < h) out.push(x + w - 0.6, y + t + 0.5);
    else if ((t -= h) < w) out.push(x + w - t - 0.5, y + h - 0.6);
    else out.push(x + 0.6, y + h - (t - w) - 0.5);
  }
  return out;
}

/** Is a ward's district already built (for drawing far views cheaply)? */
export function districtBuilt(town: TileTown, wi: number): boolean {
  return !!CTX.get(town)!.built[wi];
}

/** Dry ground at a metre point. */
export function tileDry(town: TileTown): (x: number, y: number) => boolean {
  return CTX.get(town)!.dry;
}
