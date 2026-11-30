// Living towns (Phase 01.36 sprawl; v0.2: generated plans + demographic profiles).
//
// Nothing about a town's buildings is stored in the sim. Each settlement gets
// a fixed street plan from its seed and roads (townPlan.ts), built only when
// it is drawn; its people (county population) decide how many lots are built
// and, through support values (sim/game/towns.ts), which of them are shops,
// taverns, smithies, tanneries, chapels or watch posts. Growth reveals the
// next lots along the roads, then the side streets and lanes; a town that
// shrinks leaves ruins up to its recent peak. Rural counties show a hamlet of
// farmsteads at their seat.
//
// Level of detail (px per tile): far = urban outline only; mid = roofs,
// streets and fields; near = every building, market stalls, landmarks,
// walls and smoke. Only towns on screen are built at mid and near zoom.
import { Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { spriteTexture, type SpriteName } from "./pixelArt";
import { planTown, revealedKey, type Lot, type TownPlan } from "./townPlan";
import { PEOPLE_PER_ROOF, WALLED_TIER, roofsOf, townPopulations, townProfile, townSite, settlementTier, type Guild, type TownSite, type TradeKind } from "../sim/game/towns";
import type { GameState, Holding } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";
import type { RiverLine } from "./mapDecor";

export { settlementTier, tierName } from "../sim/game/towns";

const INK = 0x2a1f14;
const ROAD = 0xb59a6c;
const PAVING = 0xd6c6a0;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55, 0xa89a5a];
const LOD1 = 1.4;
/** v0.2: one knob for every town footprint (houses, lots, streets, landmarks). 1 = the v0.1 size. */
export const TOWN_SCALE = 0.5;
const LOD2 = 4 / TOWN_SCALE;
const ART_PX = 0.042 * TOWN_SCALE; // tiles per sprite art pixel (a house is ~0.4 tiles at scale 1)
const S = TOWN_SCALE;
/** Town plans generated per redraw at most; the rest show as outlines until their turn. */
const PLANS_PER_REDRAW = 15;
/** Bucket size (tiles) of the river-segment grid. */
const RIVER_BUCKET = 6;
/** Synthetic ids for rural hamlets (no holding: they gather at the county seat). */
const RURAL_ID = 1_000_000;

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable 0..1 per lot. */
const lotHash = (l: Lot) => {
  let h = (Math.floor(l.x * 977) * 73856093) ^ (Math.floor(l.y * 613) * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

interface Layout {
  plan: TownPlan;
  site: TownSite;
  fieldSeeds: { a: number; r: number; w: number; h: number; rot: number; color: number }[];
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

/** The sprite for each kind of town building. */
const KIND_SPRITE: Record<TradeKind, SpriteName> = {
  shop: "shop", tavern: "tavern", smithy: "smithy", tannery: "tannery", mill: "windmill", chapel: "chapel", guard: "tower",
  brewery: "brewery", pottery: "kiln", dock: "pier", hall: "hall", school: "college",
};
/** Assignment order: the pickiest buildings choose their lots first. */
const KIND_ORDER: TradeKind[] = ["dock", "school", "hall", "chapel", "guard", "tannery", "pottery", "brewery", "smithy", "tavern", "shop"];
/** Crafts that gather in their own quarter along one of the town's roads. */
const QUARTER_GUILDS = new Set<Guild>(["metal", "leather", "textile", "building", "brewing", "pottery"]);

/** A stable small hash of a string-ish key. */
const hashOf = (seed: number, key: string) => {
  let h = seed >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 2654435761) >>> 0;
  return h;
};

/** How well a lot suits a building (higher wins). `ward` is the road of its guild's quarter. */
function lotScore(kind: TradeKind, guild: Guild, l: Lot, h: number, ward: number): number {
  const d = l.d / S;
  const quarter = QUARTER_GUILDS.has(guild) && l.road === ward ? 2.5 : 0;
  switch (kind) {
    case "dock": return l.water ? 10 - d * 0.1 + h : -1e9;
    case "school": return (l.rank === 1 ? 2 : 1) - Math.abs(d - 2.2) * 0.4 + h * 0.5;
    case "hall": return (l.rank === 0 ? 3 : 1) - d * 0.6 + h * 0.3; // on the square
    case "chapel": return (l.rank === 1 ? 2 : 1) - Math.abs(d - 1.8) * 0.4 + h * 0.5;
    case "guard": return (l.rank === 0 ? 2 : -5) + d * 0.3 + h * 0.2; // at the town's entrances
    case "tannery": return (l.water ? 4 : 0) + d * 0.5 - l.rank * 0.3 + quarter + h * 0.3; // by the water, downwind, at the edge
    case "pottery":
    case "brewery": return quarter + (l.water ? 1 : 0) + d * 0.15 + h * 0.6;
    case "smithy": return (l.rank === 0 ? 1.5 : 0.8) + quarter - Math.abs(d - 2.5) * 0.25 + h * 0.6;
    case "tavern": return (l.rank === 0 ? 3 : 0.5) - Math.abs(d - 1.2) * 0.25 + h * 0.8;
    case "shop":
      return QUARTER_GUILDS.has(guild)
        ? quarter + (l.rank === 0 ? 1 : 0.4) - d * 0.08 + h * 0.4
        : (l.rank === 0 ? 3 : l.rank === 1 ? 1.4 : 0) - d * (guild === "luxury" ? 0.3 : 0.12) + h * 0.4; // market, food and luxury by the square
    case "mill": return -1e9;
  }
}

const nameStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: 26,
  fill: 0xf3e9d2,
  stroke: { color: INK, width: 5 },
  letterSpacing: 1,
});

