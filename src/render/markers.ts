// Living towns, drawn top-down (Phase 01.36 sprawl; v0.2 generated plans).
//
// Nothing about a town's buildings is stored in the sim. Each settlement gets
// a fixed plan from its seed and the fixed geography (townPlan.ts: Voronoi
// wards, streets along their edges, blocks cut into building lots), built
// only when it is drawn. Its people (county population) decide how many
// buildings stand and, through support values (sim/game/towns.ts), which of
// them house the town's trades — in their guild's quarter, by the square, on
// the main roads or by the water. A town that shrinks leaves roofless ruins up
// to its recent peak. Rural counties show a hamlet at their seat.
//
// Style: plain top-down shapes — roofs coloured by ward and wealth, a dark
// outline, a ridge line and a soft shadow up close; the keep with its towers
// and courtyard; walls with towers and gatehouses; stalls on the square;
// fields in the outer wards. Level of detail (px per tile): far = outline
// only; mid = roofs, streets and fields; near = shadows, ridges, details.
// Only towns on screen are built at mid and near zoom.
import { hasDistrict } from "../sim/game/districts";
import { CanvasSource, Container, Graphics, Sprite, Text, TextStyle, Texture } from "pixi.js";
import { landColour } from "./terrainTexture";
import { TownImageJobs, type TownJob, type TownJobResult } from "./townImageJobs";
import { TOWN_SCALE, circumference, longestEdge, pointInConvex, planTown, splitConvex, type Building, type TownPlan } from "./townPlan";
import { EMPTY_CELL, ROAD_CELL, lineCells, polyCells, rasterizeTown, toRuns, type TownRaster } from "./townGrid";
import { PEOPLE_PER_ROOF, WALLED_TIER, roofsOf, townPopulations, townProfile, townSite, settlementTier, type Guild, type TownSite, type TradeKind } from "../sim/game/towns";
import { leviesAway } from "../sim/game/levies";
import type { GameState, Holding } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";
import { SUB, type SubGrid } from "../sim/world/subcells";
import type { TownDesign } from "../sim/world/townDesign";
import { townPeople, urbanSeat } from "../sim/game/sprawl";
import { designToPlan, worldDesignGeo, type DesignGeo } from "./townDesign";

export { settlementTier, tierName } from "../sim/game/towns";

const INK = 0x2a1f14;
const ROAD = 0xb59a6c;
const STREETS = 0xcdbb92;
const PAVING = 0xdccda6;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55, 0xa89a5a];
/** Below this zoom towns are outlines only: their buildings would be far below a pixel. */
const LOD1 = 4;
/** v0.2: one knob for every town footprint (wards, lots, streets). */
export { TOWN_SCALE };
const LOD2 = 4 / TOWN_SCALE;
const S = TOWN_SCALE;
/** Town plans generated per redraw at most; the rest show as outlines until their turn. */
const PLANS_PER_REDRAW = 3;
/** Night lights: window glints and town glow. */
const WINDOW = 0xffd27a;
const LIGHT = 0xff9a3c;
/** Synthetic ids for rural hamlets (no holding: they gather at the county seat). */
const RURAL_ID = 1_000_000;
/** From this zoom (px per tile) towns are drawn from their 1 m tile town, once built (v0.8). */
const TILE_LOD = 10;
/** Tile-town images kept on the GPU at most (least recently drawn go first). */
const TILE_CACHE = 40;
/** Population steps a tile town is rebuilt at (8%): a town growing by a few people keeps its image. */
const POP_STEP = Math.log(1.08);

/** A stable 0..1 per building. */
const lotHash = (b: { x: number; y: number }) => {
  let h = (Math.floor(b.x * 977) * 73856093) ^ (Math.floor(b.y * 613) * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

interface Layout {
  plan: TownPlan;
  site: TownSite;
  /** What the world offers the town (dry land, for the tile town). */
  geo: DesignGeo;
  /** The plan laid onto the subcell grid. */
  raster: TownRaster;
  /** Cached cell runs (the plan never changes, so neither do these). */
  runs: Map<string, number[]>;
}

/** One drawable settlement: a founded holding, or a rural county's seat hamlet. */
/** v0.8: a town's tile-town image on the map. */
interface TileImg {
  key: string;
  sprite: Sprite;
  /** Lit windows, map tiles (x, y pairs). */
  lights: Float32Array;
  used: number;
}

interface Town {
  id: number;
  county: number;
  /** Cell it stands on (holding cell, or the county seat). */
  cell: number;
  name: string;
  x: number;
  y: number;
  principal: boolean;
  rural: boolean;
  pop: number;
  peak: number;
  /** Holding kind (castle, city, temple); none while rural. */
  holding?: "castle" | "city" | "temple";
}

// ---------- which building houses which trade ----------

/** Assignment order: the pickiest buildings choose first. */
const KIND_ORDER: TradeKind[] = ["dock", "school", "hall", "chapel", "guard", "tannery", "pottery", "brewery", "smithy", "tavern", "shop"];
const CRAFT = new Set<Guild>(["metal", "leather", "textile", "building", "brewing", "pottery"]);

function buildingScore(kind: TradeKind, guild: Guild, b: Building, plan: TownPlan, h: number): number {
  const patch = plan.patches[b.patch]!;
  const d = b.d / S;
  const quarter = CRAFT.has(guild) && patch.guild === guild ? 5 : 0;
  const big = Math.sqrt(b.area) / S;
  switch (kind) {
    case "dock": return b.water ? 10 - d * 0.1 + h : -1e9;
    case "school": return (patch.ward === "patriciate" ? 3 : 0) + big * 4 - Math.abs(d - 2.5) * 0.3 + h * 0.5;
    case "hall": return (patch.ward === "merchant" ? 4 : 0) + big * 4 - d * 0.6 + h * 0.3;
    case "chapel": return (patch.ward === "common" ? 2 : 0) + big * 3 - Math.abs(d - 2) * 0.4 + h * 0.5;
    case "guard": return (patch.ward === "military" ? 5 : 0) + (b.onRoad ? 2 : -3) + d * 0.3 + h * 0.2;
    case "tannery": return (b.water ? 4 : 0) + quarter * 0.6 + d * 0.5 + h * 0.3;
    case "pottery":
    case "brewery": return quarter + (b.water ? 1 : 0) + d * 0.1 + h * 0.6;
    case "smithy": return quarter + (b.onRoad ? 1.5 : 0) - Math.abs(d - 2.5) * 0.2 + h * 0.6;
    case "tavern": return (b.onRoad ? 3 : 0.3) + (patch.ward === "merchant" ? 1 : 0) - Math.abs(d - 1.5) * 0.25 + h * 0.8;
    case "shop":
      return CRAFT.has(guild)
        ? quarter + (b.onRoad ? 1 : 0) - d * 0.05 + h * 0.4
        : (patch.ward === "merchant" ? 3 : 0) + (b.onRoad ? 2 : 0) - d * (guild === "luxury" ? 0.35 : 0.15) + h * 0.4;
    case "mill": return -1e9;
  }
}

/** The cells (flat sx, sy, …) on dry ground. */
function onDry(cells: number[], dry: (sx: number, sy: number) => boolean): number[] {
  const out: number[] = [];
  for (let q = 0; q < cells.length; q += 2) if (dry(cells[q]!, cells[q + 1]!)) out.push(cells[q]!, cells[q + 1]!);
  return out;
}

// ---------- colours ----------

const TRADE_ROOF: Partial<Record<TradeKind, number>> = {
  tavern: 0x8f3a2a, smithy: 0x4a4c52, tannery: 0x7a5a36, brewery: 0x8a5a2b, pottery: 0xa8603a,
  hall: 0x5d6b80, school: 0x6c7b8e, chapel: 0x8b8f96, guard: 0x66696f, dock: 0x8a6a3a,
};
const ROOF = {
  terracotta: [0xb4553a, 0xa64c34, 0xbf6243],
  slate: [0x6f7a86, 0x66707b, 0x7a838d],
  shingle: [0x8d6a4c, 0x7f5f44, 0x977356],
  thatch: [0xb39a62, 0xa88f58, 0xbca56b],
};
const shade = (c: number, k: number) => {
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((c >> s) & 255) * k)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

const nameStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: 26,
  fill: 0xf3e9d2,
  stroke: { color: INK, width: 5 },
  letterSpacing: 1,
});

