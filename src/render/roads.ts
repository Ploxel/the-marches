// Roads on the map (v0.2). Each built road between two counties is traced
// once over the map tiles (A*, 8 directions: around sea and lakes, easy
// ground preferred, a river crossed once) from town to town. From afar it is
// a line whose width and colour follow its level; up close it is drawn on
// subcells, with its bridges where it crosses a river: timber for tracks and
// dirt roads, stone for paved and royal roads. Under construction: faint.
import { Container, Graphics } from "pixi.js";
import { MinHeap } from "../sim/game/heap";
import type { Road } from "../sim/game/roads";
import type { GameState } from "../sim/game/types";
import { SUB, type SubGrid } from "../sim/world/subcells";
import { Terrain } from "../sim/world/terrain";
import type { WorldTiles } from "../sim/world/world";
import { lineCells, toRuns } from "./townGrid";

const COLOR = [0, 0xdcc79c, 0xa8773f, 0x9a9da3, 0x6a6d73];
const INK = 0x2a1f14;
const BRIDGE = [0, 0x8a6a3a, 0x8a6a3a, 0x9a958c, 0x9a958c];
/** Width from afar (screen px) and up close (subcells), by level. */
const FAR_PX = [0, 1.4, 2, 2.6, 3.2];
const NEAR_CELLS = [0, 2, 3, 4, 5];
const NEAR_FROM = 24;

const STEP_COST: Record<number, number> = {
  [Terrain.Sand]: 1.2,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.4,
  [Terrain.Hills]: 2,
  [Terrain.Mountains]: 5,
};

export class RoadLayer {
  readonly container = new Container();
  private g = new Graphics();
  private paths = new Map<string, number[]>();
  private signature = "";

  constructor(private state: GameState, private tiles: WorldTiles, private grid: SubGrid) {
    this.container.addChild(this.g);
    this.container.eventMode = "none";
  }

  /** Where a road ends in a county: its principal settlement, or the county seat. */
  private end(c: number): { x: number; y: number } {
    const { world } = this.state;
    const h = this.state.counties[c]!.holdings.find((x) => x.daysLeft <= 0);
    const cell = h ? h.cell : this.state.geo.counties[c]!.seat;
    return { x: world.cx[cell]!, y: world.cy[cell]! };
  }

