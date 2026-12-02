// v0.5 caravans on the map (user 2026-12-02): wagons on land and ships at sea travel the
// open trade routes between markets — more of them where the trade is richer. They move
// with game time (still when paused). In the Markets map mode the routes themselves are
// drawn: gold when open, red when war closes them.
import { Container, Graphics } from "pixi.js";
import type { GameState } from "../sim/game/types";
import type { TradeRoute } from "../sim/game/caravans";

/** Zoom (px per tile) from which caravans show. */
export const CARAVANS_FROM = 0.8;
const LAND_KM_DAY = 30;
const SEA_KM_DAY = 90;
const INK = 0x1a1510;

interface Track {
  /** Points along the route (map px) and the day each is reached from the start. */
  xs: Float32Array;
  ys: Float32Array;
  at: Float32Array;
  sea: Uint8Array;
  days: number;
}

export class CaravanLayer {
  readonly container = new Container();
  private tokens = new Graphics();
  private lines = new Graphics();
  private tracks = new Map<number, Track>();
  private linesKey = "";

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.container.addChild(this.lines, this.tokens);
  }

  private track(r: TradeRoute): Track {
    let t = this.tracks.get(r.id);
    if (t && t.xs.length === r.path.length) return t;
    const { world, geo } = this.state;
    const n = r.path.length;
    const xs = new Float32Array(n), ys = new Float32Array(n), at = new Float32Array(n), sea = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const seat = geo.counties[r.path[i]!]!.seat;
      xs[i] = world.cx[seat]!;
      ys[i] = world.cy[seat]!;
      if (i > 0) {
        const km = Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!) * world.kmPerTile;
        sea[i - 1] = r.sea[i - 1] ?? 0;
        at[i] = at[i - 1]! + km / (sea[i - 1] ? SEA_KM_DAY : LAND_KM_DAY);
      }
    }
    t = { xs, ys, at, sea, days: Math.max(1, at[n - 1]!) };
    this.tracks.set(r.id, t);
    return t;
  }

  /** `day` is game time in days (tick + fraction); `routes` draws the routes themselves (Markets map mode). */
  update(pxPerTile: number, day: number, view: { x0: number; y0: number; x1: number; y1: number }, routes: boolean): void {
    const all = this.state.tradeRoutes ?? [];
    this.drawLines(all, routes, pxPerTile);
    const g = this.tokens;
    g.clear();
    if (pxPerTile < CARAVANS_FROM) return;
    const s = 1.8 / pxPerTile; // tokens keep a fixed size on screen
    const pad = 30 * s;
    for (const r of all) {
      if (!r.open || r.value <= 0) continue;
      const t = this.track(r);
      const count = 2 + Math.min(4, Math.floor(r.value / 12));
      for (let k = 0; k < count; k++) {
        // Half go each way, spread along the road.
        let f = (day / t.days + k / count) % 1;
        if (k % 2) f = 1 - f;
        const time = f * t.days;
        let i = 0;
        while (i < t.at.length - 2 && t.at[i + 1]! < time) i++;
        const seg = Math.max(1e-6, t.at[i + 1]! - t.at[i]!);
        const u = Math.min(1, Math.max(0, (time - t.at[i]!) / seg));
        const x = t.xs[i]! + (t.xs[i + 1]! - t.xs[i]!) * u;
        const y = t.ys[i]! + (t.ys[i + 1]! - t.ys[i]!) * u;
        if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) continue;
        const dir = (t.xs[i + 1]! - t.xs[i]!) * (k % 2 ? -1 : 1) >= 0 ? 1 : -1;
        if (t.sea[i]) this.ship(g, x, y, s, dir);
        else this.wagon(g, x, y, s, dir);
      }
    }
  }

  private wagon(g: Graphics, x: number, y: number, s: number, dir: number): void {
    const w = 9 * s, h = 4 * s;
    g.roundRect(x - w / 2, y - h, w, h, 1 * s).fill(0x8a5a2c).stroke({ width: 0.8 * s, color: INK });
    // Canvas cover, the ox in front.
    g.ellipse(x - dir * 0.5 * s, y - h, w * 0.42, h * 0.9).fill(0xe8dcc0).stroke({ width: 0.7 * s, color: INK });
    g.circle(x + dir * (w / 2 + 2 * s), y - 1.5 * s, 1.8 * s).fill(0x5b4330);
    g.circle(x - w / 3, y + 0.4 * s, 1.5 * s).circle(x + w / 3, y + 0.4 * s, 1.5 * s).fill(INK);
  }

  private ship(g: Graphics, x: number, y: number, s: number, dir: number): void {
    const w = 11 * s;
    g.poly([x - w / 2, y - 1 * s, x + w / 2, y - 1 * s, x + dir * (w / 2 - 2 * s), y + 2.5 * s, x - dir * (w / 2 - 2 * s), y + 2.5 * s]).fill(0x6b4a22).stroke({ width: 0.8 * s, color: INK });
    g.moveTo(x, y - 1 * s).lineTo(x, y - 9 * s).stroke({ width: 0.9 * s, color: INK });
    g.poly([x, y - 8.5 * s, x + dir * 5 * s, y - 3 * s, x, y - 2 * s]).fill(0xf2ead6).stroke({ width: 0.6 * s, color: INK, alpha: 0.7 });
  }

  private drawLines(all: TradeRoute[], show: boolean, pxPerTile: number): void {
    const key = show ? `${Math.round(Math.log2(pxPerTile) * 3)}:${all.map((r) => (r.open ? 1 : 0)).join("")}` : "";
    if (key === this.linesKey) return;
    this.linesKey = key;
    this.lines.clear();
    if (!show) return;
    const s = 1 / pxPerTile;
    for (const open of [true, false]) {
      let any = false;
      for (const r of all) {
        if (r.open !== open) continue;
        const t = this.track(r);
        this.lines.moveTo(t.xs[0]!, t.ys[0]!);
        for (let i = 1; i < t.xs.length; i++) this.lines.lineTo(t.xs[i]!, t.ys[i]!);
        any = true;
      }
      if (any) this.lines.stroke({ width: 2 * s, color: open ? 0xe2b04a : 0xd0573f, alpha: open ? 0.75 : 0.85, join: "round", cap: "round" });
    }
  }
}