export class Markers {
  readonly settlements = new Container();
  private ground = new Graphics(); // fields, streets, urban ground, shadows
  /** v0.8: towns drawn from their tile town (one image each), between the ground and the roofs. */
  private tileLayer = new Container();
  private tileImgs = new Map<number, TileImg>();
  private tileJobs = new TownImageJobs((r) => this.tileDone(r));
  private redraws = 0;
  /** v0.8: draw towns from the tile town up close (off with ?oldtowns). */
  tileTowns = typeof location === "undefined" || !new URLSearchParams(location.search).has("oldtowns");
  private roofs = new Graphics(); // buildings
  private top = new Graphics(); // walls, towers and banners
  private smoke = new Graphics();
  private names = new Container();
  private nameTexts = new Map<number, Text>();
  private layouts = new Map<string, Layout>();
  private chimneys: number[] = []; // x, y pairs of smoking houses on screen
  readonly feedback = new Graphics();
  /** Lit windows and town glow at night (v0.3): drawn above the sunlight layer, additive; alpha = darkness. */
  readonly lights = new Graphics();
  /** Placement ghost: where a new settlement would stand and its spacing ring. */
  private ghostG = new Graphics();
  private signature = "";
  private pulseUntil = 0;
  /** New town plans allowed this redraw (generation is spread over frames to avoid a hitch). */
  private planBudget = 0;
  private plansPending = false;
  /** v0.7: baked or edited town designs by seat world cell, with a revision that keys their plans. */
  private designs = new Map<number, { d: TownDesign; rev: number }>();
  private designRev = 0;
  /** v0.7: time (ms) the last design plan took to build (the editor shows it). */
  lastPlanMs = 0;
  /** v0.7 editor: draw these seats (world cell) at this population instead of their own. */
  private preview = new Map<number, number>();
  setPreview(cell: number, pop: number | null): void {
    if (pop === null) this.preview.delete(cell);
    else this.preview.set(cell, pop);
    this.signature = "";
  }
  /** Force a full redraw on the next frame (editor layers). */
  invalidate(): void {
    this.signature = "";
  }
  /** More town plans wait to be built: the caller should redraw on the next frame (v0.6). */
  get wantsRedraw(): boolean {
    return this.signature === "";
  }

