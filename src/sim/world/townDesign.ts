// Town designs (v0.7, town editor): a settlement shaped by hand, stored as plain
// JSON and baked into the scenario (public/world/<world>/towns-534.json).
//
// A design never stores buildings or lots: it holds what a person shaped — the
// cells the town covers, its centre, the wards they locked, the main roads, the
// wall and the landmarks — plus the seed of the generator that fills everything
// else. The same design and seed always give the same plan (render/townDesign.ts).
//
// Rules of the format (v1):
// - Coordinates are tiles (floats); `cell` and `cells` are WORLD cell ids (the same
//   ids kingdoms-534.json uses), seat first. The sim maps them to its cells.
// - Only LOCKED wards are kept by the generator: an unlocked ward is the
//   generator's own and is regenerated from the seed (export drops them). Editing
//   a ward locks it.
// - `roads`, when given, replace the generated main roads; `wall`, when given,
//   replaces the generated wall. Empty / absent = generated.
// - Wards over water are clipped: no lot is ever built on water (the generator
//   drops wet lots); validation only warns.
// Pure data and checks: no Pixi, no DOM, nothing random.

export const TOWN_DESIGN_VERSION = 1;

export const WARD_KINDS = ["market", "castle", "cathedral", "merchant", "patriciate", "craft", "common", "military", "slum", "farm"] as const;
export type WardKind = (typeof WARD_KINDS)[number];

export const LAYOUT_VARIANTS = ["radial", "grid", "ribbon", "compact"] as const;
export type LayoutVariant = (typeof LAYOUT_VARIANTS)[number];

export const LANDMARK_KINDS = ["keep", "cathedral", "market", "docks", "bridge", "gate", "custom"] as const;
export type LandmarkKind = (typeof LANDMARK_KINDS)[number];

export type SeatKind = "castle" | "city" | "temple";

export interface WardDesign {
  /** Closed polygon, flat x0,y0,x1,y1,… (tiles); may be concave. */
  poly: number[];
  kind: WardKind;
  /** 0..1, 0.5 = the generator's own density. */
  density?: number;
  /** Craft quarters: the guild that works here. */
  guild?: string;
  locked?: boolean;
}

export interface RoadDesign {
  /** Polyline, flat (tiles), from the square outward. */
  pts: number[];
  /** Main road (wide, gates) or a lane. */
  main: boolean;
  locked?: boolean;
}

export interface WallDesign {
  /** Closed polyline, flat (tiles). */
  pts: number[];
  /** Vertex indices that are gates. */
  gates: number[];
  locked?: boolean;
}

export interface LandmarkDesign {
  kind: LandmarkKind;
  x: number;
  y: number;
  label?: string;
}

export interface TownDesign {
  v: 1;
  /** Stable key: "cell:<seat world cell>". */
  id: string;
  /** Seat world cell. */
  cell: number;
  /** Overrides the settlement's name (applied to the sim at scenario start). */
  name?: string;
  /** Overrides the seat's holding kind (applied to the sim at scenario start). */
  holding?: SeatKind;
  /** Drawn as a farming hamlet (few wards, no quarters). */
  rural?: boolean;
  seed: number;
  centre: [number, number];
  /** World cells the town covers, seat first (urban sprawl). */
  cells: number[];
  /** Population the editor previews it at (and the bake drafted it for). Drawing in play uses the real population. */
  size?: number;
  /** 0..1 for all generated wards (0.5 = default). */
  density?: number;
  variant?: LayoutVariant;
  wards: WardDesign[];
  roads: RoadDesign[];
  wall?: WallDesign;
  landmarks: LandmarkDesign[];
  locks?: { centre?: boolean; cells?: boolean };
}

export interface TownDesignFile {
  v: 1;
  towns: TownDesign[];
}

export const designId = (seatCell: number) => `cell:${seatCell}`;

/** A new design for a seat, generated from a seed. */
export function blankDesign(seatCell: number, x: number, y: number, seed: number): TownDesign {
  return { v: 1, id: designId(seatCell), cell: seatCell, seed, centre: [x, y], cells: [seatCell], wards: [], roads: [], landmarks: [] };
}

