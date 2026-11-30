// Living settlements (Phase 01.36, Crownage-style urban sprawl; v0.2: TOWN_SCALE halves every footprint).
//
// Growth is organic: each county has a fixed plan of house plots laid along
// the roads that lead to its neighbouring counties (ribbon development) plus
// infill around the centre. Plots are revealed in order of how attractive
// they are — close to the market and right on a road first — so a hamlet is
// a cluster at the crossroads, a village stretches along its roads, and a
// city fills in between them. The settlement's outline is wherever its
// houses are, in real map units (1 tile = 4 km), so cities spread across
// the land and the map's scale stays readable. Every building constructed
// adds houses and shows on the map (farmland, market, barracks, walls,
// paddock).
//
// Sprites: houses face their street, with a pitched two-tone roof and a
// soft shadow; stone buildings near the centre, timber and farmsteads at
// the edge. Chimney smoke drifts when you are close.
//
// Level of detail (px per tile): far = urban outline only; mid = roofs,
// roads and fields; near = every house, landmarks, walls and smoke. Near
// detail is only built for settlements on screen.
import { Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { spriteTexture, type SpriteName } from "./pixelArt";
import { countyPopulation } from "../sim/game/counties";
import type { GameState, Holding } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";

const INK = 0x2a1f14;
const ROAD = 0xb59a6c;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55, 0xa89a5a];
const TIER_POP = [300, 900, 2200, 5000];
const TIER_NAMES = ["Hamlet", "Village", "Town", "City", "Great city"];
const LOD1 = 1.4;
/** v0.2: one knob for every town footprint (houses, plots, lanes, landmarks). 1 = the v0.1 size. */
export const TOWN_SCALE = 0.5;
const LOD2 = 4 / TOWN_SCALE;
const PLOT = 0.34 * TOWN_SCALE; // tiles between plots along a road (exaggerated so towns read)
const MAX_PLOTS = 520;
const ART_PX = 0.042 * TOWN_SCALE; // tiles per sprite art pixel (a house is ~0.4 tiles at scale 1)
const S = TOWN_SCALE;

export function settlementTier(pop: number): number {
  let t = 0;
  while (t < TIER_POP.length && pop >= TIER_POP[t]!) t++;
  return t;
}
export const tierName = (t: number) => TIER_NAMES[t] ?? "Hamlet";

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Plot {
  x: number; // map px
  y: number;
  rot: number; // street direction
  key: number; // reveal order
  d: number; // distance from centre, tiles
  size: number;
  roof: number;
}

interface Layout {
  plots: Plot[];
  roads: { a: number; len: number }[]; // directions to neighbouring seats
  fieldSeeds: { a: number; r: number; w: number; h: number; rot: number; color: number }[];
}

const nameStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: 26,
  fill: 0xf3e9d2,
  stroke: { color: INK, width: 5 },
  letterSpacing: 1,
});

/** Houses revealed for a population and number of buildings. */
function houseCount(pop: number, buildings: number): number {
  return Math.min(MAX_PLOTS, Math.round((2 + pop / 32) * (1 + 0.12 * buildings)));
}

export class Markers {
  readonly settlements = new Container();
  private ground = new Graphics(); // fields, roads, urban outline
  private spriteLayer = new Container(); // pixel sprites: houses, landmarks, mills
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

