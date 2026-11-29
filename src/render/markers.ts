// Living settlements (Phase 01.36, Crownage-style urban sprawl).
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
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { countyPopulation } from "../sim/game/counties";
import type { GameState } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";

const INK = 0x2a1f14;
const WALLS_TIMBER = 0xe4d3b0;
const WALLS_STONE = 0xcfc6b6;
const ROOF_TIMBER = [0x8a3b2a, 0x9c4a30, 0x7a3426, 0x8f5a3a];
const ROOF_STONE = [0x5f6670, 0x6e6a66, 0x57524e];
const STONE = 0x7a6f62;
const ROAD = 0xb59a6c;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55, 0xa89a5a];
const TIER_POP = [300, 900, 2200, 5000];
const TIER_NAMES = ["Hamlet", "Village", "Town", "City", "Great city"];
const LOD1 = 1.4;
const LOD2 = 4;
const PLOT = 0.42; // tiles between plots along a road (~1.7 km, exaggerated so towns read)
const MAX_PLOTS = 520;

export function settlementTier(pop: number): number {
  let t = 0;
  while (t < TIER_POP.length && pop >= TIER_POP[t]!) t++;
  return t;
}
export const tierName = (t: number) => TIER_NAMES[t] ?? "Hamlet";

/** Darken a colour by factor k. */
function shade(color: number, k: number): number {
  return (Math.round(((color >> 16) & 255) * k) << 16) | (Math.round(((color >> 8) & 255) * k) << 8) | Math.round((color & 255) * k);
}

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
  private art = new Graphics(); // houses and landmarks
  private smoke = new Graphics();
  private names = new Container();
  private nameTexts = new Map<number, Text>();
  private layouts = new Map<number, Layout>();
  private chimneys: number[] = []; // x, y pairs of smoking houses on screen
  readonly feedback = new Graphics();
  private signature = "";
  private pulseUntil = 0;

  constructor(private state: GameState, private tiles: WorldTiles) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.ground, this.art, this.smoke, this.names);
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

  /** The county's fixed town plan: ribbons along roads to neighbours, plus infill. */
  private layout(c: number): Layout {
    const cached = this.layouts.get(c);
    if (cached) return cached;
    const r = rng(c + 101);
    const o = this.seat(c);
    const roads = this.state.geo.counties[c]!.neighbors
      .map((nb) => {
        const t = this.seat(nb);
        return { a: Math.atan2(t.y - o.y, t.x - o.x), len: Math.hypot(t.x - o.x, t.y - o.y) };
      })
      .sort((p, q) => p.len - q.len)
      .slice(0, 5);
    if (!roads.length) roads.push({ a: r() * Math.PI * 2, len: 10 });
    const plots: Plot[] = [];
    const tryPlot = (x: number, y: number, rot: number, key: number, d: number) => {
      if (!this.isLand(x, y)) return;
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
          const off = 0.3 + r() * 0.08;
          const px = x + Math.cos(a + (side * Math.PI) / 2) * off;
          const py = y + Math.sin(a + (side * Math.PI) / 2) * off;
          // Main roads (nearest neighbours) build up first.
          tryPlot(px, py, a, k * PLOT * (0.75 + ri * 0.08) + r() * 0.15, k * PLOT);
        }
      }
    });
    // Infill: blocks around the centre, aligned with the nearest road.
    for (let k = 0; k < 260; k++) {
      const d = Math.sqrt(r()) * 5.5;
      const ang = r() * Math.PI * 2;
      const near = roads.reduce((best, rd) => (Math.abs(Math.sin(rd.a - ang)) < Math.abs(Math.sin(best.a - ang)) ? rd : best), roads[0]!);
      if (d < 0.4) continue; // keep the market square open
      tryPlot(o.x + Math.cos(ang) * d, o.y + Math.sin(ang) * d * 0.85, near.a + (r() < 0.5 ? 0 : Math.PI / 2), d * 1.25 + r() * 0.3, d);
    }
    plots.sort((p, q) => p.key - q.key);
    const fieldSeeds = Array.from({ length: 48 }, () => {
      const a = r() * Math.PI * 2;
      return { a, r: r(), w: 0.7 + r() * 0.8, h: 0.35 + r() * 0.3, rot: a + (r() - 0.5) * 0.6, color: FIELDS[Math.floor(r() * FIELDS.length)]! };
    });
    const layout = { plots: plots.slice(0, MAX_PLOTS), roads, fieldSeeds };
    this.layouts.set(c, layout);
    return layout;
  }

  /** Farthest revealed house in each of 16 directions → the town's outline. */
  private outline(c: number, n: number): { pts: number[]; extent: number } {
    const L = this.layout(c);
    const o = this.seat(c);
    const reach = new Array(16).fill(0.35);
    let extent = 0.35;
    for (let k = 0; k < n && k < L.plots.length; k++) {
      const p = L.plots[k]!;
      const a = Math.atan2(p.y - o.y, p.x - o.x);
      const b = ((Math.round((a / (Math.PI * 2)) * 16) % 16) + 16) % 16;
      const d = Math.hypot(p.x - o.x, p.y - o.y) + 0.2;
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

  /** A house seen from above at a slight angle: shadow, walls, two-tone pitched roof. */
  private house(g: Graphics, p: Plot, w: number, stone: boolean, detailed: boolean): void {
    const len = w * (1.25 + p.size * 0.35);
    const dep = w * 0.75;
    if (detailed) g.poly(this.quad(p.x + w * 0.18, p.y + w * 0.22, p.rot, len, dep)).fill({ color: 0x000000, alpha: 0.22 });
    const roofs = stone ? ROOF_STONE : ROOF_TIMBER;
    const roof = roofs[p.roof % roofs.length]!;
    if (!detailed) {
      g.poly(this.quad(p.x, p.y, p.rot, len, dep)).fill(roof);
      return;
    }
    g.poly(this.quad(p.x, p.y, p.rot, len, dep)).fill(stone ? WALLS_STONE : WALLS_TIMBER);
    // Roof halves either side of the ridge (light side / shade side).
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const nx = -s * dep * 0.22, ny = c * dep * 0.22;
    g.poly(this.quad(p.x - nx, p.y - ny, p.rot, len * 0.96, dep * 0.44)).fill(roof);
    g.poly(this.quad(p.x + nx, p.y + ny, p.rot, len * 0.96, dep * 0.44)).fill(shade(roof, 0.76));
    g.moveTo(p.x - c * len * 0.48, p.y - s * len * 0.48).lineTo(p.x + c * len * 0.48, p.y + s * len * 0.48).stroke({ width: w * 0.08, color: INK, alpha: 0.55 });
  }

  private drawTown(c: number, pop: number, lod: number, pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null): void {
    const { state } = this;
    const county = state.counties[c]!;
    const realm = state.realms[state.countyOwner[c]!]!;
    const capital = realm.capital === c;
    const tier = settlementTier(pop);
    const o = this.seat(c);
    const has = (b: string) => county.buildings.includes(b as never);
    const n = houseCount(pop, county.buildings.length) + (capital ? 6 : 0);
    const L = this.layout(c);
    const { pts, extent } = this.outline(c, n);
    const ground = this.ground;
    const art = this.art;

    if (lod === 0) {
      ground.poly(pts).fill({ color: URBAN, alpha: 0.8 }).stroke({ width: 0.8 / pxPerTile, color: INK, alpha: 0.5 });
      if (capital) ground.circle(o.x, o.y, Math.max(extent * 1.3, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }
    const onScreen = !view || (o.x + extent + 3 > view.x0 && o.x - extent - 3 < view.x1 && o.y + extent + 3 > view.y0 && o.y - extent - 3 < view.y1);
    const near = lod === 2 && onScreen;

    // Farmland around the town; farms double it.
    const fields = Math.min(L.fieldSeeds.length, Math.round((has("farms") ? 2 : 1) * (4 + tier * 5)));
    for (let k = 0; k < fields; k++) {
      const f = L.fieldSeeds[k]!;
      const d = extent + 0.4 + f.r * (2 + tier * 0.5);
      const fx = o.x + Math.cos(f.a) * d;
      const fy = o.y + Math.sin(f.a) * d;
      if (!this.isLand(fx, fy)) continue;
      const s = 1 + tier * 0.12;
      ground.poly(this.quad(fx, fy, f.rot, f.w * s, f.h * s)).fill({ color: f.color, alpha: 0.6 });
      if (near) ground.poly(this.quad(fx, fy, f.rot, f.w * s, f.h * s)).stroke({ width: 0.03, color: 0x4f5a32, alpha: 0.55 });
    }
    // Urban ground and the roads leading out of town.
    ground.poly(pts).fill({ color: URBAN, alpha: 0.22 });
    for (const road of L.roads) {
      const len = Math.min(road.len * 0.5, extent + 1.5);
      ground.moveTo(o.x, o.y).lineTo(o.x + Math.cos(road.a) * len, o.y + Math.sin(road.a) * len);
    }
    ground.stroke({ width: Math.max(0.07, 1.2 / pxPerTile), color: ROAD, alpha: 0.9, cap: "round" });

    // Walls hug the inner town (built walls, or any city).
    if (has("walls") || tier >= 3) {
      const inner = this.outline(c, Math.floor(n * 0.55)).pts;
      ground.poly(inner).stroke({ width: Math.max(0.09, 1.6 / pxPerTile), color: STONE, join: "round" });
      if (near) for (let i = 0; i < inner.length; i += 4) art.circle(inner[i]!, inner[i + 1]!, 0.1).fill(STONE).stroke({ width: 0.025, color: INK });
    }

    // Houses: stone near the centre, timber outside; mid zoom shows roofs only.
    const w = 0.27;
    const step = near ? 1 : 2;
    for (let k = 0; k < n && k < L.plots.length; k += step) {
      const p = L.plots[k]!;
      const stone = p.d < 0.7 + tier * 0.25;
      this.house(art, p, near ? w : w * 1.4, stone, near);
      if (near && k % 7 === 3 && this.chimneys.length < 1200) this.chimneys.push(p.x, p.y - w * 0.4);
    }

    if (!near) return;
    const u = 0.4 + tier * 0.07; // landmark unit, tiles
    if (has("market")) {
      art.circle(o.x + 0.05, o.y + 0.12, u * 0.7).fill(0xe2d3ae).stroke({ width: 0.02, color: INK, alpha: 0.5 });
      [0xb5487a, 0x2e8b57, 0xc8811e, 0x3d6a9a].forEach((col, k) => art.rect(o.x - u * 0.45 + k * u * 0.25, o.y + 0.05, u * 0.18, u * 0.18).fill(col));
    }
    if (has("barracks")) {
      const rd = L.roads[1] ?? L.roads[0]!;
      const bx = o.x + Math.cos(rd.a + 0.5) * 0.6;
      const by = o.y + Math.sin(rd.a + 0.5) * 0.6;
      art.poly(this.quad(bx, by, rd.a, u * 2.2, u * 0.6)).fill(0x6e5a48).stroke({ width: 0.025, color: INK });
    }
    if (has("stables")) {
      const rd = L.roads[2] ?? L.roads[0]!;
      const sx = o.x + Math.cos(rd.a + 0.3) * (extent + 0.4);
      const sy = o.y + Math.sin(rd.a + 0.3) * (extent + 0.4);
      art.poly(this.quad(sx, sy, rd.a, u * 2, u * 1.3)).stroke({ width: 0.03, color: 0x6b5a3e });
    }
    // Landmark at the centre.
    if (county.kind === "castle") {
      art.rect(o.x - u * 0.55 + 0.05, o.y - u * 0.8 + 0.06, u * 1.1, u * 1.3).fill({ color: 0x000000, alpha: 0.22 });
      art.rect(o.x - u * 0.55, o.y - u * 0.8, u * 1.1, u * 1.3).fill(STONE).stroke({ width: 0.03, color: INK });
      for (const m of [-0.55, -0.1, 0.35]) art.rect(o.x + m * u, o.y - u * 1.02, u * 0.2, u * 0.26).fill(STONE).stroke({ width: 0.02, color: INK });
    } else if (county.kind === "temple") {
      art.rect(o.x - u * 0.8, o.y - u * 0.25, u * 1.6, u * 0.6).fill(WALLS_STONE).stroke({ width: 0.03, color: INK });
      art.poly([o.x + u * 0.45, o.y - u * 0.25, o.x + u * 0.65, o.y - u * 1.4, o.x + u * 0.85, o.y - u * 0.25]).fill(STONE).stroke({ width: 0.03, color: INK });
    } else {
      art.rect(o.x - u * 0.7, o.y - u * 0.4, u * 1.4, u * 0.8).fill(WALLS_STONE).stroke({ width: 0.03, color: INK });
      art.poly([o.x - u * 0.85, o.y - u * 0.35, o.x, o.y - u, o.x + u * 0.85, o.y - u * 0.35]).fill(0x8a3b2a).stroke({ width: 0.03, color: INK });
    }
    if (capital) {
      const top = o.y - u * 2.2;
      art.moveTo(o.x, o.y - u * 0.7).lineTo(o.x, top).stroke({ width: 0.035, color: INK });
      art.poly([o.x, top, o.x + u, top + u * 0.28, o.x, top + u * 0.56]).fill(realm.color).stroke({ width: 0.02, color: INK });
    }
  }

  redrawSettlements(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number } | null = null): void {
    const { state } = this;
    const lod = pxPerTile < LOD1 ? 0 : pxPerTile < LOD2 ? 1 : 2;
    const pops: number[] = [];
    let sig = `${lod}|`;
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      if (!owner) {
        pops.push(0);
        continue;
      }
      const county = state.counties[c]!;
      const pop = countyPopulation(state, county);
      pops.push(pop);
      sig += `${c}:${owner}:${houseCount(pop, county.buildings.length)}:${county.kind.charAt(0)}${county.buildings.length},`;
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
    this.art.clear();
    this.chimneys = [];
    const pad = view ? { x0: view.x0 - 20, y0: view.y0 - 20, x1: view.x1 + 20, y1: view.y1 + 20 } : null;
    const live = new Set<number>();
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      if (!owner) continue;
      this.drawTown(c, pops[c]!, lod, pxPerTile, pad);
      const tier = settlementTier(pops[c]!);
      const capital = state.realms[owner]!.capital === c;
      if ((lod === 2 && (tier >= 1 || capital)) || (lod === 1 && (tier >= 3 || capital))) {
        live.add(c);
        let t = this.nameTexts.get(c);
        if (!t) {
          t = new Text({ text: "", style: nameStyle, resolution: 2 });
          t.anchor.set(0.5, 0);
          this.names.addChild(t);
          this.nameTexts.set(c, t);
        }
        const name = state.geo.counties[c]!.name;
        const label = tier >= 2 ? `${name} · ${formatCount(pops[c]!)}` : name;
        if (t.text !== label) t.text = label;
        const o = this.seat(c);
        t.position.set(o.x, o.y + 0.5);
        t.visible = true;
      }
    }
    for (const [c, t] of this.nameTexts) if (!live.has(c)) t.visible = false;
    this.scaleNames(pxPerTile);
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