  constructor(private state: GameState, private tiles: WorldTiles, private grid: SubGrid) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.ground, this.tileLayer, this.roofs, this.top, this.smoke, this.names, this.ghostG);
    this.lights.eventMode = "none";
    this.lights.blendMode = "add";
  }

  /** v0.7: the baked designs to draw (replaces any before). */
  setDesigns(list: TownDesign[]): void {
    this.designs.clear();
    for (const d of list) this.designs.set(d.cell, { d, rev: ++this.designRev });
    this.layouts.clear();
    this.signature = "";
  }

  /** v0.7 editor: draw this design for its seat (or the generated town again, with null), rebuilding only that town. */
  setDesign(cell: number, d: TownDesign | null): void {
    if (d) this.designs.set(cell, { d, rev: ++this.designRev });
    else this.designs.delete(cell);
    for (const k of [...this.layouts.keys()]) if (k.startsWith(`c${cell}:`)) this.layouts.delete(k);
    this.signature = "";
  }

  designOf(cell: number): TownDesign | undefined {
    return this.designs.get(cell)?.d;
  }

  /** The plan drawn for a seat right now, if built (editor overlays, tests). */
  planOf(cell: number): TownPlan | undefined {
    for (const [k, L] of this.layouts) if (k.startsWith(`c${cell}:`)) return L.plan;
    return undefined;
  }

  /** v0.7: what the world offers a town at `t` (the same for a generated and a designed plan). */
  designGeo(county: number, x: number, y: number, seat?: "castle" | "temple" | "city", rural = false): DesignGeo {
    return worldDesignGeo(this.state, this.tiles, this.grid, county, x, y, seat, rural);
  }

  /** The key of a town's cached plan: its seat cell, id, seat kind and design revision. */
  private layoutKey(t: Town): string {
    const des = !t.rural && t.principal ? this.designs.get(t.cell) : undefined;
    return `c${t.cell}:${t.id}:${this.seatOf(t) ?? ""}:${des ? des.rev : 0}`;
  }

  private seat(c: number): { x: number; y: number } {
    const s = this.state.geo.counties[c]!.seat;
    return { x: this.state.world.cx[s]!, y: this.state.world.cy[s]! };
  }

  private origin(h: Holding): { x: number; y: number } {
    return { x: this.state.world.cx[h.cell]!, y: this.state.world.cy[h.cell]! };
  }

  /** A settlement's fixed plan: streets toward the nearest other places, lots, fields. Built on first sight. */

  /** Which seat a town's plan is built around: the principal settlement's holding kind. */
  private seatOf(t: Town): "castle" | "temple" | "city" | undefined {
    return t.rural || !t.principal ? undefined : this.state.counties[t.county]!.kind;
  }

  /** A settlement's fixed plan, from its seed and the fixed geography only. Built on first sight. */
  private layout(t: Town): Layout {
    const seat = this.seatOf(t);
    const key = this.layoutKey(t);
    const cached = this.layouts.get(key);
    if (cached) return cached;
    const t0 = performance.now();
    const des = !t.rural && t.principal ? this.designs.get(t.cell)?.d : undefined;
    const geo = this.designGeo(t.county, t.x, t.y, seat, t.rural);
    // v0.7: a baked (or edited) design steers the generator; otherwise the town is generated from its id.
    const plan = des
      ? designToPlan(des, geo)
      : planTown({ seed: t.id * 31 + 7, x: t.x, y: t.y, roads: geo.roads, isLand: geo.isLand, isCrossable: geo.isCrossable!, scale: S, seat, rural: t.rural });
    const layout = { plan, geo, site: townSite(this.state, t.cell), raster: rasterizeTown(plan, (sx, sy) => this.grid.isWaterSub(sx, sy)), runs: new Map<string, number[]>() };
    this.layouts.set(key, layout);
    if (des) this.lastPlanMs = performance.now() - t0;
    return layout;
  }

  /** A river tile within a tile of a point (fields in dry lands follow the rivers). */
  private nearRiver(x: number, y: number): boolean {
    return this.grid.riverNear(x, y, 1);
  }

  // ---------- drawing on the subcell grid ----------

  /** Fill subcells (flat global [sx, sy, …]) as horizontal runs, optionally offset by `off` subcells. */
  private fillCells(g: Graphics, cells: ArrayLike<number>, color: number, alpha = 1, off = 0): void {
    if (!cells.length) return;
    this.fillRuns(g, toRuns(cells), color, alpha, off);
  }

  /** Fill precomputed runs (flat [sy, sxFrom, sxTo, …]). */
  private fillRuns(g: Graphics, runs: number[], color: number, alpha = 1, off = 0): void {
    if (!runs.length) return;
    for (let k = 0; k < runs.length; k += 3) g.rect((runs[k + 1]! + off) / SUB, (runs[k]! + off) / SUB, (runs[k + 2]! - runs[k + 1]!) / SUB, 1 / SUB);
    g.fill({ color, alpha });
  }

  /** Runs for a key in a town's cache, computed once from its cells. */
  private cached(L: Layout, key: string, cells: () => ArrayLike<number>): number[] {
    let r = L.runs.get(key);
    if (!r) {
      r = toRuns(cells());
      L.runs.set(key, r);
    }
    return r;
  }

  /** The sides of a set of subcells that face cells outside it. */
  private outlineCells(g: Graphics, cells: ArrayLike<number>, inside: (sx: number, sy: number) => boolean, color: number, width: number, alpha = 0.75): void {
    if (!cells.length) return;
    const s = 1 / SUB;
    for (let q = 0; q < cells.length; q += 2) {
      const sx = cells[q]!, sy = cells[q + 1]!;
      const x = sx * s, y = sy * s;
      if (!inside(sx - 1, sy)) g.moveTo(x, y).lineTo(x, y + s);
      if (!inside(sx + 1, sy)) g.moveTo(x + s, y).lineTo(x + s, y + s);
      if (!inside(sx, sy - 1)) g.moveTo(x, y).lineTo(x + s, y);
      if (!inside(sx, sy + 1)) g.moveTo(x, y + s).lineTo(x + s, y + s);
    }
    g.stroke({ width, color, alpha });
  }

  /** A block of cells (w × h) centred on a subcell. */
  private block(cx: number, cy: number, w: number, h = w): number[] {
    const out: number[] = [];
    const x0 = cx - Math.floor((w - 1) / 2), y0 = cy - Math.floor((h - 1) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(x0 + x, y0 + y);
    return out;
  }

  /** Bounding box of a set of subcells, with its middle cell. */
  private bbox(cells: ArrayLike<number>): { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number } {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let q = 0; q < cells.length; q += 2) {
      x0 = Math.min(x0, cells[q]!);
      x1 = Math.max(x1, cells[q]!);
      y0 = Math.min(y0, cells[q + 1]!);
      y1 = Math.max(y1, cells[q + 1]!);
    }
    return { x0, y0, x1, y1, cx: Math.floor((x0 + x1) / 2), cy: Math.floor((y0 + y1) / 2) };
  }

  /** One building on its subcells: shadow, roof, outline and ridge up close. */
  private drawBuilding(cells: ArrayLike<number>, color: number, near: boolean, pxPerTile: number, same: (sx: number, sy: number) => boolean, runs?: number[]): void {
    if (!cells.length) return;
    const r = runs ?? toRuns(cells);
    if (near) this.fillRuns(this.ground, r, 0x000000, 0.22, 1);
    this.fillRuns(this.roofs, r, color);
    if (!near) return;
    this.outlineCells(this.roofs, cells, same, INK, Math.max(0.004, 0.7 / pxPerTile));
    // Ridge along the longer side of the roof.
    const b = this.bbox(cells);
    if ((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) < 6) return;
    const s = 1 / SUB;
    if (b.x1 - b.x0 >= b.y1 - b.y0) this.roofs.moveTo((b.x0 + 0.5) * s, (b.cy + 0.5) * s).lineTo((b.x1 + 0.5) * s, (b.cy + 0.5) * s);
    else this.roofs.moveTo((b.cx + 0.5) * s, (b.y0 + 0.5) * s).lineTo((b.cx + 0.5) * s, (b.y1 + 0.5) * s);
    this.roofs.stroke({ width: Math.max(0.004, 0.6 / pxPerTile), color: shade(color, 0.65), alpha: 0.9 });
  }

  private drawTown(t: Town, lod: number, pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null): void {
    const { state } = this;
    const county = state.counties[t.county]!;
    const realm = state.realms[state.countyOwner[t.county]!]!;
    const capital = realm.capital === t.county && t.principal && !t.rural;
    const seed = t.id * 13 + 5;
    const kind = t.rural ? undefined : county.kind;
    const has = (b: string) => hasDistrict(county, b as never);
    const ground = this.ground;
    if (view && (t.x + 12 < view.x0 || t.x - 12 > view.x1 || t.y + 12 < view.y0 || t.y - 12 > view.y1)) return;
    const noPlanYet = lod > 0 && !this.layouts.has(this.layoutKey(t)) && this.planBudget <= 0;
    if (noPlanYet) this.plansPending = true;
    if (lod === 0 || noPlanYet) {
      if (t.rural) return; // farmsteads don't show from afar
      // Far view: an outline sized like the built-up area, no plan needed.
      const radius = Math.max(0.6 * S, Math.sqrt(roofsOf(townProfile(t.pop, seed, kind))) * 0.2 * S);
      ground.circle(t.x, t.y, radius).fill({ color: URBAN, alpha: 0.8 }).stroke({ width: 0.8 / pxPerTile, color: INK, alpha: 0.5 });
      // Night: a warm glow the size of the town, brighter at its heart.
      this.lights.circle(t.x, t.y, radius * 1.1).fill({ color: LIGHT, alpha: 0.18 });
      this.lights.circle(t.x, t.y, radius * 0.5).fill({ color: LIGHT, alpha: 0.32 });
      // Only great realms ring their capital from afar (user: minor lords don't need marking).
      if (capital && realm.kind !== "minor") ground.circle(t.x, t.y, Math.max(radius * 1.3, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }
    if (view && (t.x + 12 < view.x0 || t.x - 12 > view.x1 || t.y + 12 < view.y0 || t.y - 12 > view.y1)) return;
    if (t.rural && lod < 2) return; // hamlets appear when you come close
    const near = lod === 2;
    if (!this.layouts.has(this.layoutKey(t))) this.planBudget--;
    const L = this.layout(t);
    const { plan, site, raster } = L;
    const profile = townProfile(t.pop, seed, kind, site);
    const tier = profile.tier;
    const bs = plan.buildings;
    // v0.4: a castle is a fortress with a village at its gate; a temple a walled precinct with a hamlet.
    const fort = !t.rural && (t.holding === "castle" || t.holding === "temple") ? t.holding : null;
    const fortR = fort ? Math.round(Math.max(7, Math.min(22, 6 + tier * 1.8))) : 0;
    const fcx = Math.floor(plan.x * SUB), fcy = Math.floor(plan.y * SUB);
    const inFort = (b: { x: number; y: number }) => !!fort && Math.max(Math.abs(b.x * SUB - fcx), Math.abs(b.y * SUB - fcy)) <= fortR + 3;
    const n = Math.floor(Math.min(bs.length, roofsOf(profile)) * (fort === "castle" ? 0.4 : fort === "temple" ? 0.55 : 1));
    if (this.tileTowns && pxPerTile >= TILE_LOD && this.tileJobs.available && this.drawTileTown(t, L, kind, seed, fort, has("walls"), pxPerTile, view)) return;
    // Night: about a third of the houses have a lit window; the square keeps a lantern glow.
    {
      const w = Math.max(0.045, 1.6 / pxPerTile);
      for (let k = 0; k < n; k++) {
        const b = bs[k]!;
        if (lotHash(b) > 0.36) continue;
        this.lights.rect(b.x - w / 2, b.y - w / 2, w, w);
      }
      this.lights.fill({ color: WINDOW, alpha: 0.85 });
      if (!t.rural) this.lights.circle(plan.x, plan.y, Math.sqrt(n) * 0.03 + 0.15).fill({ color: LIGHT, alpha: 0.16 });
    }
    const nPeak = Math.min(bs.length, Math.max(n, roofsOf(townProfile(t.peak, seed, kind, site))));
    const built = new Set<number>();
    for (let k = 0; k < nPeak; k++) built.add(bs[k]!.patch);
    if (!t.rural) built.add(plan.plaza);
    const walled = !t.rural && !fort && (has("walls") || tier >= WALLED_TIER);
    const wallSet = new Set<number>([plan.plaza]);
    if (walled) for (let k = 0; k < Math.floor(n * 0.6); k++) wallSet.add(bs[k]!.patch);
    const dry = (sx: number, sy: number) => !this.grid.isWaterSub(sx, sy);
    const cellAt = (sx: number, sy: number) => {
      const x = sx - raster.x0, y = sy - raster.y0;
      return x < 0 || y < 0 || x >= raster.w || y >= raster.h ? EMPTY_CELL : raster.cells[y * raster.w + x]!;
    };
    const lineW = Math.max(0.004, 0.7 / pxPerTile);

    // Farmland by climate, in the wards beyond the town: temperate lands farmed from farmsteads,
    // dry lands only along the rivers (plus a few gardens), cold lands in a few small fields close by.
    const climate = site.climate;
    const lastOrder = Math.max(0, ...[...built].map((i) => plan.patches[i]!.order));
    const want = Math.round((has("farms") ? 2 : 1) * (t.rural ? 5 : 4 + tier * 3) * (climate === "cold" ? 0.6 : 1));
    let mills = t.rural ? 0 : profile.mills;
    let placed = 0;
    const farms = plan.patches
      .map((p, i) => ({ p, i }))
      .filter(({ p, i }) => !built.has(i) && !p.water && !p.edge && p.poly.length >= 6)
      .sort((a, b) => a.p.order - b.p.order);
    for (const { p, i } of farms) {
      if (placed >= want) break;
      if (climate === "cold" && p.order > lastOrder + 8) break;
      if (climate === "arid" && !this.nearRiver(p.x, p.y) && !(p.order <= lastOrder + 2 && placed < 2)) continue;
      const strips = this.fieldsOf(p.poly, i);
      if (!strips.length) continue;
      placed++;
      strips.forEach((field, k) => {
        const base = FIELDS[(i * 7 + k * 3) % FIELDS.length]!;
        // Furrows: every other row (or column) along the strip a shade darker.
        let split: { even: number[]; odd: number[] } | null = null;
        const make = () => {
          if (split) return split;
          const cells = polyCells(field, dry);
          const b = this.bbox(cells);
          const alongX = b.x1 - b.x0 >= b.y1 - b.y0;
          const even: number[] = [], odd: number[] = [];
          for (let q = 0; q < cells.length; q += 2) ((alongX ? cells[q + 1]! : cells[q]!) % 2 ? odd : even).push(cells[q]!, cells[q + 1]!);
          return (split = { even, odd });
        };
        this.fillRuns(ground, this.cached(L, `fe${i}:${k}`, () => make().even), base, 0.8);
        this.fillRuns(ground, this.cached(L, `fo${i}:${k}`, () => make().odd), near ? shade(base, 0.9) : base, 0.8);
      });
      const pcx = Math.floor(p.x * SUB), pcy = Math.floor(p.y * SUB);
      // A farmstead in temperate fields (hamlet farmers live in the hamlet itself).
      if (climate === "temperate" && (tier >= 1 || t.rural) && placed % 2 === 1) {
        const home = this.block(pcx, pcy, 3, 2);
        let ok = true;
        for (let q = 0; q < home.length; q += 2) if (!dry(home[q]!, home[q + 1]!)) ok = false;
        if (ok) this.drawBuilding(home, ROOF.thatch[i % 3]!, near, pxPerTile, () => false);
      }
      if (mills > 0 && placed % 2 === 0) {
        this.drawMill(pcx + 4, pcy - 3, site.river && this.nearRiver(p.x, p.y), near);
        mills--;
      }
    }

    // The streets: the ground of every ward with buildings shows between the blocks; the square is paved.
    for (const i of built) {
      const p = plan.patches[i]!;
      this.fillRuns(ground, this.cached(L, `p${i}`, () => polyCells(p.poly, dry)), i === plan.plaza ? PAVING : STREETS, i === plan.plaza ? 0.9 : 0.6);
    }
    // Main roads on their cells (bridges where they cross a river), then on into the country.
    if (!L.runs.has("road")) {
      const road: number[] = [], bridge: number[] = [];
      for (let q = 0; q < raster.cells.length; q++) {
        if (raster.cells[q] !== ROAD_CELL) continue;
        const sx = raster.x0 + (q % raster.w), sy = raster.y0 + Math.floor(q / raster.w);
        (dry(sx, sy) ? road : bridge).push(sx, sy);
      }
      for (const rd of plan.roads) {
        const last = rd.pts.length - 2;
        const c = lineCells(rd.pts[last]!, rd.pts[last + 1]!, rd.out.x, rd.out.y, 1);
        for (let q = 0; q < c.length; q += 2) {
          // Bridges span rivers only: a road that reaches the sea or a lake ends there.
          if (this.grid.isWaterTile(Math.floor(c[q]! / SUB), Math.floor(c[q + 1]! / SUB))) break;
          (dry(c[q]!, c[q + 1]!) ? road : bridge).push(c[q]!, c[q + 1]!);
        }
      }
      L.runs.set("road", toRuns(road));
      L.runs.set("bridge", toRuns(bridge));
    }
    this.fillRuns(ground, L.runs.get("road")!, ROAD, 0.9);
    this.fillRuns(this.roofs, L.runs.get("bridge")!, 0x8a6a3a);

    // Trades take the buildings that suit them best (in a fixed order, so they stay put).
    const role = new Array<TradeKind | null>(n).fill(null);
    const hashes = bs.slice(0, n).map(lotHash);
    if (!t.rural) {
      const groups = [...profile.buildings].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      for (const g of groups) {
        const order = [...Array(n).keys()]
          .filter((i) => !role[i] && !bs[i]!.landmark && raster.building[i]!.length > 0)
          .map((i) => ({ i, s: buildingScore(g.kind, g.guild, bs[i]!, plan, hashes[i]!) }))
          .filter((o) => o.s > -1e8)
          .sort((a, b) => b.s - a.s);
        for (let k = 0; k < g.count && k < order.length; k++) role[order[k]!.i] = g.kind;
      }
    }

    // Buildings: ruins past today's population; landmarks; trades; homes coloured by ward and wealth.
    const ruins: number[] = [];
    for (let k = 0; k < nPeak; k++) {
      const b = bs[k]!;
      const cells = raster.building[k]!;
      if (!cells.length) continue;
      if (k >= n) {
        for (let q = 0; q < cells.length; q++) ruins.push(cells[q]!);
        continue;
      }
      if (inFort(b) || (fort && b.landmark)) continue; // the fortress / precinct stands here
      const same = (sx: number, sy: number) => cellAt(sx, sy) === k;
      const patch = plan.patches[b.patch]!;
      const h = hashes[k]!;
      const r = role[k];
      if (b.landmark) {
        this.drawLandmark(b, cells, patch.ward === "castle", realm.color, capital, near, pxPerTile, same);
        continue;
      }
      const outside = walled && !wallSet.has(b.patch);
      let color: number;
      if (r && TRADE_ROOF[r]) color = TRADE_ROOF[r]!;
      else if (r === "shop") color = ROOF.terracotta[2]!;
      else if (t.rural || outside || patch.ward === "slum") color = ROOF.thatch[Math.floor(h * 3)]!;
      else if (patch.ward === "patriciate") color = ROOF.slate[Math.floor(h * 3)]!;
      else if (patch.ward === "military") color = ROOF.slate[0]!;
      else if (patch.ward === "craft") color = ROOF.shingle[Math.floor(h * 3)]!;
      else color = h < 0.2 ? ROOF.shingle[1]! : ROOF.terracotta[Math.floor(h * 3)]!;
      this.drawBuilding(cells, color, near, pxPerTile, same, this.cached(L, `b${k}`, () => cells));
      if (!near) continue;
      const c = this.bbox(cells);
      // Signs of the trade, a cell or two big.
      if (r === "smithy") this.fillCells(this.roofs, [c.cx, c.cy], 0xff9a3c);
      if (r === "tavern") this.fillCells(this.roofs, [c.cx, c.cy], 0xe2b04a);
      if (r === "chapel" || r === "school") this.fillCells(this.roofs, [c.cx, c.cy - 1, c.cx - 1, c.cy, c.cx, c.cy, c.cx + 1, c.cy, c.cx, c.cy + 1], 0xe9e2cf);
      if (r === "tannery") this.fillCells(this.roofs, [c.x0, c.cy, c.x1, c.cy], 0x5f86a6);
      if (r === "pottery") this.fillCells(this.roofs, [c.cx, c.cy, c.cx + 1, c.cy], 0xb9573a);
      if (r === "dock") this.drawPier(b, c.cx, c.cy);
      if (!r && h > 0.85 && this.chimneys.length < 1200) this.chimneys.push((c.cx + 0.5) / SUB, (c.cy + 0.5) / SUB);
    }
    // Ruins: roofless walls.
    this.fillCells(this.roofs, ruins, 0x8d877c, 0.35);
    if (near && ruins.length) {
      this.outlineCells(this.roofs, ruins, (sx, sy) => {
        const v = cellAt(sx, sy);
        return v >= n && v < nPeak;
      }, 0x6d6860, lineW, 0.8);
    }

    if (t.rural) return;
    // Walls around the inner town, with towers at the corners and gatehouses on the main roads.
    // v0.7: a designed wall stands as drawn, gates where the design puts them.
    if (walled || (plan.wall && !fort)) {
      const ring = plan.wall ? plan.wall.pts : circumference(plan, wallSet);
      if (ring && ring.length >= 6) {
        const wall: number[] = [];
        for (let k = 0; k < ring.length; k += 2) {
          const j = (k + 2) % ring.length;
          wall.push(...lineCells(ring[k]!, ring[k + 1]!, ring[j]!, ring[j + 1]!, 2));
        }
        // Nothing of the wall stands on water: it stops at the river bank or the shore.
        this.fillCells(this.top, onDry(wall, dry), 0x6f7378);
        let towers: number[] = [];
        for (let k = 0; k < ring.length; k += 2) towers.push(...this.block(Math.floor(ring[k]! * SUB), Math.floor(ring[k + 1]! * SUB), 4));
        towers = onDry(towers, dry);
        this.fillCells(this.top, towers, 0x8b8f96);
        let gates: number[] = [];
        const gatePts = plan.wall ? plan.wall.gates.filter((g) => g * 2 + 1 < ring.length).map((g) => ({ x: ring[g * 2]!, y: ring[g * 2 + 1]! })) : this.gates(ring, plan);
        for (const g of gatePts) gates.push(...this.block(Math.floor(g.x * SUB), Math.floor(g.y * SUB), 5));
        gates = onDry(gates, dry);
        this.fillCells(this.top, gates, 0x585c62);
        if (near) {
          const solid = new Set<number>();
          for (const list of [towers, gates]) for (let q = 0; q < list.length; q += 2) solid.add(list[q]! * 65536 + list[q + 1]!);
          this.outlineCells(this.top, [...towers, ...gates], (sx, sy) => solid.has(sx * 65536 + sy), INK, lineW, 0.6);
        }
      }
    }
    if (fort) {
      this.drawFort(fort, fcx, fcy, fortR, realm.color, capital, near, lineW);
      return;
    }
    if (!near) return;
    // Stalls in rows on the square, around a well.
    const sq = plan.patches[plan.plaza]!;
    const shops = profile.buildings.filter((b) => b.kind === "shop").reduce((a, b) => a + b.count, 0);
    const stalls = Math.min(12, Math.ceil(shops / 2) + (has("market") ? 4 : 0));
    const red: number[] = [], white: number[] = [];
    const scx = Math.floor(sq.x * SUB), scy = Math.floor(sq.y * SUB);
    let put = 0;
    for (let k = 0; put < stalls && k < 80; k++) {
      const a = k * 2.399963;
      const rr = Math.sqrt(k + 1) * 2.2;
      const sx = scx + Math.round(Math.cos(a) * rr), sy = scy + Math.round(Math.sin(a) * rr);
      if (!pointInConvex(sq.poly, (sx + 0.5) / SUB, (sy + 0.5) / SUB) || !pointInConvex(sq.poly, (sx + 1.5) / SUB, (sy + 0.5) / SUB)) continue;
      if (Math.abs(sx - scx) < 2 && Math.abs(sy - scy) < 2) continue;
      (put % 2 ? red : white).push(sx, sy, sx + 1, sy);
      put++;
    }
    this.fillCells(this.roofs, red, 0xc8443a);
    this.fillCells(this.roofs, white, 0xefe6d2);
    this.fillCells(this.roofs, [scx, scy], 0x5f86a6);
    if (capital && !bs.some((b) => b.landmark)) this.drawBanner(scx, scy - 1, realm.color);
  }

  /**
   * v0.8: the town from its 1 m tile town, shrunk to one image (built in a worker; until it comes, and for towns
   * too big to build whole, the plan drawing stands). Rebuilt when the population moves a step (8%); the old image
   * shows meanwhile. Returns false when there is nothing to show yet.
   */
  private drawTileTown(t: Town, L: Layout, kind: "castle" | "temple" | "city" | undefined, seed: number, fort: "castle" | "temple" | null, walls: boolean, pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null): boolean {
    const pop = Math.max(20, Math.round(Math.exp(Math.round(Math.log(Math.max(20, t.pop)) / POP_STEP) * POP_STEP)));
    const key = `${this.layoutKey(t)}:${pop}`;
    const im = this.tileImgs.get(t.id);
    if (im?.key !== key && !this.tileJobs.has(key)) {
      const mx = view ? (view.x0 + view.x1) / 2 : t.x, my = view ? (view.y0 + view.y1) / 2 : t.y;
      this.tileJobs.want(key, (t.x - mx) ** 2 + (t.y - my) ** 2, () => this.tileJob(t, L, key, pop, kind, seed, fort, walls));
    }
    if (!im) return false;
    im.sprite.visible = true;
    im.used = this.redraws;
    const w = Math.max(0.03, 1.4 / pxPerTile);
    const p = im.lights;
    for (let q = 0; q < p.length; q += 2) this.lights.rect(p[q]! - w / 2, p[q + 1]! - w / 2, w, w);
    if (p.length) this.lights.fill({ color: WINDOW, alpha: 0.85 });
    return true;
  }

  /** The worker's job for a town: its plan, inputs as the plan drawing has them, and its water. */
  private tileJob(t: Town, L: Layout, id: string, pop: number, kind: "castle" | "temple" | "city" | undefined, seed: number, fort: "castle" | "temple" | null, walls: boolean): TownJob {
    const { plan } = L;
    const profile = townProfile(pop, seed, kind, L.site);
    const shown = Math.floor(Math.min(plan.buildings.length, roofsOf(profile)) * (fort === "castle" ? 0.4 : fort === "temple" ? 0.55 : 1));
    let wall: number[] | null = null;
    if (plan.wall && plan.wall.pts.length >= 6 && !fort) wall = plan.wall.pts.slice();
    else if (!t.rural && !fort && (walls || profile.tier >= WALLED_TIER)) {
      const set = new Set<number>([plan.plaza]);
      for (let k = 0; k < Math.floor(shown * 0.6); k++) set.add(plan.buildings[k]!.patch);
      wall = circumference(plan, set);
    }
    // Water round the town on the map's own subcells (the tile town reaches a few tiles out).
    const R = 8;
    const x0 = Math.floor((t.x - R) * SUB), y0 = Math.floor((t.y - R) * SUB), w = 2 * R * SUB, h = 2 * R * SUB;
    const bits = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.grid.isWaterSub(x0 + i, y0 + j)) bits[j * w + i] = 1;
    // A hamlet lies along one road (to its nearest neighbour and on through): its other ways are field tracks.
    const hplan = t.rural ? { ...plan, roads: plan.roads.filter((r) => r.road <= 1 && !r.minor) } : plan;
    return { id, input: { plan: hplan, shown, population: pop, seed, wall, profile: t.rural ? undefined : profile }, water: { x0, y0, w, h, sub: SUB, bits }, rivers: this.riverTiles(t.x, t.y, R), maxPx: 2048, land: landColour(this.state.world, this.tiles, t.x, t.y) };
  }

  /** Map tiles within `R` of a point that hold a river, a lake or the sea (1 = wet). */
  private riverTiles(x: number, y: number, R: number): TownJob["rivers"] {
    const x0 = Math.floor(x) - R, y0 = Math.floor(y) - R, w = 2 * R + 1, h = 2 * R + 1;
    const bits = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.grid.isRiverTile(x0 + i, y0 + j) || this.grid.isWaterTile(x0 + i, y0 + j)) bits[j * w + i] = 1;
    return { x0, y0, w, h, bits };
  }

  /** A tile town came back from the worker: its image replaces the town's last one. */
  private tileDone(r: TownJobResult): void {
    if (!r.ok) return;
    const id = Number(r.id.split(":")[1]);
    const { image: im } = r;
    const cv = document.createElement("canvas");
    cv.width = im.w;
    cv.height = im.h;
    cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(im.data), im.w, im.h), 0, 0);
    const tex = new Texture({ source: new CanvasSource({ resource: cv, autoGenerateMipmaps: true, scaleMode: "linear" }) });
    const sprite = new Sprite(tex);
    sprite.position.set(r.cx + im.x0 / r.k, r.cy + im.y0 / r.k);
    sprite.scale.set(im.f / r.k);
    sprite.visible = false;
    const lights = new Float32Array(r.lights.length);
    for (let q = 0; q < lights.length; q += 2) {
      lights[q] = r.cx + r.lights[q]! / r.k;
      lights[q + 1] = r.cy + r.lights[q + 1]! / r.k;
    }
    const old = this.tileImgs.get(id);
    if (old) old.sprite.destroy({ texture: true, textureSource: true });
    this.tileLayer.addChild(sprite);
    this.tileImgs.set(id, { key: r.id, sprite, lights, used: this.redraws });
    this.signature = "";
  }

  /** Drop the images drawn longest ago beyond the cache size. */
  private evictTiles(): void {
    if (this.tileImgs.size <= TILE_CACHE) return;
    const old = [...this.tileImgs].sort((a, b) => a[1].used - b[1].used);
    for (let k = 0; k < old.length - TILE_CACHE; k++) {
      const [id, im] = old[k]!;
      if (im.used === this.redraws) break;
      im.sprite.destroy({ texture: true, textureSource: true });
      this.tileImgs.delete(id);
    }
  }

  /**
   * v0.4: a castle holding is a fortress — curtain wall with corner and side towers, a gatehouse on the
   * south, a bailey with stables and barracks, a moat where the ground is dry, the keep in the middle with
   * its banner. A temple holding is a walled precinct: a cross-shaped church, a cloister and gardens.
   * Square and axis-aligned on the subcell grid, like everything else drawn on it.
   */
  private drawFort(kind: "castle" | "temple", cx: number, cy: number, R: number, banner: number, capital: boolean, near: boolean, lineW: number): void {
    const dry = (sx: number, sy: number) => !this.grid.isWaterSub(sx, sy);
    const ring = (r0: number, r1: number) => {
      const out: number[] = [];
      for (let dy = -r1; dy <= r1; dy++) for (let dx = -r1; dx <= r1; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d >= r0 && d <= r1 && dry(cx + dx, cy + dy)) out.push(cx + dx, cy + dy);
      }
      return out;
    };
    const rect = (x0: number, y0: number, w: number, h: number) => {
      const out: number[] = [];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (dry(x, y)) out.push(x, y);
      return out;
    };
    const solidOutline = (g: Graphics, cells: number[], alpha = 0.7) => {
      if (!near) return;
      const set = new Set<number>();
      for (let q = 0; q < cells.length; q += 2) set.add(cells[q]! * 65536 + cells[q + 1]!);
      this.outlineCells(g, cells, (sx, sy) => set.has(sx * 65536 + sy), INK, lineW, alpha);
    };
    if (kind === "castle") {
      // Moat (dry ground only), then the bailey, the curtain wall, towers and gatehouse.
      if (R >= 9) this.fillCells(this.ground, ring(R + 2, R + 3), 0x5e7f96, 0.9);
      this.fillCells(this.ground, ring(0, R - 1), 0xb7aa86);
      const wall = ring(R - 1, R);
      this.fillCells(this.top, wall, 0x8f8a80);
      let towers: number[] = [];
      const t = 2;
      for (const [x, y] of [[-R, -R], [R, -R], [-R, R], [R, R], [0, -R], [-R, 0], [R, 0]]) towers.push(...this.block(cx + x!, cy + y!, t * 2 + 1));
      towers = onDry(towers, dry);
      this.fillCells(this.top, towers, 0x7f7a71);
      const gate = onDry([...this.block(cx - 3, cy + R, 3), ...this.block(cx + 3, cy + R, 3)], dry);
      this.fillCells(this.top, gate, 0x6c675f);
      this.fillCells(this.top, rect(cx - 1, cy + R - 1, 3, 2), 0x4a3c2c); // the gate
      // Bailey buildings along the inner wall: stables, barracks, the hall.
      const inner = R - 3;
      this.fillCells(this.roofs, rect(cx - inner, cy - inner, Math.max(3, inner), 3), 0x8a5a3a);
      this.fillCells(this.roofs, rect(cx + 2, cy - inner, Math.max(3, inner - 2), 3), 0x7b5233);
      this.fillCells(this.roofs, rect(cx - inner, cy + 2, 3, Math.max(3, inner - 3)), 0x8a5a3a);
      // The keep: a square tower with a courtyard and its own corner turrets.
      const k = Math.max(3, Math.round(R * 0.38));
      this.fillCells(this.top, this.block(cx, cy - 1, 2 * k - 1), 0x7d786f);
      this.fillCells(this.top, this.block(cx, cy - 1, Math.max(1, 2 * k - 5)), 0xa59f93);
      const turrets: number[] = [];
      for (const [x, y] of [[-k, -k], [k, -k], [-k, k], [k, k]]) turrets.push(...this.block(cx + x!, cy - 1 + y!, 3));
      this.fillCells(this.top, turrets, 0x6f6a62);
      solidOutline(this.top, [...wall, ...towers, ...gate]);
      solidOutline(this.top, [...this.block(cx, cy - 1, 2 * k - 1), ...turrets]);
      if (capital || near) this.drawBanner(cx, cy - k - 2, banner);
    } else {
      // Precinct wall, gardens, cloister and church.
      this.fillCells(this.ground, ring(0, R - 1), 0x9fae74);
      const wall = ring(R, R);
      this.fillCells(this.top, wall, 0xa79f90);
      // Garden beds in rows.
      const beds: number[] = [];
      for (let y = cy + 2; y < cy + R - 1; y += 2) for (let x = cx - R + 2; x < cx - 1; x++) if (dry(x, y)) beds.push(x, y);
      this.fillCells(this.ground, beds, 0x6f8f4a);
      // Cloister: a square walk round an open garth.
      const c = Math.max(3, Math.round(R * 0.32));
      const shift = Math.max(c + 1, R - c - 2); // the south-east corner, inside the precinct wall
      const cl = ring(c - 1, c).map((v) => v + shift);
      this.fillCells(this.roofs, cl, 0x8c4b3a);
      // The church: a long nave east–west with a transept, crossing tower, stone roof.
      const L = Math.max(7, Math.round(R * 1.3)), w = Math.max(2, Math.round(R * 0.28));
      const nave = rect(cx - Math.floor(L / 2), cy - Math.floor(R / 2) - Math.floor(w / 2), L, w);
      const tran = rect(cx + Math.floor(L / 6) - Math.floor(w / 2), cy - Math.floor(R / 2) - Math.floor(L / 3), w, Math.round(L * 0.66));
      this.fillCells(this.roofs, [...nave, ...tran], 0x707884);
      this.fillCells(this.top, this.block(cx + Math.floor(L / 6), cy - Math.floor(R / 2), w + 1), 0x5e6570);
      solidOutline(this.roofs, [...nave, ...tran], 0.8);
      solidOutline(this.top, wall, 0.5);
      if (capital) this.drawBanner(cx - Math.floor(L / 2), cy - Math.floor(R / 2) - w, banner);
    }
  }

  /** A banner on a pole, standing on a subcell. */
  private drawBanner(sx: number, sy: number, color: number): void {
    const pole: number[] = [];
    for (let k = 0; k < 7; k++) pole.push(sx, sy - k);
    this.fillCells(this.top, pole, INK);
    this.fillCells(this.top, this.block(sx + 2, sy - 5, 3, 2), color);
  }

  /** A farmland ward as 2-4 strip fields with hedges between them. */
  private fieldsOf(poly: number[], seed: number): number[][] {
    let cx = 0, cy = 0;
    for (let k = 0; k < poly.length; k += 2) {
      cx += poly[k]!;
      cy += poly[k + 1]!;
    }
    cx /= poly.length / 2;
    cy /= poly.length / 2;
    const shrink = (p: number[], f: number) => {
      let x = 0, y = 0;
      for (let k = 0; k < p.length; k += 2) {
        x += p[k]!;
        y += p[k + 1]!;
      }
      x /= p.length / 2;
      y /= p.length / 2;
      return p.map((v, k) => (k % 2 ? y + (v - y) * f : x + (v - x) * f));
    };
    // Cut across the longest side into strips.
    const whole = shrink(poly, 0.9);
    const le = longestEdge(whole);
    const j = (le.i + 2) % whole.length;
    const ex = (whole[j]! - whole[le.i]!) / le.len, ey = (whole[j + 1]! - whole[le.i + 1]!) / le.len;
    const strips = 2 + (seed % 3);
    let rest = whole;
    const out: number[][] = [];
    for (let k = 1; k < strips; k++) {
      const t = (k / strips - 0.5) * le.len;
      const [a, b] = splitConvex(rest, cx + ex * t, cy + ey * t, -ey, ex);
      if (a.length >= 6) out.push(a);
      rest = b;
      if (rest.length < 6) break;
    }
    if (rest.length >= 6) out.push(rest);
    return out.map((f) => shrink(f, 0.9));
  }

  /** Points where the main roads pass through the wall. */
  private gates(ring: number[], plan: TownPlan): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = [];
    for (const rd of plan.roads) {
      const pts = [...rd.pts, rd.out.x, rd.out.y];
      for (let a = 0; a + 3 < pts.length; a += 2) {
        for (let k = 0; k < ring.length; k += 2) {
          const j = (k + 2) % ring.length;
          const hit = segHit(pts[a]!, pts[a + 1]!, pts[a + 2]!, pts[a + 3]!, ring[k]!, ring[k + 1]!, ring[j]!, ring[j + 1]!);
          if (hit) out.push(hit);
        }
      }
    }
    return out;
  }

  /** The lord's keep (stone, courtyard, corner towers, banner) or a cathedral (nave and cross), on cells. */
  private drawLandmark(b: Building, cells: ArrayLike<number>, castle: boolean, banner: number, capital: boolean, near: boolean, pxPerTile: number, same: (sx: number, sy: number) => boolean): void {
    if (near) this.fillCells(this.ground, cells, 0x000000, 0.25, 1);
    const c = this.bbox(cells);
    if (castle) {
      this.fillCells(this.roofs, cells, 0x9a958c);
      const court = b.poly.map((v, i) => (i % 2 ? b.y + (v - b.y) * 0.55 : b.x + (v - b.x) * 0.55));
      this.fillCells(this.roofs, polyCells(court, same), 0xc9bd9c);
      this.fillCells(this.roofs, this.block(c.cx, c.cy, 3), 0x7d786f);
      const towers: number[] = [];
      for (let k = 0; k < b.poly.length; k += 2) towers.push(...this.block(Math.floor(b.poly[k]! * SUB), Math.floor(b.poly[k + 1]! * SUB), 3));
      this.fillCells(this.roofs, towers, 0x8b867c);
      if (near) {
        this.outlineCells(this.roofs, cells, same, INK, Math.max(0.006, 1 / pxPerTile));
        const solid = new Set<number>();
        for (let q = 0; q < towers.length; q += 2) solid.add(towers[q]! * 65536 + towers[q + 1]!);
        this.outlineCells(this.roofs, towers, (sx, sy) => solid.has(sx * 65536 + sy), INK, Math.max(0.004, 0.7 / pxPerTile), 0.6);
      }
      if (capital || near) this.drawBanner(c.cx, c.cy - 2, banner);
    } else {
      this.fillCells(this.roofs, cells, 0x707884);
      if (near) this.outlineCells(this.roofs, cells, same, INK, Math.max(0.006, 1 / pxPerTile));
      const cross: number[] = [];
      for (let k = -3; k <= 3; k++) cross.push(c.cx, c.cy + k);
      for (let k = -2; k <= 2; k++) cross.push(c.cx + k, c.cy - 1);
      this.fillCells(this.roofs, cross, 0xe9e2cf);
    }
  }

  /** A wooden pier from a waterside building out over the water (cells), with a boat. */
  private drawPier(b: Building, cx: number, cy: number): void {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (!this.grid.isWaterAt(b.x + Math.cos(a) * 0.16 * S, b.y + Math.sin(a) * 0.16 * S)) continue;
      const dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a));
      const pier: number[] = [];
      for (let q = 1; q <= 6; q++) pier.push(cx + dx * q, cy + dy * q);
      this.fillCells(this.roofs, pier, 0x8a6a3a);
      this.fillCells(this.roofs, [cx + dx * 5 - dy, cy + dy * 5 + dx, cx + dx * 4 - dy, cy + dy * 4 + dx], 0x5b3f28);
      return;
    }
  }

  /** Windmill (a square tower of cells with four sails) or water mill (house and wheel). */
  private drawMill(sx: number, sy: number, water: boolean, near: boolean): void {
    if (water) {
      this.fillCells(this.roofs, this.block(sx, sy, 3, 2), 0xa64c34);
      this.fillCells(this.roofs, [sx + 2, sy, sx + 2, sy + 1], 0x5b3f28);
      return;
    }
    this.fillCells(this.roofs, this.block(sx, sy, 2), 0xb5683f);
    if (!near) return;
    const sails: number[] = [];
    for (let k = 1; k <= 3; k++) sails.push(sx - k, sy - k, sx + k, sy - k, sx - k, sy + k, sx + k, sy + k);
    this.fillCells(this.roofs, sails, 0xefe2c4);
  }

  /** Every drawable settlement of a county: its founded holdings, or a seat hamlet while rural. */
  private townsOf(c: number): Town[] {
    const { state } = this;
    let county = state.counties[c]!;
    // v0.7: a town's outer cells are drawn with its seat; the seat's town counts the people of all its cells.
    if (state.sprawl) {
      if (urbanSeat(state, c) >= 0) return [];
      const all = townPeople(state, c);
      if (all.population !== county.population) county = { ...county, population: all.population, peak: all.peak };
    }
    const built = county.holdings.filter((h) => h.daysLeft <= 0);
    // Men away at war keep their homes (v0.4): draw the town as if they were in.
    const away = leviesAway(state).get(c) ?? 0;
    const pops = townPopulations(away ? { ...county, population: county.population + away } : county);
    const ratio = county.population + away > 0 ? Math.max(1, county.peak / (county.population + away)) : 1;
    if (!built.length) {
      // v0.5: only worked land has farmsteads; claimed wild land is empty.
      if (!county.worked) return [];
      const s = this.seat(c);
      return [{ id: RURAL_ID + c, county: c, cell: state.geo.counties[c]!.seat, name: state.geo.counties[c]!.name, ...s, principal: true, rural: true, pop: pops[0]!, peak: pops[0]! * ratio }];
    }
    return built.map((h, k) => {
      // v0.7: a designed town stands where its design puts the centre.
      const des = k === 0 ? this.designs.get(h.cell)?.d : undefined;
      const at = des ? { x: des.centre[0], y: des.centre[1] } : this.origin(h);
      const pv = k === 0 ? this.preview.get(h.cell) : undefined;
      const pop = pv ?? pops[k]!;
      return { id: h.id, county: c, cell: h.cell, name: des?.name ?? h.name, ...at, principal: k === 0, rural: false, pop, peak: pv ?? pops[k]! * ratio, holding: h.kind };
    });
  }

  redrawSettlements(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null = null): void {
    const { state } = this;
    const lod = pxPerTile < LOD1 ? 0 : pxPerTile < LOD2 ? 1 : 2;
    // A numeric fingerprint of what is drawn (v0.6: a 33k-casilla string every 15 frames was a stall).
    // Up close only the casillas around the view count: a town growing far away needs no redraw.
    // Drawn around the view with a margin wider than the view may move before the next redraw.
    const cell = lod === 2 ? 40 : lod === 1 ? 120 : 200;
    const m = Math.max(20, cell * 0.6);
    const pad = view ? { x0: view.x0 - m, y0: view.y0 - m, x1: view.x1 + m, y1: view.y1 + m } : null;
    const geo = state.geo.counties;
    let h = Math.imul(lod + 1, 0x9e3779b1);
    const mix = (v: number) => {
      h = Math.imul(h ^ (v | 0), 0x85ebca6b);
      h ^= h >>> 13;
    };
    for (let c = 0; c < state.countyOwner.length; c++) {
      const county = state.counties[c]!;
      if (pad) {
        const g = geo[c]!;
        if (g.x < pad.x0 - 12 || g.x > pad.x1 + 12 || g.y < pad.y0 - 12 || g.y > pad.y1 + 12) continue;
      }
      const owner = state.countyOwner[c]!;
      for (const hd of county.holdings) mix(hd.id);
      if (!owner) continue;
      // Redraw when a town gains or loses a roof (one roof ≈ PEOPLE_PER_ROOF people) or changes.
      mix(c);
      mix(owner);
      mix(Math.round(county.population / PEOPLE_PER_ROOF));
      mix(Math.round(county.peak / PEOPLE_PER_ROOF));
      mix(county.kind.charCodeAt(0));
      for (const hd of county.holdings) {
        mix((hd.districts?.length ?? 0) + (hd.level ?? 1));
        mix(hd.daysLeft > 0 ? 98 : hd.kind.charCodeAt(0));
      }
    }
    let sig = `${lod}|${h}|z${Math.round(Math.log2(pxPerTile) * 3)}`;
    // Mid and near detail depend on what is on screen: rebuild when the view moves a lot.
    if (view) {
      sig += `v${Math.round(view.x0 / cell)},${Math.round(view.y0 / cell)}`;
    }
    if (sig === this.signature) {
      this.scaleNames(pxPerTile);
      return;
    }
    this.signature = sig;
    this.planBudget = PLANS_PER_REDRAW;
    this.plansPending = false;
    this.ground.clear();
    this.roofs.clear();
    this.top.clear();
    this.chimneys = [];
    this.lights.clear();
    this.redraws++;
    for (const im of this.tileImgs.values()) im.sprite.visible = false;
    this.tileJobs.clear();
    const live = new Set<number>();
    // v0.6: plans are built a few per redraw — the towns nearest the middle of the view get them first
    // (in index order, the town you zoomed onto could wait for dozens of others off screen).
    let order: number[];
    if (pad && view) {
      const mx = (view.x0 + view.x1) / 2, my = (view.y0 + view.y1) / 2;
      order = [];
      for (let c = 0; c < state.countyOwner.length; c++) {
        const g = geo[c]!;
        if (state.countyOwner[c] && g.x >= pad.x0 - 12 && g.x <= pad.x1 + 12 && g.y >= pad.y0 - 12 && g.y <= pad.y1 + 12) order.push(c);
      }
      const d = (c: number) => (geo[c]!.x - mx) ** 2 + (geo[c]!.y - my) ** 2;
      order.sort((a, b) => d(a) - d(b));
    } else {
      order = [];
      for (let c = 0; c < state.countyOwner.length; c++) order.push(c);
    }
    for (const c of order) {
      const owner = state.countyOwner[c]!;
      const county = state.counties[c]!;
      if (!owner) continue;
      for (const h of county.holdings) if (h.daysLeft > 0) this.drawSite(h, lod, pxPerTile);
      for (const t of this.townsOf(c)) {
        this.drawTown(t, lod, pxPerTile, pad);
        if (t.rural) continue;
        const tier = settlementTier(t.pop);
        const capital = t.principal && state.realms[owner]!.capital === c;
        if ((lod === 2 && (tier >= 1 || capital)) || (lod === 1 && (tier >= 5 || capital))) {
          live.add(t.id);
          let label = this.nameTexts.get(t.id);
          if (!label) {
            label = new Text({ text: "", style: nameStyle, resolution: 2 });
            label.anchor.set(0.5, 0);
            this.names.addChild(label);
            this.nameTexts.set(t.id, label);
          }
          const text = tier >= 4 ? `${t.name} · ${formatCount(t.pop)}` : t.name;
          if (label.text !== text) label.text = text;
          label.position.set(t.x, t.y + 0.55 * S);
          label.visible = true;
        }
      }
    }
    for (const [id, t] of this.nameTexts) if (!live.has(id)) t.visible = false;
    this.scaleNames(pxPerTile);
    if (this.plansPending) this.signature = ""; // more plans to build: redraw again soon
    this.tileJobs.pump();
    this.evictTiles();
  }

  /** A settlement under construction: a staked plot with scaffolding. */
  private drawSite(h: Holding, lod: number, pxPerTile: number): void {
    const o = this.origin(h);
    const g = this.ground;
    const progress = 1 - h.daysLeft / 150;
    if (lod === 0) {
      g.circle(o.x, o.y, Math.max(0.8, 3 / pxPerTile)).stroke({ width: 1 / pxPerTile, color: INK, alpha: 0.7 });
      return;
    }
    g.rect(o.x - 0.7 * S, o.y - 0.5 * S, 1.4 * S, S).fill({ color: 0xc9b48c, alpha: 0.85 }).stroke({ width: Math.max(0.04 * S, 1 / pxPerTile), color: 0x6b5a3e });
    g.rect(o.x - 0.7 * S, o.y + 0.6 * S, 1.4 * S * progress, 0.15 * S).fill(0xe2b04a);
    for (const dx of [-0.45, 0, 0.45]) g.moveTo(o.x + dx * S, o.y - 0.45 * S).lineTo(o.x + dx * S, o.y + 0.4 * S);
    g.moveTo(o.x - 0.6 * S, o.y - 0.1 * S).lineTo(o.x + 0.6 * S, o.y - 0.1 * S).stroke({ width: Math.max(0.05 * S, 1.2 / pxPerTile), color: 0x6b5a3e });
  }

  scaleNames(pxPerTile: number): void {
    for (const t of this.nameTexts.values()) if (t.visible) t.scale.set(12 / 26 / pxPerTile);
  }

  /** Per frame: chimney smoke drifting up and fading (near zoom only). */
  animate(now: number, pxPerTile: number): void {
    const g = this.smoke;
    g.clear();
    if (pxPerTile < LOD2 || !this.chimneys.length) return;
    const t = now / 1000;
    for (let i = 0; i < this.chimneys.length; i += 2) {
      const x = this.chimneys[i]!;
      const y = this.chimneys[i + 1]!;
      for (let k = 0; k < 3; k++) {
        const phase = (t * 0.35 + k / 3 + (i % 17) * 0.13) % 1;
        const rise = phase * 0.9;
        g.circle(x + (Math.sin(t * 0.8 + i + k) * 0.05 + phase * 0.12) * S, y - rise * S, (0.06 + phase * 0.12) * S).fill({ color: 0xeeeae2, alpha: 0.45 * (1 - phase) });
      }
    }
  }

  ghost(x: number, y: number, ok: boolean, spacing: number, pxPerTile: number): void {
    const g = this.ghostG;
    const col = ok ? 0x86b46c : 0xd0573f;
    g.clear();
    g.circle(x, y, spacing).fill({ color: col, alpha: 0.08 }).stroke({ width: 2 / pxPerTile, color: col, alpha: 0.8 });
    g.circle(x, y, Math.max(0.6, 7 / pxPerTile)).fill({ color: col, alpha: 0.9 }).stroke({ width: 1.5 / pxPerTile, color: INK });
  }

  clearGhost(): void {
    this.ghostG.clear();
  }

  pulse(county: number, ok: boolean, now: number, pxPerTile: number): void {
    const seat = this.state.geo.counties[county]?.seat;
    if (seat === undefined) return;
    this.feedback.clear();
    this.feedback
      .circle(this.state.world.cx[seat]!, this.state.world.cy[seat]!, 16 / pxPerTile)
      .stroke({ width: 3 / pxPerTile, color: ok ? 0xf5c84c : 0xe0453a, alpha: 0.95 });
    this.feedback.alpha = 1;
    this.pulseUntil = now + 500;
  }

  tick(now: number): void {
    if (this.pulseUntil === 0) return;
    const left = this.pulseUntil - now;
    if (left <= 0) {
      this.feedback.clear();
      this.pulseUntil = 0;
    } else {
      this.feedback.alpha = Math.min(1, left / 250);
    }
  }
}

/** Intersection of segments ab and cd, if any. */
function segHit(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): { x: number; y: number } | null {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: ax + rx * t, y: ay + ry * t } : null;
}
