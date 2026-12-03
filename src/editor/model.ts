// Town editor model (v0.7, dev tool): the working copy of every design, edited by
// commands on the design (each records the field it changed, before and after), with
// undo/redo, plus the polygon operations the tools need. Pure: no DOM, no Pixi.
import { blankDesign, type TownDesign, type WardDesign, serializeTownFile, ringArea } from "../sim/world/townDesign";
import { pointInPoly } from "../render/townPlan";

type Key = Exclude<keyof TownDesign, "v" | "id" | "cell">;

export interface Command {
  label: string;
  id: string;
  /** A field of a design, or the whole design (create/delete). */
  key: Key | "*";
  before: unknown;
  after: unknown;
}

export const UNDO_LIMIT = 200;
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export class EditorModel {
  readonly designs = new Map<string, TownDesign>();
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  /** Called with the id of each design that changed (null: everything). */
  onChange: (id: string | null) => void = () => {};
  /** Saved revision marker: unsaved edits since the last export/import. */
  private savedAt = 0;
  private revision = 0;

  load(list: TownDesign[]): void {
    this.designs.clear();
    for (const d of list) this.designs.set(d.id, clone(d));
    this.undoStack = [];
    this.redoStack = [];
    this.savedAt = this.revision = 0;
    this.onChange(null);
  }

  get dirty(): boolean {
    return this.revision !== this.savedAt;
  }
  markSaved(): void {
    this.savedAt = this.revision;
  }
  /** Count the working copy as unsaved (e.g. restored from an autosave). */
  markDirty(): void {
    this.savedAt = -1;
  }
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }

  private write(id: string, key: Key | "*", value: unknown): void {
    if (key === "*") {
      if (value) this.designs.set(id, clone(value as TownDesign));
      else this.designs.delete(id);
    } else {
      const d = this.designs.get(id);
      if (!d) return;
      if (value === undefined) delete (d as unknown as Record<string, unknown>)[key];
      else (d as unknown as Record<string, unknown>)[key] = clone(value);
    }
  }

  private push(c: Command): void {
    this.undoStack.push(c);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.revision++;
  }

  /** Create (or replace) a design. */
  put(d: TownDesign, label = "New design"): void {
    const before = clone(this.designs.get(d.id));
    this.write(d.id, "*", d);
    this.push({ label, id: d.id, key: "*", before, after: clone(d) });
    this.onChange(d.id);
  }

  remove(id: string, label = "Delete design"): void {
    const before = clone(this.designs.get(id));
    if (!before) return;
    this.write(id, "*", undefined);
    this.push({ label, id, key: "*", before, after: undefined });
    this.onChange(id);
  }

  /** Change one field of a design. */
  set<K extends Key>(id: string, key: K, value: TownDesign[K], label: string): void {
    const d = this.designs.get(id);
    if (!d) return;
    const before = clone(d[key]);
    if (JSON.stringify(before) === JSON.stringify(value)) return;
    this.write(id, key, value);
    this.push({ label, id, key, before, after: clone(value) });
    this.onChange(id);
  }

  /** Live change during a drag: shown at once, recorded as one step by `commit`. */
  private live: { id: string; key: Key; before: unknown } | null = null;
  setLive<K extends Key>(id: string, key: K, value: TownDesign[K]): void {
    const d = this.designs.get(id);
    if (!d) return;
    if (!this.live || this.live.id !== id || this.live.key !== key) this.live = { id, key, before: clone(d[key]) };
    this.write(id, key, value);
    this.onChange(id);
  }
  commit(label: string): void {
    const l = this.live;
    this.live = null;
    if (!l) return;
    const after = clone(this.designs.get(l.id)?.[l.key]);
    if (JSON.stringify(after) === JSON.stringify(l.before)) return;
    this.push({ label, id: l.id, key: l.key, before: l.before, after });
  }
  cancelLive(): void {
    const l = this.live;
    this.live = null;
    if (!l) return;
    this.write(l.id, l.key, l.before);
    this.onChange(l.id);
  }

  undo(): Command | undefined {
    this.cancelLive();
    const c = this.undoStack.pop();
    if (!c) return;
    this.write(c.id, c.key, c.before);
    this.redoStack.push(c);
    this.revision--;
    this.onChange(c.id);
    return c;
  }

  redo(): Command | undefined {
    const c = this.redoStack.pop();
    if (!c) return;
    this.write(c.id, c.key, c.after);
    this.undoStack.push(c);
    this.revision++;
    this.onChange(c.id);
    return c;
  }

  list(): TownDesign[] {
    return [...this.designs.values()];
  }

  toFile(): string {
    return serializeTownFile(this.list());
  }
}

