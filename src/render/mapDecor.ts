// Map decoration (Phase 01.36): everything that makes the world read as a
// drawn map rather than a texture.
// - Coastline: land/water boundary as smoothed vector lines (ink + surf glow).
// - Rivers: Azgaar river courses as smoothed polylines, wider downstream.
// - Relief: hand-drawn mountain peaks and tree clumps, shown when zoomed in.
// - Names: Azgaar island and lake names, plus sea names placed in open water.
// Geography is fixed per world, so geometry is built once; only line widths
// follow the zoom.
import { Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { spriteTexture, type SpriteName } from "./pixelArt";
import { Terrain } from "../sim/world/terrain";
import type { World, WorldTiles } from "../sim/world/world";
import { extractEdges } from "./borders";

const COAST_INK = 0x2b3f52;
const RIVER = 0x5b84a6;
const RIVER_INK = 0x3d5f7c;
const MOUNTAIN_INK = 0x3b3127;
const MOUNTAIN_LIGHT = 0xd9cfbf;
const MOUNTAIN_SHADE = 0x8c7f6e;
const RELIEF_FROM = 1.3; // px per tile
const TREE_PX = 0.075; // tiles per tree-sprite pixel

function smooth(points: number[], passes: number): number[] {
  let pts = points;
  for (let p = 0; p < passes; p++) {
    const n = pts.length / 2;
    if (n < 3) return pts;
    const out = [pts[0]!, pts[1]!];
    for (let i = 0; i < n - 1; i++) {
      const x0 = pts[i * 2]!, y0 = pts[i * 2 + 1]!, x1 = pts[i * 2 + 2]!, y1 = pts[i * 2 + 3]!;
      out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    out.push(pts[pts.length - 2]!, pts[pts.length - 1]!);
    pts = out;
  }
  return pts;
}

function hash(i: number): number {
  let h = (i * 374761393 + 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface RiverLine {
  pts: Float32Array;
  width: number; // in tiles
  discharge: number;
}

const waterName = new TextStyle({
  fontFamily: "Marcellus SC",
  fontStyle: "italic",
  fontSize: 64,
  fill: 0x203a52,
  letterSpacing: 18,
  stroke: { color: 0x9fbcd2, width: 4, alpha: 0.35 },
});
const landName = new TextStyle({
  fontFamily: "Marcellus SC",
  fontStyle: "italic",
  fontSize: 64,
  fill: 0x3a2c1c,
  letterSpacing: 10,
  stroke: { color: 0xf3e9d2, width: 6, alpha: 0.5 },
});

interface MapName {
  text: Text;
  /** Visible between these zooms (px per tile). */
  min: number;
  max: number;
}

export class MapDecor {
  /** Under the territory fill: relief icons and rivers. */
  readonly under = new Container();
  /** Over the territory fill: coastline and geographic names. */
  readonly over = new Container();
  private relief = new Graphics();
  private trees = new Container();
  private rivers = new Graphics();
  private coast = new Graphics();
  private names = new Container();
  private coastLines: Float32Array[] = [];
  private riverLines: RiverLine[] = [];
  /** The smoothed river courses as drawn (towns keep their houses out of them). */
  get riverCourses(): readonly RiverLine[] {
    return this.riverLines;
  }
  private mapNames: MapName[] = [];
  private zoomKey = NaN;

  constructor(private world: World, tiles: WorldTiles) {
    for (const c of [this.under, this.over]) c.eventMode = "none";
    this.under.addChild(this.relief, this.trees, this.rivers);
    this.over.addChild(this.coast, this.names);

    // Coastline: boundary between land (1) and water (0) tiles.
    const W = world.width;
    const H = world.height;
    const mask = new Int32Array(W * H);
    for (let i = 0; i < W * H; i++) mask[i] = world.water[tiles.cell[i]!] ? 0 : 1;
    for (const e of extractEdges(mask, W, H)) this.coastLines.push(...e.lines);

    // Rivers through their cells' centres, smoothed twice.
    for (const r of world.rivers) {
      if (r.cells.length < 3) continue;
      const pts: number[] = [];
      for (const c of r.cells) pts.push(world.cx[c]!, world.cy[c]!);
      const width = Math.min(2.2, Math.max(0.35, 0.2 + Math.log10(Math.max(1, r.discharge)) * 0.38));
      this.riverLines.push({ pts: Float32Array.from(smooth(pts, 2)), width, discharge: r.discharge });
    }

    this.drawRelief();
    this.placeNames(tiles);
  }

  /** Mountain peaks and tree clumps, sampled on a jittered grid (drawn once, in tile units). */
  private drawRelief(): void {
    const w = this.world;
    const g = this.relief;
    const STEP = 4.5;
    const cellAt = new Map<number, number>();
    // Bucket cells on the sampling grid; keep one per bucket.
    for (let c = 0; c < w.cellCount; c++) {
      if (w.water[c]) continue;
      const t = w.terrain[c]!;
      if (t !== Terrain.Mountains && t !== Terrain.Hills && t !== Terrain.Forest) continue;
      // Mountains on a coarser grid so ranges read as peaks, not a carpet.
      const step = t === Terrain.Mountains ? 7 : t === Terrain.Hills ? 6 : STEP;
      const key = t * 1e7 + Math.floor(w.cy[c]! / step) * 1000 + Math.floor(w.cx[c]! / step);
      if (!cellAt.has(key) || hash(c) < 0.5) cellAt.set(key, c);
    }
    const items = [...cellAt.values()].sort((a, b) => w.cy[a]! - w.cy[b]!); // back to front
    for (const c of items) {
      const t = w.terrain[c]!;
      const x = w.cx[c]! + (hash(c * 3) - 0.5) * 2;
      const y = w.cy[c]! + (hash(c * 7) - 0.5) * 2;
      if (t === Terrain.Mountains) {
        const s = 3.2 + (w.h[c]! - 67) / 9 + hash(c) * 1.1;
        g.poly([x - s, y, x - s * 0.1, y - s * 1.25, x + s, y]).fill(MOUNTAIN_LIGHT);
        g.poly([x - s * 0.1, y - s * 1.25, x + s, y, x + s * 0.15, y]).fill(MOUNTAIN_SHADE);
        if (w.h[c]! > 80) g.poly([x - s * 0.38, y - s * 0.78, x - s * 0.1, y - s * 1.25, x + s * 0.22, y - s * 0.8]).fill(0xf4f2ee);
        g.poly([x - s, y, x - s * 0.1, y - s * 1.25, x + s, y]).stroke({ width: 0.22, color: MOUNTAIN_INK, join: "round" });
      } else if (t === Terrain.Hills) {
        if (hash(c * 11) < 0.45) continue;
        const s = 1.6 + hash(c) * 0.5;
        g.moveTo(x - s, y).quadraticCurveTo(x, y - s * 1.1, x + s, y).stroke({ width: 0.22, color: MOUNTAIN_INK, alpha: 0.7 });
      } else {
        // Tree clump of pixel sprites (pines in taiga), each with a soft shadow.
        const n = 2 + (hash(c * 5) < 0.6 ? 1 : 0) + (hash(c * 23) < 0.3 ? 1 : 0);
        const kind: SpriteName = w.biome[c] === 9 ? "pine" : hash(c * 19) < 0.3 ? "treeSmall" : "tree";
        for (let k = 0; k < n; k++) {
          const tx = x + (hash(c * 31 + k) - 0.5) * 3;
          const ty = y + (hash(c * 37 + k) - 0.5) * 2.4;
          const shadow = new Sprite(spriteTexture(kind));
          shadow.anchor.set(0.5, 0.9);
          shadow.position.set(tx + 0.12, ty + 0.1);
          shadow.scale.set(TREE_PX);
          shadow.tint = 0x000000;
          shadow.alpha = 0.22;
          const tree = new Sprite(spriteTexture(kind));
          tree.anchor.set(0.5, 0.9);
          tree.position.set(tx, ty);
          tree.scale.set(TREE_PX * (0.85 + hash(c * 41 + k) * 0.35));
          this.trees.addChild(shadow, tree);
        }
      }
    }
  }

  /** Island, lake and sea names. Seas are placed at the most open water. */
  private placeNames(tiles: WorldTiles): void {
    const w = this.world;
    const add = (label: string, x: number, y: number, style: TextStyle, sizeTiles: number, min: number, max: number) => {
      const text = new Text({ text: label.toUpperCase(), style, resolution: 2 });
      text.anchor.set(0.5);
      text.position.set(x, y);
      text.scale.set(sizeTiles / 64);
      this.names.addChild(text);
      this.mapNames.push({ text, min, max });
    };
    const islands = w.features.filter((f) => f.type === "island" && f.cells >= 25 && f.cells < 20000);
    for (const f of islands) {
      const size = Math.min(26, 6 + Math.sqrt(f.cells) * 0.35);
      add(f.name, f.x, f.y, landName, size, f.cells > 1000 ? 0.3 : 0.9, 9);
    }
    for (const f of w.features.filter((f) => f.type === "lake" && f.cells >= 30)) {
      add(`Lake ${f.name}`, f.x, f.y, waterName, Math.min(14, 4 + Math.sqrt(f.cells) * 0.5), 1.4, 12);
    }

    // Open-water distance field (BFS from land), capped.
    const W = w.width;
    const H = w.height;
    const CAP = 120;
    const d = new Uint8Array(W * H).fill(CAP);
    let frontier: number[] = [];
    for (let i = 0; i < W * H; i++) {
      if (!w.water[tiles.cell[i]!] || w.lake[tiles.cell[i]!]) {
        d[i] = 0;
        frontier.push(i);
      }
    }
    for (let step = 1; step < CAP && frontier.length; step++) {
      const next: number[] = [];
      for (const i of frontier) {
        const x = i % W;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
          if (j < 0 || j >= W * H || d[j]! <= step) continue;
          d[j] = step;
          next.push(j);
        }
      }
      frontier = next;
    }
    // Greedy picks: most open water first, well apart, inside the map frame.
    const cands: number[] = [];
    for (let i = 0; i < W * H; i += 3) if (d[i]! >= 22) cands.push(i);
    cands.sort((a, b) => d[b]! - d[a]!);
    const picks: number[] = [];
    for (const i of cands) {
      const x = i % W;
      const y = (i / W) | 0;
      if (x < 80 || x > W - 80 || y < 60 || y > H - 60) continue;
      if (picks.some((p) => Math.hypot((p % W) - x, ((p / W) | 0) - y) < 300)) continue;
      picks.push(i);
      if (picks.length >= 9) break;
    }
    const ocean = w.features.find((f) => f.type === "ocean")?.name ?? "Great";
    const named = w.features.filter((f) => f.type === "island" && f.cells >= 40 && f.cells < 20000);
    picks.forEach((i, k) => {
      const x = i % W;
      const y = (i / W) | 0;
      let label: string;
      if (k === 0) label = `${ocean} Ocean`;
      else {
        const near = [...named].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
        label = d[i]! > 45 ? `${near?.name ?? ocean} Sea` : `Gulf of ${near?.name ?? ocean}`;
      }
      // Fit the name inside the open water around its anchor.
      const fit = (2 * d[i]!) / (label.length * 1.05);
      const size = Math.min(34, 10 + d[i]! * 0.25, fit);
      add(label, x, y, waterName, size, 0.25, 4);
    });
  }

  /** Line widths and name visibility follow the zoom. */
  update(pxPerTile: number): void {
    const key = Math.round(Math.log2(pxPerTile) * 3);
    if (key === this.zoomKey) return;
    this.zoomKey = key;
    const inv = 1 / pxPerTile;

    this.coast.clear();
    for (const line of this.coastLines) {
      this.coast.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.coast.lineTo(line[k]!, line[k + 1]!);
    }
    this.coast.stroke({ width: Math.max(4 * inv, 0.6), color: 0xdfe9ef, alpha: 0.16, join: "round" });
    for (const line of this.coastLines) {
      this.coast.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.coast.lineTo(line[k]!, line[k + 1]!);
    }
    this.coast.stroke({ width: 1.1 * inv, color: COAST_INK, alpha: 0.7, join: "round" });

    // Rivers: small ones appear as you zoom in; widths never thinner than ~1px.
    this.rivers.clear();
    const minDischarge = pxPerTile < 0.8 ? 400 : pxPerTile < 1.6 ? 120 : pxPerTile < 3 ? 30 : 0;
    for (const r of this.riverLines) {
      if (r.discharge < minDischarge) continue;
      const pts = r.pts;
      this.rivers.moveTo(pts[0]!, pts[1]!);
      for (let k = 2; k < pts.length; k += 2) this.rivers.lineTo(pts[k]!, pts[k + 1]!);
      this.rivers.stroke({ width: Math.max(r.width, 1.1 * inv) + 0.5 * inv, color: RIVER_INK, alpha: 0.55, join: "round", cap: "round" });
      this.rivers.moveTo(pts[0]!, pts[1]!);
      for (let k = 2; k < pts.length; k += 2) this.rivers.lineTo(pts[k]!, pts[k + 1]!);
      this.rivers.stroke({ width: Math.max(r.width, 1.1 * inv), color: RIVER, alpha: 0.95, join: "round", cap: "round" });
    }

    this.relief.visible = pxPerTile >= RELIEF_FROM;
    this.trees.visible = this.relief.visible;
    // Fade in as you zoom in; step back again at street level so towns read clearly.
    this.relief.alpha = Math.min(1, (pxPerTile - RELIEF_FROM) / 0.8 + 0.2) * (pxPerTile > 10 ? Math.max(0.35, 1 - (pxPerTile - 10) / 20) : 1);
    this.trees.alpha = this.relief.alpha;
    for (const n of this.mapNames) {
      n.text.visible = pxPerTile >= n.min && pxPerTile <= n.max;
    }
  }
}