export class Markers {
  readonly settlements = new Container();
  private ground = new Graphics(); // fields, streets, urban ground
  private spriteLayer = new Container(); // pixel sprites: buildings, landmarks, mills
  private top = new Graphics(); // walls and banners, above the houses
  private pool: Sprite[] = [];
  private used = 0;
  private smoke = new Graphics();
  private names = new Container();
  private nameTexts = new Map<number, Text>();
  private layouts = new Map<number, Layout>();
  /** All settlement positions (built or building), for road planning. */
  private sites: { id: number; x: number; y: number }[] = [];
  private siteSig = "";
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
    this.settlements.addChild(this.ground, this.spriteLayer, this.top, this.smoke, this.names, this.ghostG);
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
  private layout(t: Town): Layout {
    const cached = this.layouts.get(t.id);
    if (cached) return cached;
    const r = rng(t.id * 7 + 101);
    let roads = this.sites
      .filter((s) => s.id !== t.id)
      .map((s) => ({ a: Math.atan2(s.y - t.y, s.x - t.x), len: Math.hypot(s.x - t.x, s.y - t.y) }))
      .filter((s) => s.len < 90)
      .sort((p, q) => p.len - q.len)
      .slice(0, 4);
    // No settlement nearby yet: roads head toward the neighbouring counties.
    if (roads.length < 2) {
      roads = roads.concat(this.state.geo.counties[t.county]!.neighbors.slice(0, 3).map((nb) => {
        const t2 = this.seat(nb);
        return { a: Math.atan2(t2.y - t.y, t2.x - t.x), len: Math.hypot(t2.x - t.x, t2.y - t.y) };
      }));
    }
    // Houses keep out of rivers; main roads may cross them on bridges.
    const plan = planTown({ seed: t.id * 31 + 7, x: t.x, y: t.y, roads, isLand: (x, y) => this.isDry(x, y), isCrossable: (x, y) => this.isLand(x, y), scale: S });
    const fieldSeeds = Array.from({ length: 96 }, () => {
      const a = r() * Math.PI * 2;
      return { a, r: r(), w: 0.7 + r() * 0.8, h: 0.35 + r() * 0.3, rot: a + (r() - 0.5) * 0.6, color: FIELDS[Math.floor(r() * FIELDS.length)]! };
    });
    const cell = t.rural ? this.state.geo.counties[t.county]!.seat : t.cell;
    const layout = { plan, site: townSite(this.state, cell), fieldSeeds };
    this.layouts.set(t.id, layout);
    return layout;
  }

