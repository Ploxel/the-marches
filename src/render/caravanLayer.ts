// v0.5 caravans on the map (user 2026-12-02, second pass): traffic, not lines. Wagons set out
// from each town toward its market town and back, and between neighbouring market towns that
// trade by land; ships sail between ports along the water. Each comes and goes — spawned at a
// rate that follows the trade, gone when it arrives. Land traffic follows the land (roads first,
// never across open water); ships find their way through the sea. Seen from above, as small
// carts and hulls, and only when zoomed in. It is a picture of the trade in markets.ts and
// caravans.ts, not part of the simulation (no state is saved).
import { Container, Graphics } from "pixi.js";
import type { GameState } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { marketPort, pathRoaded } from "../sim/game/caravans";
import { tradeRelation } from "../sim/game/diplomacy";
import { dateOf } from "../sim/game/calendar";

/** Zoom (px per tile) from which traffic shows. */
export const CARAVANS_FROM = 2.2;
const LAND_KM_DAY = 30;
const SEA_KM_DAY = 90;
const INK = 0x1a1510;
/** Sea paths are found on a grid this many tiles to a step. */
const SEA_STEP = 3;
const MAX_MOVERS = 400;

interface Lane {
  key: string;
  kind: "land" | "sea";
  xs: Float32Array;
  ys: Float32Array;
  /** Distance (map px) from the start to each point. */
  cum: Float32Array;
  /** Land cells it passes (an occupation on them stops new departures). */
  cells: number[];
  days: number;
  /** Departures per game day. */
  rate: number;
}

interface Mover {
  lane: Lane;
  start: number;
  back: boolean;
}

export class CaravanLayer {
  readonly container = new Container();
  private g = new Graphics();
  private lanes: Lane[] = [];
  private landCache = new Map<string, Lane | null>();
  private seaCache = new Map<string, Lane | null>();
  private movers: Mover[] = [];
  private acc = new Map<string, number>();
  private lastDay = NaN;
  private builtFor = "";

  constructor(private state: GameState, private tiles: WorldTiles) {
    this.container.eventMode = "none";
    this.container.addChild(this.g);
  }

  // ---------- lanes ----------