  constructor(private state: GameState, private tiles: WorldTiles) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.ground, this.spriteLayer, this.top, this.smoke, this.names, this.ghostG);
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

  /** A settlement's fixed town plan: ribbons along the roads to the nearest other settlements, plus infill. */
  private layout(h: Holding): Layout {
    const cached = this.layouts.get(h.id);
    if (cached) return cached;
    const r = rng(h.id * 7 + 101);
    const o = this.origin(h);
    let roads = this.sites
      .filter((s) => s.id !== h.id)
      .map((s) => ({ a: Math.atan2(s.y - o.y, s.x - o.x), len: Math.hypot(s.x - o.x, s.y - o.y) }))
      .filter((s) => s.len < 90)
      .sort((p, q) => p.len - q.len)
      .slice(0, 4);
    // No settlement nearby yet: roads head toward the neighbouring counties.
    if (roads.length < 2) {
      const county = this.state.geo.cellCounty[h.cell]!;
      roads = roads.concat(this.state.geo.counties[county]!.neighbors.slice(0, 3).map((nb) => {
        const t2 = this.seat(nb);
        return { a: Math.atan2(t2.y - o.y, t2.x - o.x), len: Math.hypot(t2.x - o.x, t2.y - o.y) };
      }));
    }
    if (!roads.length) roads.push({ a: r() * Math.PI * 2, len: 10 });
    const plots: Plot[] = [];
    const taken = new Set<number>();
    const tryPlot = (x: number, y: number, rot: number, key: number, d: number) => {
      if (!this.isLand(x, y)) return;
      // One house per ~0.3-tile cell: no stacked plots.
      const cell = Math.round(x / (0.3 * S)) * 100003 + Math.round(y / (0.3 * S));
      if (taken.has(cell)) return;
      taken.add(cell);
      plots.push({ x, y, rot, key, d, size: 0.8 + r() * 0.45, roof: Math.floor(r() * 4) });
    };
    // Ribbons: both sides of each road, the road wanders a little.
    roads.forEach((road, ri) => {
      let a = road.a;
      let x = o.x;
      let y = o.y;
      const steps = Math.min(40, Math.floor((road.len * 0.45) / PLOT));
      for (let k = 1; k <= steps; k++) {
        a += (r() - 0.5) * 0.12;
        x += Math.cos(a) * PLOT;
        y += Math.sin(a) * PLOT;
        for (const side of [-1, 1]) {
          if (r() < 0.12) continue; // gaps between plots
          const off = (0.26 + r() * 0.06) * S;
          const px = x + Math.cos(a + (side * Math.PI) / 2) * off;
          const py = y + Math.sin(a + (side * Math.PI) / 2) * off;
          // Main roads (nearest neighbours) build up first.
          tryPlot(px, py, a, (k * PLOT * (1.05 + ri * 0.12) + r() * 0.2 * S) / S, k * PLOT);
        }
      }
    });
    // Infill: blocks around the centre, aligned with the nearest road.
    for (let k = 0; k < 420; k++) {
      const d = Math.sqrt(r()) * 4.2 * S;
      const ang = r() * Math.PI * 2;
      const near = roads.reduce((best, rd) => (Math.abs(Math.sin(rd.a - ang)) < Math.abs(Math.sin(best.a - ang)) ? rd : best), roads[0]!);
      if (d < 0.4 * S) continue; // keep the market square open
      // Snap infill into a rough grid aligned with the nearest road (blocks and lanes).
      const ca = Math.cos(near.a), sa = Math.sin(near.a);
      const u0 = Math.round((Math.cos(ang) * d * ca + Math.sin(ang) * d * sa) / (0.42 * S)) * 0.42 * S;
      const v0 = Math.round((-Math.cos(ang) * d * sa + Math.sin(ang) * d * ca) / (0.36 * S)) * 0.36 * S;
      tryPlot(o.x + u0 * ca - v0 * sa + (r() - 0.5) * 0.06 * S, o.y + u0 * sa + v0 * ca + (r() - 0.5) * 0.06 * S, near.a + (r() < 0.8 ? 0 : Math.PI / 2), (d * 0.95 + r() * 0.25 * S) / S, d);
    }
    plots.sort((p, q) => p.key - q.key);
    const fieldSeeds = Array.from({ length: 48 }, () => {
      const a = r() * Math.PI * 2;
      return { a, r: r(), w: 0.7 + r() * 0.8, h: 0.35 + r() * 0.3, rot: a + (r() - 0.5) * 0.6, color: FIELDS[Math.floor(r() * FIELDS.length)]! };
    });
    const layout = { plots: plots.slice(0, MAX_PLOTS), roads, fieldSeeds };
    this.layouts.set(h.id, layout);
    return layout;
  }

  /** Farthest revealed house in each of 16 directions → the town's outline. */
  private outline(h: Holding, n: number): { pts: number[]; extent: number } {
    const L = this.layout(h);
    const o = this.origin(h);
    const reach = new Array(16).fill(0.35 * S);
    let extent = 0.35 * S;
    for (let k = 0; k < n && k < L.plots.length; k++) {
      const p = L.plots[k]!;
      const a = Math.atan2(p.y - o.y, p.x - o.x);
      const b = ((Math.round((a / (Math.PI * 2)) * 16) % 16) + 16) % 16;
      const d = Math.hypot(p.x - o.x, p.y - o.y) + 0.2 * S;
      if (d > reach[b]) reach[b] = d;
      if (d > extent) extent = d;
    }
    // Smooth neighbouring directions so the outline reads organic, not spiky.
    const sm = reach.map((v, i) => (v * 2 + reach[(i + 15) % 16] + reach[(i + 1) % 16]) / 4);
    const pts: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(o.x + Math.cos(a) * sm[i]!, o.y + Math.sin(a) * sm[i]!);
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

  private drawTown(c: number, h: Holding, principal: boolean, pop: number, lod: number, pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null): void {
    const { state } = this;
    const county = state.counties[c]!;
    const realm = state.realms[state.countyOwner[c]!]!;
    const capital = realm.capital === c && principal;
    const tier = settlementTier(pop);
    const o = this.origin(h);
    const has = (b: string) => county.buildings.includes(b as never);
    const n = houseCount(pop, county.buildings.length) + (capital ? 6 : 0);
    const L = this.layout(h);
    const { pts, extent } = this.outline(h, n);
    const ground = this.ground;

    if (lod === 0) {
      ground.poly(pts).fill({ color: URBAN, alpha: 0.8 }).stroke({ width: 0.8 / pxPerTile, color: INK, alpha: 0.5 });
      if (capital) ground.circle(o.x, o.y, Math.max(extent * 1.3, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }
    const onScreen = !view || (o.x + extent + 3 > view.x0 && o.x - extent - 3 < view.x1 && o.y + extent + 3 > view.y0 && o.y - extent - 3 < view.y1);
    const near = lod === 2 && onScreen;

    // Farmland around the town; farms double it. Striped strips like ploughed fields.
    const fields = Math.min(L.fieldSeeds.length, Math.round((has("farms") ? 2 : 1) * (4 + tier * 5)));
    let mill: { x: number; y: number } | null = null;
    for (let k = 0; k < fields; k++) {
      const f = L.fieldSeeds[k]!;
      const d = extent + (0.4 + f.r * (2 + tier * 0.5)) * S;
      const fx = o.x + Math.cos(f.a) * d;
      const fy = o.y + Math.sin(f.a) * d;
      if (!this.isLand(fx, fy)) continue;
      const s = (1 + tier * 0.12) * S;
      const fw = f.w * s;
      const fh = f.h * s;
      ground.poly(this.quad(fx, fy, f.rot, fw, fh)).fill({ color: f.color, alpha: 0.75 });
      if (near) {
        // Furrows along the strip.
        const c = Math.cos(f.rot), sn = Math.sin(f.rot);
        for (let j = -2; j <= 2; j++) {
          const ox = -sn * (j * fh) / 5.5;
          const oy = c * (j * fh) / 5.5;
          ground.moveTo(fx + ox - c * fw * 0.48, fy + oy - sn * fw * 0.48).lineTo(fx + ox + c * fw * 0.48, fy + oy + sn * fw * 0.48);
        }
        ground.stroke({ width: 0.025 * S, color: 0x000000, alpha: 0.12 });
        ground.poly(this.quad(fx, fy, f.rot, fw, fh)).stroke({ width: 0.03 * S, color: 0x4f5a32, alpha: 0.5 });
      }
      if (!mill && (has("farms") || tier >= 2) && k > 1) mill = { x: fx, y: fy - 0.5 * S };
    }
    // Urban ground and the roads leading out of town.
    ground.poly(pts).fill({ color: URBAN, alpha: 0.18 });
    for (const road of L.roads) {
      const len = Math.min(road.len * 0.5, extent + 2.5 * S);
      ground.moveTo(o.x, o.y).lineTo(o.x + Math.cos(road.a) * len, o.y + Math.sin(road.a) * len);
    }
    ground.stroke({ width: Math.max(0.1 * S, 1.4 / pxPerTile), color: ROAD, alpha: 0.85, cap: "round" });

    // Houses as pixel sprites: stone near the centre, timber outside.
    const step = near ? 1 : 2;
    for (let k = 0; k < n && k < L.plots.length; k += step) {
      const p = L.plots[k]!;
      const stone = p.d < (0.8 + tier * 0.3) * S;
      const name: SpriteName = stone ? "stone" : p.roof === 0 ? "houseBrown" : p.d > extent * 0.75 ? "cottage" : "house";
      this.place(name, p.x, p.y, p.rot, near ? 1 : 1.3, near);
      if (near && k % 7 === 3 && this.chimneys.length < 1200) this.chimneys.push(p.x, p.y - 0.12 * S);
    }

    // Walls hug the inner town (built walls, or any city): thick grey with a lit top.
    if (has("walls") || tier >= 3) {
      const inner = this.outline(h, Math.floor(n * 0.55)).pts;
      this.top.poly(inner).stroke({ width: Math.max(0.16 * S, 2.6 / pxPerTile), color: 0x6f7378, join: "round" });
      this.top.poly(inner).stroke({ width: Math.max(0.07 * S, 1.1 / pxPerTile), color: 0xb8bcc2, join: "round" });
    }
    if (mill && (near || tier >= 2)) this.place("windmill", mill.x, mill.y, 0, 1.5, near);

    if (!near) return;
    // Landmarks.
    if (has("barracks")) {
      const rd = L.roads[1] ?? L.roads[0]!;
      this.place("hall", o.x + Math.cos(rd.a + 0.5) * 0.9 * S, o.y + Math.sin(rd.a + 0.5) * 0.9 * S, rd.a, 1.1, true);
    }
    if (has("market")) {
      ground.circle(o.x + 0.05 * S, o.y + 0.25 * S, 0.42 * S).fill({ color: 0xe2d3ae, alpha: 0.9 });
      [0xb5487a, 0x2e8b57, 0xc8811e, 0x3d6a9a].forEach((col, k) => ground.rect(o.x + (-0.25 + k * 0.15) * S, o.y + 0.18 * S, 0.11 * S, 0.11 * S).fill(col));
    }
    if (has("stables")) {
      const rd = L.roads[2] ?? L.roads[0]!;
      const sx = o.x + Math.cos(rd.a + 0.3) * (extent + 0.6 * S);
      const sy = o.y + Math.sin(rd.a + 0.3) * (extent + 0.6 * S);
      ground.poly(this.quad(sx, sy, rd.a, 1.1 * S, 0.7 * S)).stroke({ width: 0.04 * S, color: 0x6b5a3e });
    }
    const landmark: SpriteName = county.kind === "castle" ? "keep" : county.kind === "temple" ? "church" : "hall";
    this.place(landmark, o.x, o.y - 0.1 * S, 0, 1.6 + tier * 0.15, true);
    if (capital) {
      const top = o.y - 1.3 * S;
      this.top.moveTo(o.x + 0.3 * S, o.y - 0.4 * S).lineTo(o.x + 0.3 * S, top).stroke({ width: 0.05 * S, color: INK });
      this.top.poly([o.x + 0.3 * S, top, o.x + 0.95 * S, top + 0.17 * S, o.x + 0.3 * S, top + 0.34 * S]).fill(realm.color).stroke({ width: 0.03 * S, color: INK });
    }
  }

  /** Place a pixel sprite (pooled), optionally with a soft drop shadow. */
  private place(name: SpriteName, x: number, y: number, rot: number, scale: number, shadow: boolean): void {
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
    s.alpha = 1;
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

  redrawSettlements(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null = null): void {
    const { state } = this;
    const lod = pxPerTile < LOD1 ? 0 : pxPerTile < LOD2 ? 1 : 2;
    const pops: number[] = [];
    let sig = `${lod}|`;
    let siteSig = "";
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      const county = state.counties[c]!;
      for (const h of county.holdings) siteSig += `${h.id},`;
      if (!owner || !county.holdings.length) {
        pops.push(0);
        continue;
      }
      const pop = countyPopulation(state, county);
      pops.push(pop);
      sig += `${c}:${owner}:${houseCount(pop, county.buildings.length)}:${county.kind.charAt(0)}${county.buildings.length}:${county.holdings.map((h) => (h.daysLeft > 0 ? "b" : h.kind.charAt(0))).join("")},`;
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
    // Near detail depends on what is on screen: rebuild when the view moves a lot.
    if (lod === 2 && view) sig += `v${Math.round(view.x0 / 40)},${Math.round(view.y0 / 40)}`;
    if (sig === this.signature) {
      this.scaleNames(pxPerTile);
      return;
    }
    this.signature = sig;
    this.ground.clear();
    this.used = 0;
    this.top.clear();
    this.chimneys = [];
    const pad = view ? { x0: view.x0 - 20, y0: view.y0 - 20, x1: view.x1 + 20, y1: view.y1 + 20 } : null;
    const live = new Set<number>();
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      const county = state.counties[c]!;
      if (!owner || !county.holdings.length) continue;
      const built = county.holdings.filter((h) => h.daysLeft <= 0);
      // Population lives mostly in the principal settlement.
      const weights = built.map((_, k) => (k === 0 ? 1 : 0.55));
      const wsum = weights.reduce((a, b) => a + b, 0) || 1;
      for (const h of county.holdings) {
        if (h.daysLeft > 0) {
          this.drawSite(h, lod, pxPerTile);
          continue;
        }
        const k = built.indexOf(h);
        const pop = (pops[c]! * weights[k]!) / wsum;
        const principal = k === 0;
        this.drawTown(c, h, principal, pop, lod, pxPerTile, pad);
        const tier = settlementTier(pop);
        const capital = principal && state.realms[owner]!.capital === c;
        if ((lod === 2 && (tier >= 1 || capital)) || (lod === 1 && (tier >= 3 || capital))) {
          live.add(h.id);
          let t = this.nameTexts.get(h.id);
          if (!t) {
            t = new Text({ text: "", style: nameStyle, resolution: 2 });
            t.anchor.set(0.5, 0);
            this.names.addChild(t);
            this.nameTexts.set(h.id, t);
          }
          const label = tier >= 2 ? `${h.name} · ${formatCount(pop)}` : h.name;
          if (t.text !== label) t.text = label;
          const o = this.origin(h);
          t.position.set(o.x, o.y + 0.5 * S);
          t.visible = true;
        }
      }
    }
    for (const [id, t] of this.nameTexts) if (!live.has(id)) t.visible = false;
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.visible = false;
    this.scaleNames(pxPerTile);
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
        g.circle(x + Math.sin(t * 0.8 + i + k) * 0.05 + phase * 0.12, y - rise, 0.06 + phase * 0.12).fill({ color: 0xeeeae2, alpha: 0.45 * (1 - phase) });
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