// ---------- parsing (never throws on bad data: drops what is broken and says why) ----------

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const numArr = (v: unknown, min: number): v is number[] => Array.isArray(v) && v.length >= min && v.length % 2 === 0 && v.every(isNum);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** Why a design is malformed (shape only), or null. */
export function designShapeError(d: unknown): string | null {
  const t = d as Partial<TownDesign> | null;
  if (!t || typeof t !== "object") return "not an object";
  if (t.v !== TOWN_DESIGN_VERSION) return `unknown design version ${String(t.v)}`;
  if (typeof t.id !== "string" || !t.id) return "missing id";
  if (!isInt(t.cell) || t.cell < 0) return "bad seat cell";
  if (!isInt(t.seed)) return "bad seed";
  if (!Array.isArray(t.centre) || t.centre.length !== 2 || !t.centre.every(isNum)) return "bad centre";
  if (!Array.isArray(t.cells) || !t.cells.length || !t.cells.every((c) => isInt(c) && c >= 0)) return "bad cells";
  if (t.cells[0] !== t.cell) return "the seat cell must come first in cells";
  if (new Set(t.cells).size !== t.cells.length) return "a cell is listed twice";
  if (t.name !== undefined && typeof t.name !== "string") return "bad name";
  if (t.holding !== undefined && !oneOf(["castle", "city", "temple"] as const, t.holding)) return "bad holding";
  if (t.rural !== undefined && typeof t.rural !== "boolean") return "bad rural flag";
  if (t.size !== undefined && !(isNum(t.size) && t.size >= 0)) return "bad size";
  if (t.density !== undefined && !(isNum(t.density) && t.density >= 0 && t.density <= 1)) return "bad density";
  if (t.variant !== undefined && !oneOf(LAYOUT_VARIANTS, t.variant)) return `unknown variant ${String(t.variant)}`;
  if (!Array.isArray(t.wards)) return "bad wards";
  for (const [i, w] of t.wards.entries()) {
    if (!w || !numArr(w.poly, 6)) return `ward ${i}: bad polygon`;
    if (!oneOf(WARD_KINDS, w.kind)) return `ward ${i}: unknown kind ${String(w.kind)}`;
    if (w.density !== undefined && !(isNum(w.density) && w.density >= 0 && w.density <= 1)) return `ward ${i}: bad density`;
  }
  if (!Array.isArray(t.roads)) return "bad roads";
  for (const [i, r] of t.roads.entries()) if (!r || !numArr(r.pts, 4) || typeof r.main !== "boolean") return `road ${i}: bad polyline`;
  if (t.wall !== undefined) {
    if (!numArr(t.wall.pts, 0) || !Array.isArray(t.wall.gates) || !t.wall.gates.every(isInt)) return "bad wall";
  }
  if (!Array.isArray(t.landmarks)) return "bad landmarks";
  for (const [i, l] of t.landmarks.entries()) if (!l || !oneOf(LANDMARK_KINDS, l.kind) || !isNum(l.x) || !isNum(l.y)) return `landmark ${i}: bad`;
  return null;
}

/** Read a towns file; broken designs are dropped with a warning. Unknown file versions give no towns. */
export function parseTownFile(json: unknown): { towns: TownDesign[]; warnings: string[] } {
  const f = json as Partial<TownDesignFile> | null;
  if (!f || typeof f !== "object" || f.v !== TOWN_DESIGN_VERSION || !Array.isArray(f.towns)) {
    return { towns: [], warnings: ["towns file: unknown format or version — no baked towns loaded"] };
  }
  const towns: TownDesign[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const [i, d] of f.towns.entries()) {
    const why = designShapeError(d);
    if (why) {
      warnings.push(`towns file: design #${i}${(d as TownDesign)?.id ? ` (${(d as TownDesign).id})` : ""} dropped: ${why}`);
      continue;
    }
    if (seen.has(d.id)) {
      warnings.push(`towns file: duplicate id ${d.id} dropped`);
      continue;
    }
    seen.add(d.id);
    towns.push(d);
  }
  return { towns, warnings };
}

// ---------- writing (stable, diff-friendly) ----------

const round = (v: number) => Math.round(v * 1e4) / 1e4;
const roundArr = (a: number[]) => a.map(round);