  /** Tile path between two points (centres of tiles), avoiding open water. */
  private trace(a: { x: number; y: number }, b: { x: number; y: number }): number[] {
    const { world } = this.state;
    const W = world.width, H = world.height;
    const ax = Math.floor(a.x), ay = Math.floor(a.y), bx = Math.floor(b.x), by = Math.floor(b.y);
    const pad = 10;
    const x0 = Math.max(0, Math.min(ax, bx) - pad), y0 = Math.max(0, Math.min(ay, by) - pad);
    const x1 = Math.min(W - 1, Math.max(ax, bx) + pad), y1 = Math.min(H - 1, Math.max(ay, by) + pad);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const idx = (x: number, y: number) => (y - y0) * w + (x - x0);
    const g = new Float32Array(w * h).fill(Infinity);
    const came = new Int32Array(w * h).fill(-1);
    const open = new MinHeap();
    const start = idx(ax, ay), goal = idx(bx, by);
    g[start] = 0;
    open.push(0, start);
    while (open.size) {
      const cur = open.pop()!;
      if (cur === goal) break;
      const cx = (cur % w) + x0, cy = Math.floor(cur / w) + y0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
          const t = ny * W + nx;
          if (world.water[this.tiles.cell[t]!] && !(nx === bx && ny === by)) continue;
          const river = this.tiles.river[t]! ? 3 : 0; // cross a river once, not along it
          // A little ground noise per tile, so roads wander the way real ones do.
          const rough = 1 + 0.35 * (((Math.imul(t, 2654435761) >>> 0) % 1000) / 1000);
          const step = (dx && dy ? 1.414 : 1) * (STEP_COST[world.terrain[this.tiles.cell[t]!]!] ?? 1) * rough + river;
          const n = idx(nx, ny);
          if (g[cur]! + step < g[n]!) {
            g[n] = g[cur]! + step;
            came[n] = cur;
            open.push(g[n]! + Math.hypot(bx - nx, by - ny), n);
          }
        }
      }
    }
    const pts: number[] = [b.x, b.y];
    if (came[goal] === -1) return [a.x, a.y, b.x, b.y];
    for (let c = came[goal]!; c !== start && c >= 0; c = came[c]!) pts.push((c % w) + x0 + 0.5, Math.floor(c / w) + y0 + 0.5);
    pts.push(a.x, a.y);
    // Reverse into a → b order, then round the corners (Chaikin, ends kept).
    let out: number[] = [];
    for (let k = pts.length - 2; k >= 0; k -= 2) out.push(pts[k]!, pts[k + 1]!);
    for (let pass = 0; pass < 2 && out.length >= 6; pass++) {
      const sm = [out[0]!, out[1]!];
      for (let k = 0; k + 3 < out.length; k += 2) {
        const ax = out[k]!, ay = out[k + 1]!, bx2 = out[k + 2]!, by2 = out[k + 3]!;
        sm.push(ax * 0.75 + bx2 * 0.25, ay * 0.75 + by2 * 0.25, ax * 0.25 + bx2 * 0.75, ay * 0.25 + by2 * 0.75);
      }
      sm.push(out[out.length - 2]!, out[out.length - 1]!);
      out = sm;
    }
    return out;
  }

  private pathOf(road: Road): number[] {
    const key = `${road.a}-${road.b}`;
    let p = this.paths.get(key);
    if (!p) {
      p = this.trace(this.end(road.a), this.end(road.b));
      this.paths.set(key, p);
    }
    return p;
  }

  update(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    const roads = Object.values(this.state.roads);
    const near = pxPerTile >= NEAR_FROM;
    const vk = near ? `${Math.round(view.x0 / 8)},${Math.round(view.y0 / 8)}` : "";
    const sig = `${roads.map((r) => `${r.a}-${r.b}:${r.level}:${r.building?.level ?? 0}`).join(",")}|${near}|${Math.round(Math.log2(pxPerTile) * 3)}|${vk}`;
    if (sig === this.signature) return;
    this.signature = sig;
    const g = this.g;
    g.clear();
    const inv = 1 / pxPerTile;
    for (const road of roads) {
      const level = road.level || road.building?.level || 0;
      if (!level) continue;
      const pts = this.pathOf(road);
      const alpha = road.level ? 0.95 : 0.45; // being built
      if (!near) {
        // An inked edge under the road so it reads over any land colour.
        for (const [w, color, a] of [[FAR_PX[level]! + 1.4, INK, alpha * 0.55], [FAR_PX[level]!, COLOR[level]!, alpha]] as const) {
          g.moveTo(pts[0]!, pts[1]!);
          for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k]!, pts[k + 1]!);
          g.stroke({ width: w * inv, color, alpha: a, cap: "round", join: "round" });
        }
        continue;
      }
      // Up close: subcells, with bridges over river water. Only roads near the view.
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let k = 0; k < pts.length; k += 2) {
        minX = Math.min(minX, pts[k]!);
        maxX = Math.max(maxX, pts[k]!);
        minY = Math.min(minY, pts[k + 1]!);
        maxY = Math.max(maxY, pts[k + 1]!);
      }
      if (maxX < view.x0 - 2 || minX > view.x1 + 2 || maxY < view.y0 - 2 || minY > view.y1 + 2) continue;
      const dry: number[] = [], wet: number[] = [];
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const c = lineCells(pts[k]!, pts[k + 1]!, pts[k + 2]!, pts[k + 3]!, NEAR_CELLS[level]!);
        for (let q = 0; q < c.length; q += 2) (this.grid.isWaterSub(c[q]!, c[q + 1]!) ? wet : dry).push(c[q]!, c[q + 1]!);
      }
      const fill = (cells: number[], color: number) => {
        const runs = toRuns(cells);
        for (let k = 0; k < runs.length; k += 3) g.rect(runs[k + 1]! / SUB, runs[k]! / SUB, (runs[k + 2]! - runs[k + 1]!) / SUB, 1 / SUB);
        g.fill({ color, alpha });
      };
      fill(dry, COLOR[level]!);
      fill(wet, BRIDGE[level]!);
      // Inked road edges, one subcell outside the roadway.
      const cells = new Set<number>();
      for (const list of [dry, wet]) for (let q = 0; q < list.length; q += 2) cells.add(list[q]! * 65536 + list[q + 1]!);
      const s = 1 / SUB;
      for (const list of [dry, wet]) {
        for (let q = 0; q < list.length; q += 2) {
          const sx = list[q]!, sy = list[q + 1]!;
          const x = sx * s, y = sy * s;
          if (!cells.has((sx - 1) * 65536 + sy)) g.moveTo(x, y).lineTo(x, y + s);
          if (!cells.has((sx + 1) * 65536 + sy)) g.moveTo(x + s, y).lineTo(x + s, y + s);
          if (!cells.has(sx * 65536 + sy - 1)) g.moveTo(x, y).lineTo(x + s, y);
          if (!cells.has(sx * 65536 + sy + 1)) g.moveTo(x, y + s).lineTo(x + s, y + s);
        }
      }
      g.stroke({ width: Math.max(0.004, 0.8 / pxPerTile), color: INK, alpha: alpha * 0.6 });
    }
  }
}
