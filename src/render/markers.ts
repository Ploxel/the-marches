// Urban sprawl (Phase 01.36, Crownage-style). Every held county's seat is a
// settlement with a real footprint in map units (1 tile = 4 km), so a great
// city visibly spreads across the land while hamlets stay specks — the map's
// scale stays readable. The footprint grows with population and with every
// building constructed; houses fill a fixed per-county layout from the
// centre outward, so towns grow smoothly instead of jumping.
//
// Level of detail by zoom (px per tile):
//   far  (< LOD1): an urban patch showing the real extent, capitals ringed;
//   mid  (< LOD2): roof clusters, main streets, farmland, walls;
//   near (≥ LOD2): every house, streets, walls with towers, the landmark
//                  (keep / hall / church), market plaza, barracks, paddock,
//                  names with population.
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { countyPopulation } from "../sim/game/counties";
import type { GameState } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { formatCount } from "./labels";

const INK = 0x2a1f14;
const ROOFS = [0x8a3b2a, 0x9c4a30, 0x7a3426, 0x6b5a3e, 0x857565];
const WALL = 0xe9dcc0;
const STONE = 0x7a6f62;
const STREET = 0xc9b48c;
const URBAN = 0x8e5e44;
const FIELDS = [0xb8b16a, 0x9fa85e, 0xc9b878, 0x8f9a55];
const TIER_POP = [300, 900, 2200, 5000];
const TIER_NAMES = ["Hamlet", "Village", "Town", "City", "Great city"];
const LOD1 = 1.4;
const LOD2 = 4;
const SLOTS = 360; // max houses per settlement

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

/** A county's fixed layout: house slots sorted centre-outward, streets, field plots. */
interface Layout {
  slots: { r: number; a: number; size: number; roof: number }[];
  streets: number[]; // angles
  fields: { r: number; a: number; w: number; h: number; rot: number; color: number }[];
  lobes: number[]; // radius modulation per 8 directions (irregular outline)
}