/** What is saved: locked wards only, fixed key order, numbers rounded to 1e-4 tiles. */
export function compactDesign(d: TownDesign): TownDesign {
  const out: TownDesign = { v: 1, id: d.id, cell: d.cell, seed: d.seed, centre: [round(d.centre[0]), round(d.centre[1])], cells: d.cells.slice(), wards: [], roads: [], landmarks: [] };
  if (d.name) out.name = d.name;
  if (d.holding) out.holding = d.holding;
  if (d.rural) out.rural = true;
  if (d.size !== undefined) out.size = Math.round(d.size);
  if (d.density !== undefined) out.density = round(d.density);
  if (d.variant) out.variant = d.variant;
  out.wards = d.wards.filter((w) => w.locked).map((w) => {
    const o: WardDesign = { poly: roundArr(w.poly), kind: w.kind };
    if (w.density !== undefined) o.density = round(w.density);
    if (w.guild) o.guild = w.guild;
    o.locked = true;
    return o;
  });
  out.roads = d.roads.map((r) => ({ pts: roundArr(r.pts), main: r.main, ...(r.locked ? { locked: true } : {}) }));
  if (d.wall) out.wall = { pts: roundArr(d.wall.pts), gates: d.wall.gates.slice(), ...(d.wall.locked ? { locked: true } : {}) };
  out.landmarks = d.landmarks.map((l) => ({ kind: l.kind, x: round(l.x), y: round(l.y), ...(l.label ? { label: l.label } : {}) }));
  if (d.locks && (d.locks.centre || d.locks.cells)) out.locks = { ...(d.locks.centre ? { centre: true } : {}), ...(d.locks.cells ? { cells: true } : {}) };
  // Reorder keys for readable diffs.
  const order = ["v", "id", "cell", "name", "holding", "rural", "seed", "centre", "cells", "size", "density", "variant", "locks", "landmarks", "wall", "roads", "wards"] as const;
  const sorted: Record<string, unknown> = {};
  for (const k of order) if ((out as unknown as Record<string, unknown>)[k] !== undefined) sorted[k] = (out as unknown as Record<string, unknown>)[k];
  return sorted as unknown as TownDesign;
}

/** JSON with 2-space objects but arrays of plain values on one line (polygons stay one line each). */
export function stableJson(v: unknown, indent = ""): string {
  if (Array.isArray(v)) {
    if (v.every((x) => x === null || typeof x !== "object")) return `[${v.map((x) => JSON.stringify(x)).join(", ")}]`;
    if (!v.length) return "[]";
    const inner = indent + "  ";
    return `[\n${v.map((x) => inner + stableJson(x, inner)).join(",\n")}\n${indent}]`;
  }
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
    if (!entries.length) return "{}";
    const inner = indent + "  ";
    return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${stableJson(x, inner)}`).join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(v);
}

/** The whole towns file: designs sorted by id, compacted, stable JSON. */
export function serializeTownFile(towns: TownDesign[]): string {
  const sorted = towns.map(compactDesign).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return stableJson({ v: TOWN_DESIGN_VERSION, towns: sorted }) + "\n";
}

// ---------- geometry checks that need no world ----------

/** Signed area of a flat polygon. */
export function ringArea(p: number[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!;
  }
  return a / 2;
}

/** Any two non-adjacent edges of a closed polygon cross. */
export function selfIntersects(p: number[]): boolean {
  const n = p.length / 2;
  const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2;
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      const c = j * 2, d = ((j + 1) % n) * 2;
      const d1 = cross(p[a]!, p[a + 1]!, p[b]!, p[b + 1]!, p[c]!, p[c + 1]!);
      const d2 = cross(p[a]!, p[a + 1]!, p[b]!, p[b + 1]!, p[d]!, p[d + 1]!);
      const d3 = cross(p[c]!, p[c + 1]!, p[d]!, p[d + 1]!, p[a]!, p[a + 1]!);
      const d4 = cross(p[c]!, p[c + 1]!, p[d]!, p[d + 1]!, p[b]!, p[b + 1]!);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    }
  }
  return false;
}

export interface DesignIssue {
  level: "error" | "warning";
  msg: string;
}

/** Checks on the design alone (no world): version, wall closed, polygons sound. */
export function designFormIssues(d: TownDesign): DesignIssue[] {
  const out: DesignIssue[] = [];
  const shape = designShapeError(d);
  if (shape) return [{ level: "error", msg: shape }];
  d.wards.forEach((w, i) => {
    if (selfIntersects(w.poly)) out.push({ level: "error", msg: `Ward ${i} crosses itself.` });
    else if (Math.abs(ringArea(w.poly)) < 1e-6) out.push({ level: "error", msg: `Ward ${i} has no area.` });
  });
  if (d.wall) {
    if (d.wall.pts.length < 6) out.push({ level: "error", msg: "The wall is not closed (needs 3 points or more)." });
    else if (selfIntersects(d.wall.pts)) out.push({ level: "error", msg: "The wall crosses itself." });
    const n = d.wall.pts.length / 2;
    if (d.wall.gates.some((g) => g < 0 || g >= n)) out.push({ level: "error", msg: "A wall gate points at no wall vertex." });
    if (n >= 3 && !d.wall.gates.length) out.push({ level: "warning", msg: "The wall has no gate." });
  }
  return out;
}