  private makeLane(key: string, kind: "land" | "sea", pts: [number, number][], cells: number[]): Lane {
    const n = pts.length;
    const xs = new Float32Array(n), ys = new Float32Array(n), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i]![0];
      ys[i] = pts[i]![1];
      if (i) cum[i] = cum[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!);
    }
    const km = cum[n - 1]! * this.state.world.kmPerTile;
    return { key, kind, xs, ys, cum, cells, days: Math.max(0.5, km / (kind === "sea" ? SEA_KM_DAY : LAND_KM_DAY)), rate: 0 };
  }

  private seat(c: number): [number, number] {
    const s = this.state.geo.counties[c]!.seat;
    return [this.state.world.cx[s]!, this.state.world.cy[s]!];
  }

  /** A land lane along a given path of cells (cached by key and path length). */
  private pathLane(key: string, path: number[]): Lane {
    const k = `${key}:${path.length}:${path[0]}:${path[path.length - 1]}`;
    let lane = this.landCache.get(k);
    if (!lane) {
      lane = this.makeLane(k, "land", path.map((c) => this.seat(c)), path);
      this.landCache.set(k, lane);
    }
    return lane;
  }

  /** A sea lane between two ports, through open water (cached). */
  private seaLane(a: number, b: number): Lane | null {
    const key = `${a}~${b}`;
    if (!this.seaCache.has(key)) {
      const pts = this.waterPath(this.seat(a), this.seat(b));
      this.seaCache.set(key, pts && pts.length > 1 ? this.makeLane(key, "sea", pts, [a, b]) : null);
    }
    return this.seaCache.get(key)!;
  }

  /** A* over open sea water (lakes excluded) on a coarse grid, from the water nearest each port. */
  private waterPath(a: [number, number], b: [number, number]): [number, number][] | null {
    const { world } = this.state;
    const W = Math.ceil(world.width / SEA_STEP), H = Math.ceil(world.height / SEA_STEP);
    const sea = (gx: number, gy: number) => {
      if (gx < 0 || gy < 0 || gx >= W || gy >= H) return false;
      const x = Math.min(world.width - 1, gx * SEA_STEP + 1), y = Math.min(world.height - 1, gy * SEA_STEP + 1);
      const cell = this.tiles.cell[y * world.width + x]!;
      return !!world.water[cell] && !world.lake[cell];
    };
    const near = (p: [number, number]): number => {
      const gx = Math.floor(p[0] / SEA_STEP), gy = Math.floor(p[1] / SEA_STEP);
      for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && sea(gx + dx, gy + dy)) return (gy + dy) * W + gx + dx;
      }
      return -1;
    };
    const s = near(a), t = near(b);
    if (s < 0 || t < 0) return null;
    const tx = t % W, ty = (t / W) | 0;
    const g = new Map<number, number>([[s, 0]]);
    const prev = new Map<number, number>();
    const open: [number, number][] = [[0, s]];
    const push = (f: number, n: number) => {
      open.push([f, n]);
      let i = open.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (open[p]![0] <= open[i]![0]) break;
        [open[p], open[i]] = [open[i]!, open[p]!];
        i = p;
      }
    };
    const pop = (): number => {
      const top = open[0]![1];
      const last = open.pop()!;
      if (open.length) {
        open[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < open.length && open[l]![0] < open[m]![0]) m = l;
          if (r < open.length && open[r]![0] < open[m]![0]) m = r;
          if (m === i) break;
          [open[m], open[i]] = [open[i]!, open[m]!];
          i = m;
        }
      }
      return top;
    };
    let expanded = 0;
    while (open.length && expanded < 120000) {
      const n = pop();
      if (n === t) break;
      expanded++;
      const x = n % W, y = (n / W) | 0;
      const gn = g.get(n)!;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (!sea(nx, ny)) continue;
        const k = ny * W + nx;
        const cost = gn + (dx && dy ? 1.414 : 1);
        if (cost < (g.get(k) ?? Infinity)) {
          g.set(k, cost);
          prev.set(k, n);
          push(cost + Math.hypot(tx - nx, ty - ny), k);
        }
      }
    }
    if (s !== t && !prev.has(t)) return null;
    const cells: number[] = [t];
    for (let n = t; n !== s; ) {
      n = prev.get(n)!;
      cells.push(n);
    }
    cells.reverse();
    // Every few steps is enough for a smooth course.
    const at = (k: number): [number, number] => [(k % W) * SEA_STEP + SEA_STEP / 2, ((k / W) | 0) * SEA_STEP + SEA_STEP / 2];
    const pts: [number, number][] = [];
    for (let i = 0; i < cells.length; i += 3) pts.push(at(cells[i]!));
    pts.push(at(cells[cells.length - 1]!));
    return pts;
  }

  /** Which lanes run this month, and how busy each is. */
  private rebuild(): void {
    const { state } = this;
    const markets = state.markets ?? [];
    const lanes: Lane[] = [];
    // Each town's wagons to its market town — only once trade has worn a road all the way, and while
    // its ruler deals with the market's (user: caravans follow real roads, between realms with dealings).
    for (let c = 0; c < state.geo.count; c++) {
      if (!state.countyOwner[c] || !state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) continue;
      const m = state.cellMarket?.[c] ?? -1;
      if (m < 0 || markets[m]!.centre === c) continue;
      const path = state.counties[c]!.tradePath;
      if (!path || !pathRoaded(state, path) || !tradeRelation(state, state.countyOwner[c]!, state.countyOwner[markets[m]!.centre]!)) continue;
      const lane = this.pathLane(`t${c}`, path);
      const activity = Math.min(2, Math.max(0.6, markets[m]!.trade / 30));
      lane.rate = (0.03 + state.counties[c]!.population / 40000) * activity; // a cart every few weeks per town
      lanes.push(lane);
    }
    // Between market towns: wagons by land, ships by sea — as busy as the trade they carry.
    for (const r of state.tradeRoutes ?? []) {
      if (!r.open || r.value <= 0) continue;
      let lane: Lane | null = null;
      if (r.kind === "land") lane = pathRoaded(state, r.path) ? this.pathLane(`r${r.id}`, r.path) : null;
      else {
        const pa = marketPort(state, r.a), pb = marketPort(state, r.b);
        if (pa >= 0 && pb >= 0) lane = this.seaLane(pa, pb);
      }
      if (!lane) continue;
      lane.rate = Math.min(0.25, r.value / (r.kind === "sea" ? 200 : 150));
      lanes.push(lane);
    }
    // Roads are never found empty: top up each lane to about the traffic its rate keeps on it.
    const onLane = new Map<string, number>();
    for (const m of this.movers) onLane.set(m.lane.key, (onLane.get(m.lane.key) ?? 0) + 1);
    for (const lane of lanes) {
      const want = Math.round(lane.rate * lane.days) - (onLane.get(lane.key) ?? 0);
      for (let k = 0; k < want && this.movers.length < MAX_MOVERS; k++) this.movers.push({ lane, start: this.lastDay - Math.random() * lane.days, back: Math.random() < 0.5 });
    }
    this.lanes = lanes;
  }

  // ---------- traffic ----------

  update(pxPerTile: number, day: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    if (Number.isNaN(this.lastDay)) this.lastDay = day;
    // Departures follow game time (none while paused); a jump in time (a load, a skipped year) refills the roads.
    let dt = day - this.lastDay;
    if (dt < 0 || dt > 10) {
      this.movers = [];
      this.builtFor = "";
      dt = 0;
    }
    this.lastDay = day;
    const d = dateOf(this.state.tick);
    const key = `${this.state.seed}:${d.year * 12 + d.month}:${this.state.tradeRoutes?.length ?? 0}`;
    if (key !== this.builtFor) {
      this.builtFor = key;
      this.rebuild();
    }
    if (dt > 0) {
      for (const lane of this.lanes) {
        let a = (this.acc.get(lane.key) ?? Math.random()) + lane.rate * dt;
        while (a >= 1) {
          a -= 1;
          if (this.movers.length >= MAX_MOVERS) break;
          if (lane.kind === "land" && lane.cells.some((c) => this.state.counties[c]!.occupier)) continue; // war on the road
          this.movers.push({ lane, start: day - Math.random() * dt, back: Math.random() < 0.5 });
        }
        this.acc.set(lane.key, a);
      }
      this.movers = this.movers.filter((m) => day - m.start < m.lane.days);
    }
    const g = this.g;
    g.clear();
    const visible = pxPerTile >= CARAVANS_FROM;
    this.container.visible = visible;
    if (!visible) return;
    const s = 1.3 / pxPerTile; // a fixed size on screen
    const pad = 20 * s;
    for (const m of this.movers) {
      const L = m.lane;
      let f = (day - m.start) / L.days;
      if (m.back) f = 1 - f;
      const dist = f * L.cum[L.cum.length - 1]!;
      let i = 0;
      while (i < L.cum.length - 2 && L.cum[i + 1]! < dist) i++;
      const seg = Math.max(1e-6, L.cum[i + 1]! - L.cum[i]!);
      const u = Math.min(1, Math.max(0, (dist - L.cum[i]!) / seg));
      const x = L.xs[i]! + (L.xs[i + 1]! - L.xs[i]!) * u;
      const y = L.ys[i]! + (L.ys[i + 1]! - L.ys[i]!) * u;
      if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) continue;
      let ang = Math.atan2(L.ys[i + 1]! - L.ys[i]!, L.xs[i + 1]! - L.xs[i]!);
      if (m.back) ang += Math.PI;
      if (L.kind === "sea") this.ship(g, x, y, ang, s);
      else this.cart(g, x, y, ang, s);
    }
  }

  /** A rectangle turned along `ang`: centre (x, y), length along, width across, shifted `off` forward. */
  private box(x: number, y: number, ang: number, len: number, wid: number, off = 0): number[] {
    const c = Math.cos(ang), n = Math.sin(ang);
    const cx = x + c * off, cy = y + n * off;
    const hx = (c * len) / 2, hy = (n * len) / 2, wx = (-n * wid) / 2, wy = (c * wid) / 2;
    return [cx - hx - wx, cy - hy - wy, cx + hx - wx, cy + hy - wy, cx + hx + wx, cy + hy + wy, cx - hx + wx, cy - hy + wy];
  }

  /** A cart seen from above: the ox ahead, the bed, its canvas. */
  private cart(g: Graphics, x: number, y: number, ang: number, s: number): void {
    g.poly(this.box(x, y, ang, 3.2 * s, 2.2 * s, 5 * s)).fill(0x4e3b2a);
    g.poly(this.box(x, y, ang, 7 * s, 4.4 * s)).fill(0x7a5230).stroke({ width: 0.7 * s, color: INK });
    g.poly(this.box(x, y, ang, 5.2 * s, 3.4 * s, -0.4 * s)).fill(0xe9dfc6);
  }

  /** A ship seen from above: a pointed hull and its sail across. */
  private ship(g: Graphics, x: number, y: number, ang: number, s: number): void {
    const c = Math.cos(ang), n = Math.sin(ang);
    const P = (a: number, b: number): number[] => [x + c * a - n * b, y + n * a + c * b];
    const L = 6 * s, W = 2.3 * s;
    g.poly([...P(L, 0), ...P(L * 0.4, W), ...P(-L, W * 0.8), ...P(-L, -W * 0.8), ...P(L * 0.4, -W)]).fill(0x6b4a22).stroke({ width: 0.7 * s, color: INK });
    g.poly(this.box(x, y, ang, 1.6 * s, 6.4 * s, 0.6 * s)).fill(0xf2ead6).stroke({ width: 0.5 * s, color: INK, alpha: 0.6 });
  }
}
