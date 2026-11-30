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
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { circumference, longestEdge, pointInConvex, planTown, splitConvex, type Building, type TownPlan } from "./townPlan";
import { PEOPLE_PER_ROOF, WALLED_TIER, roofsOf, townPopulations, townProfile, townSite, settlementTier, type Guild, type TownSite, type TradeKind } from "../sim/game/towns";
import type { GameState, Holding } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";
import type { RiverLine } from "./mapDecor";

export { settlementTier, tierName } from "../sim/game/towns";

const INK = 0x2a1f14;
const ROAD = 0xb59a6c;
const STREETS = 0xcdbb92;
const PAVING = 0xdccda6;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55, 0xa89a5a];
const LOD1 = 1.4;
/** v0.2: one knob for every town footprint (wards, lots, streets). */
export const TOWN_SCALE = 0.5;
const LOD2 = 4 / TOWN_SCALE;
const S = TOWN_SCALE;
/** Town plans generated per redraw at most; the rest show as outlines until their turn. */
const PLANS_PER_REDRAW = 6;
/** Bucket size (tiles) of the river-segment grid. */
const RIVER_BUCKET = 6;
/** Synthetic ids for rural hamlets (no holding: they gather at the county seat). */
const RURAL_ID = 1_000_000;

/** A stable 0..1 per building. */
const lotHash = (b: { x: number; y: number }) => {
  let h = (Math.floor(b.x * 977) * 73856093) ^ (Math.floor(b.y * 613) * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

interface Layout {
  plan: TownPlan;
  site: TownSite;
}

/** One drawable settlement: a founded holding, or a rural county's seat hamlet. */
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
  private roofs = new Graphics(); // buildings
  private top = new Graphics(); // walls, towers and banners
  private smoke = new Graphics();
  private names = new Container();
  private nameTexts = new Map<number, Text>();
  private layouts = new Map<string, Layout>();
  private chimneys: number[] = []; // x, y pairs of smoking houses on screen
  readonly feedback = new Graphics();
  /** Placement ghost: where a new settlement would stand and its spacing ring. */
  private ghostG = new Graphics();
  private signature = "";
  private pulseUntil = 0;
  /** New town plans allowed this redraw (generation is spread over frames to avoid a hitch). */
  private planBudget = 0;
  private plansPending = false;
  /** River segments bucketed on a coarse grid: x0,y0,x1,y1,halfWidth per segment. */
  private riverGrid = new Map<number, number[]>();

  constructor(private state: GameState, private tiles: WorldTiles, rivers: readonly RiverLine[] = []) {
    for (const r of rivers) {
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const seg = [r.pts[i]!, r.pts[i + 1]!, r.pts[i + 2]!, r.pts[i + 3]!, r.width / 2];
        const bx0 = Math.floor(Math.min(seg[0]!, seg[2]!) / RIVER_BUCKET) - 1;
        const bx1 = Math.floor(Math.max(seg[0]!, seg[2]!) / RIVER_BUCKET) + 1;
        const by0 = Math.floor(Math.min(seg[1]!, seg[3]!) / RIVER_BUCKET) - 1;
        const by1 = Math.floor(Math.max(seg[1]!, seg[3]!) / RIVER_BUCKET) + 1;
        for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
          const k = bx * 65536 + by;
          const list = this.riverGrid.get(k);
          if (list) list.push(...seg);
          else this.riverGrid.set(k, [...seg]);
        }
      }
    }
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.ground, this.roofs, this.top, this.smoke, this.names, this.ghostG);
  }

  /** Distance from a point to the nearest drawn river bank (negative inside the river). */
  private riverClearance(x: number, y: number): number {
    const list = this.riverGrid.get(Math.floor(x / RIVER_BUCKET) * 65536 + Math.floor(y / RIVER_BUCKET));
    if (!list) return Infinity;
    let best = Infinity;
    for (let i = 0; i < list.length; i += 5) {
      const ax = list[i]!, ay = list[i + 1]!, bx = list[i + 2]!, by = list[i + 3]!;
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - ax - t * dx, y - ay - t * dy) - list[i + 4]!;
      if (d < best) best = d;
    }
    return best;
  }

  /** Dry ground for a house: not sea or lake, and clear of the drawn rivers. */
  private isDry(x: number, y: number): boolean {
    return this.isLand(x, y) && this.riverClearance(x, y) > 0.06;
  }

  private isLand(x: number, y: number): boolean {
    const W = this.state.world.width;
    const H = this.state.world.height;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
    return !this.state.world.water[this.tiles.cell[ty * W + tx]!];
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
    const key = `${t.id}:${seat ?? ""}`;
    const cached = this.layouts.get(key);
    if (cached) return cached;
    // Roads head for the neighbouring counties' seats: geography, so the plan never shifts.
    const roads = this.state.geo.counties[t.county]!.neighbors.map((nb) => {
      const t2 = this.seat(nb);
      return { a: Math.atan2(t2.y - t.y, t2.x - t.x), len: Math.hypot(t2.x - t.x, t2.y - t.y) };
    }).sort((p, q) => p.len - q.len);
    // Houses keep out of rivers; main roads may cross them on bridges.
    const plan = planTown({ seed: t.id * 31 + 7, x: t.x, y: t.y, roads, isLand: (x, y) => this.isDry(x, y), isCrossable: (x, y) => this.isLand(x, y), scale: S, seat, rural: t.rural });
    const layout = { plan, site: townSite(this.state, t.cell) };
    this.layouts.set(key, layout);
    return layout;
  }

  /** A drawn river within ~1 tile of a point (fields in dry lands follow the rivers). */
  private nearRiver(x: number, y: number): boolean {
    return this.riverClearance(x, y) < 1;
  }

  /** One building, top-down: shadow, roof, outline and ridge. */
  private drawBuilding(b: Building, color: number, near: boolean, pxPerTile: number): void {
    if (near) this.ground.poly(b.poly.map((v, i) => v + (i % 2 ? 0.035 : 0.025) * S)).fill({ color: 0x000000, alpha: 0.22 });
    this.roofs.poly(b.poly).fill(color);
    if (!near) return;
    this.roofs.poly(b.poly).stroke({ width: Math.max(0.006, 0.7 / pxPerTile), color: INK, alpha: 0.75, join: "miter" });
    // Ridge: the roof's spine along its longest side, the far half a shade darker.
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < b.poly.length; k += 2) {
      const t = (b.poly[k]! - b.x) * c + (b.poly[k + 1]! - b.y) * s;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    const inset = (hi - lo) * 0.12;
    this.roofs
      .moveTo(b.x + c * (lo + inset), b.y + s * (lo + inset))
      .lineTo(b.x + c * (hi - inset), b.y + s * (hi - inset))
      .stroke({ width: Math.max(0.005, 0.6 / pxPerTile), color: shade(color, 0.65), alpha: 0.9 });
  }

  private drawTown(t: Town, lod: number, pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null): void {
    const { state } = this;
    const county = state.counties[t.county]!;
    const realm = state.realms[state.countyOwner[t.county]!]!;
    const capital = realm.capital === t.county && t.principal && !t.rural;
    const seed = t.id * 13 + 5;
    const kind = t.rural ? undefined : county.kind;
    const has = (b: string) => county.buildings.includes(b as never);
    const ground = this.ground;
    const noPlanYet = lod > 0 && !this.layouts.has(`${t.id}:${this.seatOf(t) ?? ""}`) && this.planBudget <= 0;
    if (noPlanYet) this.plansPending = true;
    if (lod === 0 || noPlanYet) {
      if (t.rural) return; // farmsteads don't show from afar
      // Far view: an outline sized like the built-up area, no plan needed.
      const radius = Math.max(0.6 * S, Math.sqrt(roofsOf(townProfile(t.pop, seed, kind))) * 0.2 * S);
      ground.circle(t.x, t.y, radius).fill({ color: URBAN, alpha: 0.8 }).stroke({ width: 0.8 / pxPerTile, color: INK, alpha: 0.5 });
      if (capital) ground.circle(t.x, t.y, Math.max(radius * 1.3, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }
    if (view && (t.x + 12 < view.x0 || t.x - 12 > view.x1 || t.y + 12 < view.y0 || t.y - 12 > view.y1)) return;
    const near = lod === 2;
    if (!this.layouts.has(`${t.id}:${this.seatOf(t) ?? ""}`)) this.planBudget--;
    const { plan, site } = this.layout(t);
    const profile = townProfile(t.pop, seed, kind, site);
    const tier = profile.tier;
    const bs = plan.buildings;
    const n = Math.min(bs.length, roofsOf(profile));
    const nPeak = Math.min(bs.length, Math.max(n, roofsOf(townProfile(t.peak, seed, kind, site))));
    const built = new Set<number>();
    for (let k = 0; k < nPeak; k++) built.add(bs[k]!.patch);
    if (!t.rural) built.add(plan.plaza);
    const walled = !t.rural && (has("walls") || tier >= WALLED_TIER);
    const wallSet = new Set<number>([plan.plaza]);
    if (walled) for (let k = 0; k < Math.floor(n * 0.6); k++) wallSet.add(bs[k]!.patch);

    // Farmland by climate, in the wards beyond the town: temperate lands farmed from farmsteads,
    // dry lands only along the rivers (plus a few gardens), cold lands in a few small fields close by.
    const climate = site.climate;
    const lastOrder = Math.max(0, ...[...built].map((i) => plan.patches[i]!.order));
    const want = Math.round((has("farms") ? 2 : 1) * (t.rural ? 5 : 4 + tier * 3) * (climate === "cold" ? 0.6 : 1));
    let mills = t.rural ? 0 : profile.mills;
    let placed = 0;
    const farms = plan.patches
      .map((p, i) => ({ p, i }))
      .filter(({ p, i }) => !built.has(i) && !p.water && !p.edge && p.poly.length >= 6 && plan.patches[plan.plaza] !== p)
      .sort((a, b) => a.p.order - b.p.order);
    for (const { p, i } of farms) {
      if (placed >= want) break;
      if (climate === "cold" && p.order > lastOrder + 8) break;
      if (climate === "arid" && !this.nearRiver(p.x, p.y) && !(p.order <= lastOrder + 2 && placed < 2)) continue;
      const strips = this.fieldsOf(p.poly, i);
      if (!strips.length) continue;
      placed++;
      strips.forEach((field, k) => {
        ground.poly(field).fill({ color: FIELDS[(i * 7 + k * 3) % FIELDS.length]!, alpha: 0.8 });
        if (!near) return;
        // Furrows along the strip's long side.
        const le = longestEdge(field);
        const j2 = (le.i + 2) % field.length;
        const rot = Math.atan2(field[j2 + 1]! - field[le.i + 1]!, field[j2]! - field[le.i]!);
        const c = Math.cos(rot), s2 = Math.sin(rot);
        let fx = 0, fy = 0;
        for (let q = 0; q < field.length; q += 2) {
          fx += field[q]!;
          fy += field[q + 1]!;
        }
        fx /= field.length / 2;
        fy /= field.length / 2;
        for (let q = -8; q <= 8; q++) {
          const off = q * 0.022 * S;
          const x0 = fx - s2 * off - c * 0.5 * S, y0 = fy + c * off - s2 * 0.5 * S;
          const x1 = fx - s2 * off + c * 0.5 * S, y1 = fy + c * off + s2 * 0.5 * S;
          // Clip the furrow to the strip by walking in from both ends.
          let a0 = 0, a1 = 1;
          while (a0 < 1 && !pointInConvex(field, x0 + (x1 - x0) * a0, y0 + (y1 - y0) * a0)) a0 += 0.05;
          while (a1 > a0 && !pointInConvex(field, x0 + (x1 - x0) * a1, y0 + (y1 - y0) * a1)) a1 -= 0.05;
          if (a1 - a0 > 0.1) ground.moveTo(x0 + (x1 - x0) * a0, y0 + (y1 - y0) * a0).lineTo(x0 + (x1 - x0) * a1, y0 + (y1 - y0) * a1);
        }
        ground.stroke({ width: 0.007 * S, color: 0x000000, alpha: 0.12 });
      });
      // A farmstead in temperate fields (hamlet farmers live in the hamlet itself).
      if (climate === "temperate" && (tier >= 1 || t.rural) && placed % 2 === 1) {
        const w = 0.07 * S, h = 0.045 * S;
        const fb: Building = { poly: [p.x - w, p.y - h, p.x + w, p.y - h, p.x + w, p.y + h, p.x - w, p.y + h], x: p.x, y: p.y, area: 4 * w * h, rot: 0, key: 0, patch: i, d: 0, onRoad: false, water: false, landmark: false };
        this.drawBuilding(fb, ROOF.thatch[i % 3]!, near, pxPerTile);
      }
      if (mills > 0 && placed % 2 === 0) {
        this.drawMill(p.x + 0.12 * S, p.y - 0.1 * S, site.river && this.nearRiver(p.x, p.y), near, pxPerTile);
        mills--;
      }
    }

    // The streets: the ground of every ward with buildings shows between the blocks.
    for (const i of built) {
      const p = plan.patches[i]!;
      ground.poly(p.poly).fill({ color: i === plan.plaza ? PAVING : STREETS, alpha: i === plan.plaza ? 0.9 : 0.6 });
    }
    // Main roads: through the town along ward edges, then on into the country.
    const roadW = Math.max(0.05 * S, 1.3 / pxPerTile);
    for (const rd of plan.roads) {
      ground.moveTo(rd.pts[0]!, rd.pts[1]!);
      for (let k = 2; k < rd.pts.length; k += 2) ground.lineTo(rd.pts[k]!, rd.pts[k + 1]!);
      ground.lineTo(rd.out.x, rd.out.y);
      ground.stroke({ width: roadW, color: ROAD, alpha: 0.85, cap: "round", join: "round" });
    }

    // Trades take the buildings that suit them best (in a fixed order, so they stay put).
    const role = new Array<TradeKind | null>(n).fill(null);
    const hashes = bs.slice(0, n).map(lotHash);
    if (!t.rural) {
      const groups = [...profile.buildings].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      for (const g of groups) {
        const order = [...Array(n).keys()]
          .filter((i) => !role[i] && !bs[i]!.landmark)
          .map((i) => ({ i, s: buildingScore(g.kind, g.guild, bs[i]!, plan, hashes[i]!) }))
          .filter((o) => o.s > -1e8)
          .sort((a, b) => b.s - a.s);
        for (let k = 0; k < g.count && k < order.length; k++) role[order[k]!.i] = g.kind;
      }
    }

    // Buildings: ruins past today's population; landmarks; trades; homes coloured by ward and wealth.
    for (let k = 0; k < nPeak; k++) {
      const b = bs[k]!;
      if (k >= n) {
        this.roofs.poly(b.poly).stroke({ width: Math.max(0.008, 0.9 / pxPerTile), color: 0x6d6860, alpha: 0.8 });
        continue;
      }
      const patch = plan.patches[b.patch]!;
      const h = hashes[k]!;
      const r = role[k];
      if (b.landmark) {
        this.drawLandmark(b, patch.ward === "castle", realm.color, capital, near, pxPerTile);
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
      this.drawBuilding(b, color, near, pxPerTile);
      if (!near) continue;
      if (r === "smithy") this.roofs.circle(b.x, b.y, 0.012 * S).fill(0xff9a3c);
      if (r === "chapel" || r === "school") this.drawCross(b.x, b.y, 0.04 * S, pxPerTile);
      if (r === "tannery") for (const dx of [-1, 1]) this.roofs.circle(b.x + Math.cos(b.rot) * dx * 0.05 * S, b.y + Math.sin(b.rot) * dx * 0.05 * S, 0.02 * S).fill(0x5f86a6);
      if (r === "pottery") this.roofs.circle(b.x, b.y, 0.025 * S).fill(0xb9573a).stroke({ width: 0.4 / pxPerTile, color: INK });
      if (r === "tavern") this.roofs.rect(b.x - 0.012 * S, b.y - 0.012 * S, 0.024 * S, 0.024 * S).fill(0xe2b04a);
      if (r === "dock") this.drawPier(b, pxPerTile);
      if (!r && h > 0.85 && this.chimneys.length < 1200) this.chimneys.push(b.x, b.y);
    }

    if (t.rural) return;
    // Walls around the inner town, with towers at the corners and gatehouses on the main roads.
    if (walled) {
      const ring = circumference(plan, wallSet);
      if (ring) {
        this.top.poly(ring).stroke({ width: Math.max(0.05 * S, 2.4 / pxPerTile), color: 0x6f7378, join: "round" });
        this.top.poly(ring).stroke({ width: Math.max(0.02 * S, 1 / pxPerTile), color: 0xb8bcc2, join: "round" });
        if (near) for (let k = 0; k < ring.length; k += 2) this.top.circle(ring[k]!, ring[k + 1]!, 0.05 * S).fill(0x8b8f96).stroke({ width: 0.8 / pxPerTile, color: INK });
        for (const g of this.gates(ring, plan)) this.top.rect(g.x - 0.06 * S, g.y - 0.06 * S, 0.12 * S, 0.12 * S).fill(0x7a7e84).stroke({ width: 0.8 / pxPerTile, color: INK });
      }
    }
    if (!near) return;
    // Stalls in rows on the square, around a well.
    const sq = plan.patches[plan.plaza]!;
    const shops = profile.buildings.filter((b) => b.kind === "shop").reduce((a, b) => a + b.count, 0);
    const stalls = Math.min(12, Math.ceil(shops / 2) + (has("market") ? 4 : 0));
    let put = 0;
    for (let k = 0; put < stalls && k < 60; k++) {
      const a = k * 2.399963;
      const rr = Math.sqrt(k + 1) * 0.06 * S;
      const x = sq.x + Math.cos(a) * rr, y = sq.y + Math.sin(a) * rr;
      if (!pointInConvex(sq.poly, x, y) || Math.hypot(x - sq.x, y - sq.y) < 0.05 * S) continue;
      this.roofs.rect(x - 0.025 * S, y - 0.018 * S, 0.05 * S, 0.036 * S).fill(k % 2 ? 0xc8443a : 0xefe6d2).stroke({ width: 0.5 / pxPerTile, color: INK, alpha: 0.6 });
      put++;
    }
    this.roofs.circle(sq.x, sq.y, 0.02 * S).fill(0x5f86a6).stroke({ width: 0.6 / pxPerTile, color: 0x6f7378 });
    if (capital) {
      const top = sq.y - 0.35 * S;
      this.top.moveTo(sq.x, sq.y).lineTo(sq.x, top).stroke({ width: 0.012 * S, color: INK });
      this.top.poly([sq.x, top, sq.x + 0.16 * S, top + 0.045 * S, sq.x, top + 0.09 * S]).fill(realm.color).stroke({ width: 0.006 * S, color: INK });
    }
  }

  /** A farmland ward as 2-4 strip fields with hedges between them (all on dry land). */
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
    return out
      .map((f) => shrink(f, 0.9))
      .filter((f) => {
        for (let k = 0; k < f.length; k += 2) if (!this.isDry(f[k]!, f[k + 1]!)) return false;
        return true;
      });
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

  /** The lord's keep (stone, courtyard, corner towers, banner) or a cathedral (nave and cross). */
  private drawLandmark(b: Building, castle: boolean, banner: number, capital: boolean, near: boolean, pxPerTile: number): void {
    if (near) this.ground.poly(b.poly.map((v, i) => v + (i % 2 ? 0.05 : 0.035) * S)).fill({ color: 0x000000, alpha: 0.25 });
    if (castle) {
      this.roofs.poly(b.poly).fill(0x9a958c).stroke({ width: Math.max(0.01, 1.2 / pxPerTile), color: INK });
      const court = b.poly.map((v, i) => (i % 2 ? b.y + (v - b.y) * 0.55 : b.x + (v - b.x) * 0.55));
      this.roofs.poly(court).fill(0xc9bd9c);
      this.roofs.circle(b.x, b.y - 0.02 * S, Math.sqrt(b.area) * 0.18).fill(0x7d786f).stroke({ width: 0.8 / pxPerTile, color: INK });
      for (let k = 0; k < b.poly.length; k += 2) this.roofs.circle(b.poly[k]!, b.poly[k + 1]!, 0.045 * S).fill(0x8b867c).stroke({ width: 0.8 / pxPerTile, color: INK });
      if (capital || near) {
        const top = b.y - 0.3 * S;
        this.top.moveTo(b.x, b.y - 0.02 * S).lineTo(b.x, top).stroke({ width: 0.012 * S, color: INK });
        this.top.poly([b.x, top, b.x + 0.16 * S, top + 0.045 * S, b.x, top + 0.09 * S]).fill(banner).stroke({ width: 0.006 * S, color: INK });
      }
    } else {
      this.roofs.poly(b.poly).fill(0x707884).stroke({ width: Math.max(0.01, 1.2 / pxPerTile), color: INK });
      this.drawCross(b.x, b.y, Math.sqrt(b.area) * 0.35, pxPerTile);
    }
  }

  private drawCross(x: number, y: number, r: number, pxPerTile: number): void {
    this.roofs.moveTo(x - r * 0.6, y).lineTo(x + r * 0.6, y).moveTo(x, y - r).lineTo(x, y + r).stroke({ width: Math.max(0.006, 0.8 / pxPerTile), color: 0xe9e2cf });
  }

  /** A wooden pier from a waterside building out over the water. */
  private drawPier(b: Building, pxPerTile: number): void {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const ex = b.x + Math.cos(a) * 0.16 * S, ey = b.y + Math.sin(a) * 0.16 * S;
      if (this.isDry(ex, ey)) continue;
      const end = { x: b.x + Math.cos(a) * 0.3 * S, y: b.y + Math.sin(a) * 0.3 * S };
      this.roofs.moveTo(b.x, b.y).lineTo(end.x, end.y).stroke({ width: Math.max(0.02 * S, 1.2 / pxPerTile), color: 0x8a6a3a });
      this.roofs.ellipse(end.x + Math.sin(a) * 0.04 * S, end.y - Math.cos(a) * 0.04 * S, 0.035 * S, 0.015 * S).fill(0x5b3f28);
      return;
    }
  }

  /** Windmill (round tower, four sails) or water mill (house with a wheel). */
  private drawMill(x: number, y: number, water: boolean, near: boolean, pxPerTile: number): void {
    const w = Math.max(0.006, 0.8 / pxPerTile);
    if (water) {
      this.roofs.rect(x - 0.05 * S, y - 0.035 * S, 0.1 * S, 0.07 * S).fill(0xa64c34).stroke({ width: w, color: INK });
      this.roofs.rect(x + 0.05 * S, y - 0.03 * S, 0.02 * S, 0.06 * S).fill(0x5b3f28);
      return;
    }
    this.roofs.circle(x, y, 0.035 * S).fill(0xb5683f).stroke({ width: w, color: INK });
    if (!near) return;
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + 0.4;
      this.roofs.moveTo(x, y).lineTo(x + Math.cos(a) * 0.11 * S, y + Math.sin(a) * 0.11 * S);
    }
    this.roofs.stroke({ width: Math.max(0.006, 1 / pxPerTile), color: 0xefe2c4 });
  }

  private townsOf(c: number): Town[] {
    const { state } = this;
    const county = state.counties[c]!;
    const built = county.holdings.filter((h) => h.daysLeft <= 0);
    const pops = townPopulations(county);
    const ratio = county.population > 0 ? county.peak / county.population : 1;
    if (!built.length) {
      const s = this.seat(c);
      return [{ id: RURAL_ID + c, county: c, cell: state.geo.counties[c]!.seat, name: state.geo.counties[c]!.name, ...s, principal: true, rural: true, pop: pops[0]!, peak: pops[0]! * ratio }];
    }
    return built.map((h, k) => ({ id: h.id, county: c, cell: h.cell, name: h.name, ...this.origin(h), principal: k === 0, rural: false, pop: pops[k]!, peak: pops[k]! * ratio }));
  }

  redrawSettlements(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null = null): void {
    const { state } = this;
    const lod = pxPerTile < LOD1 ? 0 : pxPerTile < LOD2 ? 1 : 2;
    let sig = `${lod}|`;
    let siteSig = "";
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      const county = state.counties[c]!;
      for (const h of county.holdings) siteSig += `${h.id},`;
      if (!owner) continue;
      // Redraw when a town gains or loses a roof (one roof ≈ PEOPLE_PER_ROOF people) or changes.
      sig += `${c}:${owner}:${Math.round(county.population / PEOPLE_PER_ROOF)}:${Math.round(county.peak / PEOPLE_PER_ROOF)}:${county.kind.charAt(0)}${county.buildings.length}:${county.holdings.map((h) => (h.daysLeft > 0 ? "b" : h.kind.charAt(0))).join("")},`;
    }
    sig += `s${siteSig}`;
    sig += `z${Math.round(Math.log2(pxPerTile) * 3)}`;
    // Mid and near detail depend on what is on screen: rebuild when the view moves a lot.
    if (lod > 0 && view) {
      const cell = lod === 2 ? 40 : 120;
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
    const pad = view ? { x0: view.x0 - 20, y0: view.y0 - 20, x1: view.x1 + 20, y1: view.y1 + 20 } : null;
    const live = new Set<number>();
    for (let c = 0; c < state.countyOwner.length; c++) {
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