function makeLayout(county: number): Layout {
  const r = rng(county + 17);
  const lobes = Array.from({ length: 8 }, () => 0.75 + r() * 0.5);
  const slots: Layout["slots"] = [];
  for (let k = 0; k < SLOTS; k++) {
    slots.push({ r: Math.pow(r(), 0.8), a: r() * Math.PI * 2, size: 0.75 + r() * 0.5, roof: Math.floor(r() * ROOFS.length) });
  }
  slots.sort((p, q) => p.r - q.r);
  const nStreets = 4 + Math.floor(r() * 3);
  const base = r() * Math.PI * 2;
  const streets = Array.from({ length: nStreets }, (_, k) => base + (k / nStreets) * Math.PI * 2 + (r() - 0.5) * 0.5);
  const fields: Layout["fields"] = [];
  for (let k = 0; k < 40; k++) {
    // Fields in a loose ring outside the town, aligned along the radius like strip farming.
    const a = r() * Math.PI * 2;
    fields.push({ r: 1.08 + r() * 0.75, a, w: 0.8 + r() * 0.7, h: 0.45 + r() * 0.35, rot: a + (r() - 0.5) * 0.5, color: FIELDS[Math.floor(r() * FIELDS.length)]! });
  }
  return { slots, streets, fields, lobes };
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
  private art = new Graphics();
  private names = new Container();
  private nameTexts = new Map<number, Text>();
  private layouts = new Map<number, Layout>();
  readonly feedback = new Graphics();
  private signature = "";
  private pulseUntil = 0;

  constructor(private state: GameState, private tiles: WorldTiles) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.art, this.names);
  }

  private layout(c: number): Layout {
    let l = this.layouts.get(c);
    if (!l) this.layouts.set(c, (l = makeLayout(c)));
    return l;
  }

  private isLand(x: number, y: number): boolean {
    const W = this.state.world.width;
    const H = this.state.world.height;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
    return !this.state.world.water[this.tiles.cell[ty * W + tx]!];
  }

  /** Urban radius in tiles: grows with population and every building. */
  static radius(pop: number, buildings: number, capital: boolean, city: boolean): number {
    return (0.6 + Math.sqrt(pop) / 21) * (1 + 0.09 * buildings) * (capital ? 1.15 : 1) * (city ? 1.15 : 1);
  }

  private drawSettlement(g: Graphics, c: number, pop: number, lod: number, pxPerTile: number): void {
    const { state } = this;
    const county = state.counties[c]!;
    const realm = state.realms[state.countyOwner[c]!]!;
    const capital = realm.capital === c;
    const tier = settlementTier(pop);
    const seat = state.geo.counties[c]!.seat;
    const x = state.world.cx[seat]!;
    const y = state.world.cy[seat]!;
    const has = (b: string) => county.buildings.includes(b as never);
    const R = Markers.radius(pop, county.buildings.length, capital, county.kind === "city");
    const L = this.layout(c);
    const lobe = (a: number) => {
      const t = (((a / (Math.PI * 2)) * 8) % 8 + 8) % 8;
      const i = Math.floor(t);
      const f = t - i;
      return L.lobes[i]! * (1 - f) + L.lobes[(i + 1) % 8]! * f;
    };
    const at = (r: number, a: number): [number, number] => [x + Math.cos(a) * r * R * lobe(a), y + Math.sin(a) * r * R * lobe(a) * 0.8];

    // Farmland patchwork around the town (farms make it wide and rich).
    if (lod >= 1 && tier >= 1) {
      const n = Math.min(L.fields.length, (has("farms") ? 18 : 6) + tier * 4);
      for (let k = 0; k < n; k++) {
        const f = L.fields[k]!;
        const [fx, fy] = at(f.r, f.a);
        if (!this.isLand(fx, fy)) continue;
        const s = Math.max(0.3, R * 0.17);
        const cos = Math.cos(f.rot), sin = Math.sin(f.rot);
        const hw = (f.w * s) / 2, hh = (f.h * s) / 2;
        g.poly([
          fx - cos * hw + sin * hh, fy - sin * hw - cos * hh,
          fx + cos * hw + sin * hh, fy + sin * hw - cos * hh,
          fx + cos * hw - sin * hh, fy + sin * hw + cos * hh,
          fx - cos * hw - sin * hh, fy - sin * hw + cos * hh,
        ]).fill({ color: f.color, alpha: 0.6 }).stroke({ width: Math.max(0.03, 0.8 / pxPerTile), color: 0x4f5a32, alpha: 0.55 });
      }
    }

    // Urban patch: the real extent of the settlement.
    const outline: number[] = [];
    for (let k = 0; k < 24; k++) {
      const [px, py] = at(1, (k / 24) * Math.PI * 2);
      outline.push(px, py);
    }
    g.poly(outline).fill({ color: URBAN, alpha: lod === 0 ? 0.75 : 0.28 });
    if (lod === 0) {
      g.poly(outline).stroke({ width: 1 / pxPerTile, color: INK, alpha: 0.6 });
      if (capital) g.circle(x, y, Math.max(R * 1.35, 5 / pxPerTile)).stroke({ width: 1.5 / pxPerTile, color: realm.color, alpha: 0.95 });
      return;
    }

    // Main streets radiating from the centre.
    for (const a of L.streets) {
      const [sx, sy] = at(0.95, a);
      g.moveTo(x, y).lineTo(sx, sy);
    }
    g.stroke({ width: Math.max(0.08, R * 0.028), color: STREET, alpha: 0.85, cap: "round" });

    // Walls (built, or any city) with towers.
    if (has("walls") || tier >= 3) {
      const ring: number[] = [];
      for (let k = 0; k < 24; k++) {
        const [px, py] = at(0.62, (k / 24) * Math.PI * 2);
        ring.push(px, py);
      }
      g.poly(ring).stroke({ width: Math.max(0.1, R * 0.045), color: STONE });
      if (lod >= 2) {
        const towers = 4 + tier * 2;
        for (let k = 0; k < towers; k++) {
          const [px, py] = at(0.62, (k / towers) * Math.PI * 2);
          g.circle(px, py, Math.max(0.09, R * 0.035)).fill(STONE).stroke({ width: 0.03, color: INK });
        }
      }
    }

    // Houses: the first n layout slots, centre-outward (stable growth).
    const n = Math.min(SLOTS, Math.round(3 + pop / 45));
    const hs = Math.max(0.16, Math.min(0.42, R * 0.07));
    const step = lod >= 2 ? 1 : 3; // roof clusters at mid zoom
    for (let k = 0; k < n; k += step) {
      const s = L.slots[k]!;
      const [hx, hy] = at(s.r * 0.95, s.a);
      if (!this.isLand(hx, hy)) continue;
      const w = hs * s.size * (lod >= 2 ? 1 : 1.7);
      g.rect(hx - w / 2, hy - w * 0.35, w, w * 0.7).fill(ROOFS[s.roof]!);
      if (lod >= 2) g.rect(hx - w / 2, hy - w * 0.35, w, w * 0.7).stroke({ width: 0.025, color: INK, alpha: 0.7 });
    }

    if (lod < 2) return;
    const u = Math.max(0.28, R * 0.11); // landmark unit
    if (has("market")) {
      const [mx, my] = at(0.22, L.streets[0]! + 0.6);
      g.circle(mx, my, u * 0.9).fill(0xe2d3ae).stroke({ width: 0.03, color: INK, alpha: 0.6 });
      for (let k = 0; k < 4; k++) g.rect(mx - u * 0.6 + k * u * 0.35, my - u * 0.15, u * 0.25, u * 0.25).fill([0xb5487a, 0x2e8b57, 0xc8811e, 0x3d6a9a][k]!);
    }
    if (has("barracks")) {
      const [bx, by] = at(0.45, L.streets[1]! + 0.4);
      g.rect(bx - u * 1.1, by - u * 0.3, u * 2.2, u * 0.6).fill(0x6e5a48).stroke({ width: 0.03, color: INK });
    }
    if (has("stables")) {
      const [px, py] = at(1.15, L.streets[2] ?? 0);
      g.rect(px - u, py - u * 0.6, u * 2, u * 1.2).stroke({ width: 0.04, color: 0x6b5a3e });
    }
    if (county.kind === "castle") {
      g.rect(x - u * 0.6, y - u * 0.9, u * 1.2, u * 1.4).fill(STONE).stroke({ width: 0.04, color: INK });
      for (const m of [-0.6, -0.1, 0.4]) g.rect(x + m * u, y - u * 1.15, u * 0.2, u * 0.3).fill(STONE).stroke({ width: 0.03, color: INK });
    } else if (county.kind === "temple") {
      g.rect(x - u * 0.9, y - u * 0.3, u * 1.8, u * 0.7).fill(WALL).stroke({ width: 0.04, color: INK });
      g.poly([x + u * 0.4, y - u * 0.3, x + u * 0.65, y - u * 1.6, x + u * 0.9, y - u * 0.3]).fill(STONE).stroke({ width: 0.04, color: INK });
    } else {
      g.rect(x - u * 0.8, y - u * 0.45, u * 1.6, u * 0.9).fill(WALL).stroke({ width: 0.04, color: INK });
      g.poly([x - u, y - u * 0.4, x, y - u * 1.1, x + u, y - u * 0.4]).fill(0x8a3b2a).stroke({ width: 0.04, color: INK });
    }
    if (capital) {
      const fx = x + u * 0.1;
      const top = y - u * 2.4;
      g.moveTo(fx, y - u * 0.8).lineTo(fx, top).stroke({ width: 0.05, color: INK });
      g.poly([fx, top, fx + u * 1.1, top + u * 0.3, fx, top + u * 0.6]).fill(realm.color).stroke({ width: 0.03, color: INK });
    }
  }

  redrawSettlements(pxPerTile: number): void {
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
      sig += `${c}:${owner}:${Math.round(Math.sqrt(pop))}:${county.kind.charAt(0)}${county.buildings.length},`;
    }
    if (lod === 0) sig += `z${Math.round(Math.log2(pxPerTile) * 3)}`;
    if (sig === this.signature) {
      this.scaleNames(pxPerTile);
      return;
    }
    this.signature = sig;

    const g = this.art;
    g.clear();
    const live = new Set<number>();
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      if (!owner) continue;
      this.drawSettlement(g, c, pops[c]!, lod, pxPerTile);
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
        const seat = state.geo.counties[c]!.seat;
        const R = Markers.radius(pops[c]!, state.counties[c]!.buildings.length, capital, state.counties[c]!.kind === "city");
        t.position.set(state.world.cx[seat]!, state.world.cy[seat]! + R * 0.85 + 0.3);
        t.visible = true;
      }
    }
    for (const [c, t] of this.nameTexts) if (!live.has(c)) t.visible = false;
    this.scaleNames(pxPerTile);
  }

  /** Names keep a constant screen size. */
  scaleNames(pxPerTile: number): void {
    for (const t of this.nameTexts.values()) if (t.visible) t.scale.set(12 / 26 / pxPerTile);
  }

  /** Briefly ring a county seat in accent (valid) or red (invalid). */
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