  /** Farthest of the first `n` lots in each of 16 directions → the town's outline. */
  private outline(t: Town, lots: Lot[], n: number): { pts: number[]; extent: number } {
    const reach = new Array(16).fill(0.6 * S);
    let extent = 0.6 * S;
    for (let k = 0; k < n && k < lots.length; k++) {
      const p = lots[k]!;
      const a = Math.atan2(p.y - t.y, p.x - t.x);
      const b = ((Math.round((a / (Math.PI * 2)) * 16) % 16) + 16) % 16;
      const d = Math.hypot(p.x - t.x, p.y - t.y) + 0.2 * S;
      if (d > reach[b]) reach[b] = d;
      if (d > extent) extent = d;
    }
    const sm = reach.map((v, i) => (v * 2 + reach[(i + 15) % 16] + reach[(i + 1) % 16]) / 4);
    const pts: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(t.x + Math.cos(a) * sm[i]!, t.y + Math.sin(a) * sm[i]!);
    }
    return { pts, extent };
  }

  private quad(x: number, y: number, rot: number, w: number, h: number): number[] {
    const c = Math.cos(rot), s = Math.sin(rot);
    const hw = w / 2, hh = h / 2;
    return [
      x - c * hw + s * hh, y - s * hw - c * hh,
      x + c * hw + s * hh, y + s * hw - c * hh,
      x + c * hw - s * hh, y + s * hw + c * hh,
      x - c * hw - s * hh, y - s * hw + c * hh,
    ];
  }

  /** A drawn river within ~1 tile of a point (fields in dry lands follow the rivers). */
  private nearRiver(x: number, y: number): boolean {
    return this.riverClearance(x, y) < 1;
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

    const noPlanYet = lod > 0 && !this.layouts.has(t.id) && this.planBudget <= 0;
    if (noPlanYet) this.plansPending = true;
    if (lod === 0 || noPlanYet) {
      if (t.rural) return; // farmsteads don't show from afar
      // Far view: an outline sized like the built-up area, no plan needed.
      const radius = Math.max(0.6 * S, Math.sqrt(roofsOf(townProfile(t.pop, seed, kind))) * 0.24 * S);
      ground.circle(t.x, t.y, radius).fill({ color: URBAN, alpha: 0.8 }).stroke({ width: 0.8 / pxPerTile, color: INK, alpha: 0.5 });
      if (capital) ground.circle(t.x, t.y, Math.max(radius * 1.3, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }
    if (view && (t.x + 12 < view.x0 || t.x - 12 > view.x1 || t.y + 12 < view.y0 || t.y - 12 > view.y1)) return;
    const near = lod === 2;
    if (!this.layouts.has(t.id)) this.planBudget--;
    const L = this.layout(t);
    const { plan, site } = L;
    const profile = townProfile(t.pop, seed, kind, site);
    const tier = profile.tier;
    const lots = plan.lots;
    const n = Math.min(lots.length, roofsOf(profile));
    const nPeak = Math.min(lots.length, Math.max(n, roofsOf(townProfile(t.peak, seed, kind, site))));
    const { pts, extent } = this.outline(t, lots, n);
    const walled = !t.rural && (has("walls") || tier >= WALLED_TIER);
    const wallIdx = walled ? Math.floor(n * 0.6) : Infinity;

    // Farmland by climate: temperate lands are farmed from farmsteads spread around the town;
    // dry lands only along the rivers; cold lands in small fields close to the walls. Farms double it.
    const climate = site.climate;
    const want = Math.round((has("farms") ? 2 : 1) * (t.rural ? 4 : 4 + tier * 3) * (climate === "cold" ? 0.6 : 1));
    let mills = t.rural ? 0 : profile.mills;
    let placed = 0;
    for (let k = 0; k < L.fieldSeeds.length && placed < want; k++) {
      const f = L.fieldSeeds[k]!;
      const spread = climate === "temperate" ? 2.6 + tier * 0.5 : climate === "cold" ? 1.1 : 2 + tier * 0.4;
      const d = extent + (0.4 + f.r * spread) * S * (t.rural && climate === "temperate" ? 1.8 : 1);
      const fx = t.x + Math.cos(f.a) * d;
      const fy = t.y + Math.sin(f.a) * d;
      if (!this.isDry(fx, fy)) continue;
      // Dry lands: fields follow the rivers; otherwise only a few well-watered gardens hug the houses.
      if (climate === "arid" && !this.nearRiver(fx, fy) && !(d < extent + 0.9 * S && placed < 3)) continue;
      placed++;
      const sc = (1 + Math.min(tier, 6) * 0.08) * S * (climate === "cold" ? 0.7 : 1);
      const fw = f.w * sc;
      const fh = f.h * sc;
      ground.poly(this.quad(fx, fy, f.rot, fw, fh)).fill({ color: f.color, alpha: 0.75 });
      if (near) {
        const c = Math.cos(f.rot), sn = Math.sin(f.rot);
        for (let j = -2; j <= 2; j++) {
          const ox = -sn * (j * fh) / 5.5;
          const oy = c * (j * fh) / 5.5;
          ground.moveTo(fx + ox - c * fw * 0.48, fy + oy - sn * fw * 0.48).lineTo(fx + ox + c * fw * 0.48, fy + oy + sn * fw * 0.48);
        }
        ground.stroke({ width: 0.025 * S, color: 0x000000, alpha: 0.12 });
        ground.poly(this.quad(fx, fy, f.rot, fw, fh)).stroke({ width: 0.03 * S, color: 0x4f5a32, alpha: 0.5 });
      }
      // A farmstead beside every few temperate fields (not around hamlets, whose farmers live in them).
      if (climate === "temperate" && (tier >= 1 || t.rural) && placed % 3 === 1) {
        this.place("cottage", fx + Math.cos(f.rot + Math.PI / 2) * fh * 0.9, fy + Math.sin(f.rot + Math.PI / 2) * fh * 0.9, 0, 0.9, near);
      }
      if (mills > 0 && placed > 1 && placed % 2 === 0) {
        this.place(site.river && this.nearRiver(fx, fy) ? "watermill" : "windmill", fx, fy - 0.5 * S, 0, 1.5, near);
        mills--;
      }
    }

    // Urban ground, the market square and the streets as far as they are built.
    if (!t.rural) {
      ground.poly(pts).fill({ color: URBAN, alpha: 0.16 });
      ground.circle(t.x, t.y, plan.square).fill({ color: PAVING, alpha: 0.8 });
    }
    const K = revealedKey(plan, nPeak) + 0.3;
    const widths = [Math.max(0.1 * S, 1.4 / pxPerTile), Math.max(0.07 * S, 1 / pxPerTile), Math.max(0.05 * S, 0.8 / pxPerTile)];
    for (let rank = 2; rank >= 0; rank--) {
      for (const st of plan.streets) {
        if (st.rank !== rank) continue;
        let last = -1;
        for (let i = 0; i < st.keys.length && st.keys[i]! <= K; i++) last = i;
        // Main roads run on into the country, faintly, even before houses line them.
        if (rank === 0) {
          ground.moveTo(st.pts[0]!, st.pts[1]!);
          for (let i = 2; i < st.pts.length; i += 2) ground.lineTo(st.pts[i]!, st.pts[i + 1]!);
          ground.stroke({ width: widths[0]! * 0.8, color: ROAD, alpha: 0.45, cap: "round", join: "round" });
        }
        if (last < 1) continue;
        ground.moveTo(st.pts[0]!, st.pts[1]!);
        for (let i = 1; i <= last; i++) ground.lineTo(st.pts[i * 2]!, st.pts[i * 2 + 1]!);
        ground.stroke({ width: widths[rank]!, color: ROAD, alpha: 0.9, cap: "round", join: "round" });
      }
    }

    // Quarters: each craft guild settles along one of the first roads (fixed per town),
    // so smiths, tanners and weavers cluster; market, food and luxury trades take the square.
    const role = new Array<TradeKind | null>(n).fill(null);
    const roleGuild = new Array<Guild | null>(n).fill(null);
    const hashes = lots.slice(0, n).map(lotHash);
    const wardOf = (g: Guild) => hashOf(seed, g) % Math.min(plan.roads.length, g === "brewing" || g === "pottery" ? 4 : 2);
    if (!t.rural) {
      const groups = [...profile.buildings].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      for (const b of groups) {
        const ward = wardOf(b.guild);
        const order = [...Array(n).keys()].filter((i) => !role[i]).map((i) => ({ i, s: lotScore(b.kind, b.guild, lots[i]!, hashes[i]!, ward) })).filter((o) => o.s > -1e8).sort((a, c) => c.s - a.s);
        for (let k = 0; k < b.count && k < order.length; k++) {
          role[order[k]!.i] = b.kind;
          roleGuild[order[k]!.i] = b.guild;
        }
      }
    }
    // Homes by wealth: rich near the keep (north of the square), poorer outward and in the craft quarters,
    // shanties outside the walls.
    const industrial = new Set(profile.buildings.filter((b) => QUARTER_GUILDS.has(b.guild) && b.kind !== "shop").map((b) => wardOf(b.guild)));
    const wardWealth = plan.roads.map((a, i) => (Math.sin(a) < -0.5 ? -0.22 : 0) + (industrial.has(i) ? 0.2 : 0) + ((hashOf(seed, "w" + i) % 100) / 100 - 0.5) * 0.15);
    const homeSprite = (p: Lot, k: number, h: number): SpriteName => {
      if (t.rural) return h < 0.5 ? "cottage" : "houseBrown";
      const w = p.d / Math.max(extent, 0.5 * S) + (wardWealth[p.road] ?? 0);
      if (k >= wallIdx) return h < 0.55 ? "hovel" : "cottage";
      if (w < 0.2 && tier >= 5) return "manor";
      if (w < 0.42) return "stone";
      if (w < 0.8) return h < 0.3 ? "houseBrown" : "house";
      return h < 0.35 ? "hovel" : "cottage";
    };

    for (let k = 0; k < nPeak; k++) {
      const p = lots[k]!;
      if (k >= n) {
        this.place("ruin", p.x, p.y, 0, 1, false, 0.85);
        continue;
      }
      const r = role[k];
      if (!near && !r && k % 2) continue; // mid zoom: half the homes are enough to read the town
      const h = hashes[k]!;
      const name: SpriteName = r ? KIND_SPRITE[r] : homeSprite(p, k, h);
      // Pixel buildings stay upright (front view); the street layout gives the town its shape.
      this.place(name, p.x, p.y, 0, (near ? 1 : 1.3) * (r === "hall" || r === "school" ? 1.25 : 1), near);
      if (near && !r && h > 0.85 && this.chimneys.length < 1200) this.chimneys.push(p.x, p.y - 0.12 * S);
    }

    if (t.rural) return;
    // Walls hug the inner town (built walls, or a city): thick grey with a lit top and towers.
    if (walled) {
      const inner = this.outline(t, lots, wallIdx).pts;
      this.top.poly(inner).stroke({ width: Math.max(0.16 * S, 2.6 / pxPerTile), color: 0x6f7378, join: "round" });
      this.top.poly(inner).stroke({ width: Math.max(0.07 * S, 1.1 / pxPerTile), color: 0xb8bcc2, join: "round" });
      if (near) for (let i = 0; i < inner.length; i += 4) this.place("tower", inner[i]!, inner[i + 1]! + 0.1 * S, 0, 0.9, true);
    }
    if (!near) return;
    // The square: the lord's keep (or temple, or hall) on its north side, a well, market stalls in rows.
    const sq = plan.square;
    const lx = t.x;
    const ly = t.y - sq * 0.45;
    const landmark: SpriteName = county.kind === "castle" ? "keep" : county.kind === "temple" ? "church" : "hall";
    if (t.principal) this.place(landmark, lx, ly, 0, 1.5 + Math.min(tier, 7) * 0.08, true);
    this.place("well", t.x, t.y + sq * 0.05, 0, 0.8, false);
    const shops = profile.buildings.filter((b) => b.kind === "shop").reduce((a, b) => a + b.count, 0);
    const stalls = Math.min(9, Math.ceil(shops / 2) + (has("market") ? 4 : 0));
    for (let k = 0; k < stalls; k++) {
      const col = (k % 3) - 1;
      const row = Math.floor(k / 3);
      this.place("stall", t.x + col * sq * 0.42 + (row % 2) * sq * 0.12, t.y + sq * (0.3 + row * 0.2), 0, 0.85, false);
    }
    if (has("barracks")) this.place("hall", t.x + sq * 1.2, t.y - sq * 0.9, 0, 1.1, true);
    if (capital) {
      const top = ly - 1.2 * S;
      this.top.moveTo(lx + 0.3 * S, ly - 0.3 * S).lineTo(lx + 0.3 * S, top).stroke({ width: 0.05 * S, color: INK });
      this.top.poly([lx + 0.3 * S, top, lx + 0.95 * S, top + 0.17 * S, lx + 0.3 * S, top + 0.34 * S]).fill(realm.color).stroke({ width: 0.03 * S, color: INK });
    }
  }

  /** Place a pixel sprite (pooled), optionally with a soft drop shadow. */
  private place(name: SpriteName, x: number, y: number, rot: number, scale: number, shadow: boolean, alpha = 1): void {
    const tex = spriteTexture(name);
    const k = ART_PX * scale;
    if (shadow) {
      const s = this.nextSprite();
      s.texture = tex;
      s.anchor.set(0.5, 0.75);
      s.position.set(x + 0.09 * S, y + 0.11 * S);
      s.rotation = rot;
      s.scale.set(k);
      s.tint = 0x000000;
      s.alpha = 0.25;
    }
    const s = this.nextSprite();
    s.texture = tex;
    s.anchor.set(0.5, 0.75);
    s.position.set(x, y);
    s.rotation = rot;
    s.scale.set(k);
    s.tint = 0xffffff;
    s.alpha = alpha;
  }

  private nextSprite(): Sprite {
    let s = this.pool[this.used];
    if (!s) {
      s = new Sprite();
      this.pool.push(s);
      this.spriteLayer.addChild(s);
    }
    s.visible = true;
    this.used++;
    return s;
  }

  /** Every drawable settlement of a county: its founded holdings, or a seat hamlet while rural. */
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
    // New settlements change everyone's roads: rebuild the plans.
    if (siteSig !== this.siteSig) {
      this.siteSig = siteSig;
      this.layouts.clear();
      this.sites = [];
      for (const county of state.counties) for (const h of county.holdings) this.sites.push({ id: h.id, ...this.origin(h) });
      sig += `s${siteSig.length}`;
    }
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
    this.used = 0;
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
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.visible = false;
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