export { blankDesign };

// ---------- polygon operations ----------

const EPS = 1e-6;

/** Split a simple polygon along the line through a and b; null unless the line crosses it exactly twice. */
export function splitPolygon(poly: number[], ax: number, ay: number, bx: number, by: number): [number[], number[]] | null {
  const n = poly.length / 2;
  const dx = bx - ax, dy = by - ay;
  const side = (x: number, y: number) => dx * (y - ay) - dy * (x - ax);
  const hits: { edge: number; x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const px = poly[i * 2]!, py = poly[i * 2 + 1]!, qx = poly[j * 2]!, qy = poly[j * 2 + 1]!;
    const sp = side(px, py), sq = side(qx, qy);
    if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
      const t = sp / (sp - sq);
      hits.push({ edge: i, x: px + (qx - px) * t, y: py + (qy - py) * t });
    }
  }
  if (hits.length !== 2) return null;
  const [h1, h2] = hits as [typeof hits[0], typeof hits[0]];
  const a: number[] = [h1.x, h1.y];
  for (let i = h1.edge + 1; i <= h2.edge; i++) a.push(poly[i * 2]!, poly[i * 2 + 1]!);
  a.push(h2.x, h2.y);
  const b: number[] = [h2.x, h2.y];
  for (let i = h2.edge + 1; i <= h1.edge + n; i++) b.push(poly[(i % n) * 2]!, poly[(i % n) * 2 + 1]!);
  b.push(h1.x, h1.y);
  if (Math.abs(ringArea(a)) < EPS || Math.abs(ringArea(b)) < EPS) return null;
  return [a, b];
}

