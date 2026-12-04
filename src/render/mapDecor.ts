// Map decoration (Phase 01.36): everything that makes the world read as a
// drawn map rather than a texture.
// - Coastline: sea/land boundary as smoothed vector lines (ink + surf glow);
//   lake shores as raw tile edges, pixel-true (v0.2).
// - Rivers: drawn as map tiles by rivers.ts (v0.2), not here.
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
/** From this zoom (px per tile) coasts follow the tile edges instead of the smoothed line. */
const PIXEL_COAST_FROM = 12;
const MOUNTAIN_INK = 0x3b3127;
const MOUNTAIN_LIGHT = 0xd9cfbf;
const MOUNTAIN_SHADE = 0x8c7f6e;
const RELIEF_FROM = 1.3; // px per tile
/** Trees only from here (px per tile): further out they are specks, and ~95k sprites cost every frame. */
const TREES_FROM = 2.2;
const TREE_PX = 0.075; // tiles per tree-sprite pixel
/** Trees are kept in square chunks (tiles) so only those in view are walked and drawn. */
const TREE_CHUNK = 40;

function hash(i: number): number {
  let h = (i * 374761393 + 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
  /** Under the territory fill: relief icons and trees. */
  readonly under = new Container();
  /** Over the territory fill: coastline and geographic names. */
  readonly over = new Container();
  private relief = new Graphics();
  private trees = new Container();
  private treeChunks: { c: Container; x0: number; y0: number; x1: number; y1: number }[] = [];
  private viewKey = "";
  private coast = new Graphics();
  private names = new Container();
  private coastLines: Float32Array[] = [];
  /** Lake shores as raw tile edges (pixel-true, v0.2): x0,y0,x1,y1 per unit segment. */
  private lakeEdges: number[] = [];
  /** Sea coasts as raw tile edges, used up close instead of the smoothed line. */
  private seaEdges: number[] = [];
  private mapNames: MapName[] = [];
  private zoomKey = NaN;

  constructor(private world: World, private tiles: WorldTiles) {
    for (const c of [this.under, this.over]) c.eventMode = "none";
    this.under.addChild(this.relief, this.trees);
    this.over.addChild(this.coast, this.names);

    // Sea coast: smoothed boundary between land (1) and sea (0) tiles; lakes count as land here.
    const W = world.width;
    const H = world.height;
    const mask = new Int32Array(W * H);
    const lake = (i: number) => !!world.water[tiles.cell[i]!] && !!world.lake[tiles.cell[i]!];
    for (let i = 0; i < W * H; i++) mask[i] = world.water[tiles.cell[i]!] && !lake(i) ? 0 : 1;
    for (const e of extractEdges(mask, W, H)) this.coastLines.push(...e.lines);
    // Lake shores: the pixel edges between lake tiles and land, unsmoothed (they match the tiles).
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const a = lake(i);
        if (x < W - 1 && a !== lake(i + 1) && !world.water[tiles.cell[a ? i + 1 : i]!]) this.lakeEdges.push(x + 1, y, x + 1, y + 1);
        if (y < H - 1 && a !== lake(i + W) && !world.water[tiles.cell[a ? i + W : i]!]) this.lakeEdges.push(x, y + 1, x + 1, y + 1);
        const sea = (j: number) => !!world.water[tiles.cell[j]!] && !lake(j);
        const land = (j: number) => !world.water[tiles.cell[j]!];
        if (x < W - 1 && ((sea(i) && land(i + 1)) || (land(i) && sea(i + 1)))) this.seaEdges.push(x + 1, y, x + 1, y + 1);
        if (y < H - 1 && ((sea(i) && land(i + W)) || (land(i) && sea(i + W)))) this.seaEdges.push(x, y + 1, x + 1, y + 1);
      }
    }

    this.drawRelief();
    // Rows top to bottom, so a chunk further down is drawn over the one above it.
    this.treeChunks.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    for (const k of this.treeChunks) this.trees.addChild(k.c);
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
    const chunkCols = Math.ceil(w.width / TREE_CHUNK);
    const chunks = new Map<number, Container>();
    const chunkAt = (x: number, y: number) => {
      const cx = Math.max(0, Math.floor(x / TREE_CHUNK)), cy = Math.max(0, Math.floor(y / TREE_CHUNK));
      const key = cy * chunkCols + cx;
      let c = chunks.get(key);
      if (!c) {
        c = new Container();
        c.visible = false;
        chunks.set(key, c);
        // A tree can lean a few tiles out of its chunk: pad the box used for culling.
        this.treeChunks.push({ c, x0: cx * TREE_CHUNK - 4, y0: cy * TREE_CHUNK - 4, x1: (cx + 1) * TREE_CHUNK + 4, y1: (cy + 1) * TREE_CHUNK + 4 });
      }
      return c;
    };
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
          if (this.wetNear(tx, ty)) continue; // no tree standing in (or leaning over) a river or lake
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
          chunkAt(x, y).addChild(shadow, tree);
        }
      }
    }
  }

  /** River or open water under a tree's footprint (its base tile, the tiles beside it and the one its crown covers). */
  private wetNear(x: number, y: number): boolean {
    const W = this.world.width, H = this.world.height;
    for (const [dx, dy] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -1]] as const) {
      const tx = Math.floor(x + dx), ty = Math.floor(y + dy);
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
      const i = ty * W + tx;
      if (this.tiles.river[i]! > 0 || this.world.water[this.tiles.cell[i]!]) return true;
    }
    return false;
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

  /** Line widths and name visibility follow the zoom; tree chunks follow the view. */
  update(pxPerTile: number, view?: { x0: number; y0: number; x1: number; y1: number }): void {
    if (view && pxPerTile >= TREES_FROM) {
      const vk = `${Math.floor(view.x0 / 8)},${Math.floor(view.y0 / 8)},${Math.ceil(view.x1 / 8)},${Math.ceil(view.y1 / 8)}`;
      if (vk !== this.viewKey) {
        this.viewKey = vk;
        for (const k of this.treeChunks) k.c.visible = k.x1 >= view.x0 && k.x0 <= view.x1 && k.y1 >= view.y0 && k.y0 <= view.y1;
      }
    }
    const key = Math.round(Math.log2(pxPerTile) * 3);
    if (key === this.zoomKey) return;
    this.zoomKey = key;
    const inv = 1 / pxPerTile;

    this.coast.clear();
    // Up close the coast is drawn on tile edges, so it never cuts a tile (v0.2 pixel water).
    const pixelCoast = pxPerTile >= PIXEL_COAST_FROM;
    if (pixelCoast) {
      for (let k = 0; k < this.seaEdges.length; k += 4) this.coast.moveTo(this.seaEdges[k]!, this.seaEdges[k + 1]!).lineTo(this.seaEdges[k + 2]!, this.seaEdges[k + 3]!);
      this.coast.stroke({ width: 1.1 * inv, color: COAST_INK, alpha: 0.7, cap: "square" });
    }
    for (const line of pixelCoast ? [] : this.coastLines) {
      this.coast.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.coast.lineTo(line[k]!, line[k + 1]!);
    }
    this.coast.stroke({ width: Math.max(4 * inv, 0.6), color: 0xdfe9ef, alpha: 0.16, join: "round" });
    for (const line of pixelCoast ? [] : this.coastLines) {
      this.coast.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.coast.lineTo(line[k]!, line[k + 1]!);
    }
    if (!pixelCoast) this.coast.stroke({ width: 1.1 * inv, color: COAST_INK, alpha: 0.7, join: "round" });
    for (let k = 0; k < this.lakeEdges.length; k += 4) this.coast.moveTo(this.lakeEdges[k]!, this.lakeEdges[k + 1]!).lineTo(this.lakeEdges[k + 2]!, this.lakeEdges[k + 3]!);
    this.coast.stroke({ width: 1.1 * inv, color: COAST_INK, alpha: 0.7, cap: "square" });

    this.relief.visible = pxPerTile >= RELIEF_FROM;
    this.trees.visible = pxPerTile >= TREES_FROM;
    // Fade in as you zoom in; step back again at street level so towns read clearly.
    this.relief.alpha = Math.min(1, (pxPerTile - RELIEF_FROM) / 0.8 + 0.2) * (pxPerTile > 10 ? Math.max(0.35, 1 - (pxPerTile - 10) / 20) : 1);
    this.trees.alpha = this.relief.alpha;
    for (const n of this.mapNames) {
      n.text.visible = pxPerTile >= n.min && pxPerTile <= n.max;
    }
  }
}