/** Union of two polygons that share at least one edge (vertices matching to 1e-4); null if they don't touch. */
export function mergePolygons(p: number[], q: number[]): number[] | null {
  const key = (x: number, y: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const pts = new Map<string, [number, number]>();
  const dir: [string, string][] = [];
  for (const poly of [p, q]) {
    const ring = ringArea(poly) >= 0 ? poly : reverseRing(poly);
    for (let k = 0; k < ring.length; k += 2) {
      const j = (k + 2) % ring.length;
      const a = key(ring[k]!, ring[k + 1]!), b = key(ring[j]!, ring[j + 1]!);
      pts.set(a, [ring[k]!, ring[k + 1]!]);
      dir.push([a, b]);
    }
  }
  const set = new Set(dir.map(([a, b]) => `${a}>${b}`));
  const kept = dir.filter(([a, b]) => !set.has(`${b}>${a}`));
  if (kept.length === dir.length) return null; // no shared edge
  const next = new Map<string, string>();
  for (const [a, b] of kept) {
    if (next.has(a)) return null; // touches at a vertex only, or would leave a hole
    next.set(a, b);
  }
  const start = kept[0]![0];
  const out: number[] = [];
  let v = start;
  for (let guard = 0; guard <= kept.length; guard++) {
    const pt = pts.get(v)!;
    out.push(pt[0], pt[1]);
    v = next.get(v)!;
    if (v === start) break;
    if (v === undefined) return null;
  }
  if (out.length / 2 !== kept.length) return null; // more than one loop (a hole)
  return out;
}

export function reverseRing(p: number[]): number[] {
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}

/** Convex hull (CCW) of flat points. */
export function convexHull(points: number[]): number[] {
  const pts: [number, number][] = [];
  for (let k = 0; k < points.length; k += 2) pts.push([points[k]!, points[k + 1]!]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts.flat();
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].flat();
}

/** Push every vertex of a convex ring out from its centre by `margin` tiles. */
export function grow(ring: number[], margin: number): number[] {
  let cx = 0, cy = 0;
  const n = ring.length / 2;
  for (let k = 0; k < ring.length; k += 2) {
    cx += ring[k]!;
    cy += ring[k + 1]!;
  }
  cx /= n;
  cy /= n;
  const out: number[] = [];
  for (let k = 0; k < ring.length; k += 2) {
    const dx = ring[k]! - cx, dy = ring[k + 1]! - cy;
    const d = Math.hypot(dx, dy) || 1;
    out.push(ring[k]! + (dx / d) * margin, ring[k + 1]! + (dy / d) * margin);
  }
  return out;
}

/** Auto-wall: the hull of the locked wards (or of all wards), a margin out; gates where roads cross. */
export function autoWall(d: TownDesign, roads: number[][], margin = 0.08): { pts: number[]; gates: number[] } | null {
  const wards = d.wards.some((w) => w.locked) ? d.wards.filter((w) => w.locked) : d.wards;
  const pts = wards.flatMap((w) => w.poly);
  if (pts.length < 6) return null;
  let ring = grow(convexHull(pts), margin);
  // Put a vertex where each road leaves the wall: those become the gates.
  const gates: number[] = [];
  for (const r of roads) {
    for (let k = 0; k + 3 < r.length; k += 2) {
      const hit = crossRing(ring, r[k]!, r[k + 1]!, r[k + 2]!, r[k + 3]!);
      if (!hit) continue;
      // Crossing at a corner: that corner is the gate.
      const at = [hit.edge, (hit.edge + 1) % (ring.length / 2)].find((v) => Math.hypot(ring[v * 2]! - hit.x, ring[v * 2 + 1]! - hit.y) < 1e-3);
      if (at !== undefined) {
        gates.push(at);
        break;
      }
      ring = [...ring.slice(0, (hit.edge + 1) * 2), hit.x, hit.y, ...ring.slice((hit.edge + 1) * 2)];
      for (let g = 0; g < gates.length; g++) if (gates[g]! > hit.edge) gates[g]!++;
      gates.push(hit.edge + 1);
      break;
    }
  }
  return { pts: ring, gates: [...new Set(gates)].sort((a, b) => a - b) };
}

function crossRing(ring: number[], ax: number, ay: number, bx: number, by: number): { edge: number; x: number; y: number } | null {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cx = ring[i * 2]!, cy = ring[i * 2 + 1]!, dx = ring[j * 2]!, dy = ring[j * 2 + 1]!;
    const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(den) < 1e-12) continue;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { edge: i, x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
  }
  return null;
}

/** The ward under a point (topmost = last), or −1. */
export function wardAt(wards: WardDesign[], x: number, y: number): number {
  for (let i = wards.length - 1; i >= 0; i--) if (pointInPoly(wards[i]!.poly, x, y)) return i;
  return -1;
}

/** Nearest vertex of a flat ring within `r` tiles, or −1. */
export function vertexAt(ring: number[], x: number, y: number, r: number): number {
  let best = -1, bd = r;
  for (let k = 0; k < ring.length; k += 2) {
    const d = Math.hypot(ring[k]! - x, ring[k + 1]! - y);
    if (d < bd) [best, bd] = [k / 2, d];
  }
  return best;
}

/** Nearest point among candidates (flat) within `r`, else the point itself. */
export function snap(x: number, y: number, candidates: number[], r: number): [number, number] {
  let best: [number, number] = [x, y], bd = r;
  for (let k = 0; k < candidates.length; k += 2) {
    const d = Math.hypot(candidates[k]! - x, candidates[k + 1]! - y);
    if (d < bd) [best, bd] = [[candidates[k]!, candidates[k + 1]!], d];
  }
  return best;
}
