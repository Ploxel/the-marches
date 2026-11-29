// Settlements that grow with their county (Phase 01.36, Crownage-style):
// each held county's seat is drawn by population tier — hamlet, village,
// town, city, great city — as a cluster of houses that gains buildings,
// a church or keep, walls and towers as it grows. Holding kind shapes the
// centrepiece (keep / market hall / spire), capitals fly the realm banner,
// built walls show as a ring. Icons keep a constant on-screen size; small
// places hide when zoomed out and names appear when zoomed in.
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { countyPopulation } from "../sim/game/counties";
import type { GameState } from "../sim/game/types";
import { formatCount } from "./labels";

const INK = 0x2a1f14;
const ROOF = 0x8a3b2a;
const WALL = 0xe9dcc0;
const STONE = 0x6e6458;
/** One icon unit on screen: grows as you zoom in, so the far view stays clean. */
const unitPx = (pxPerTile: number) => Math.min(10, 4 + pxPerTile * 1.1);
const TIER_POP = [300, 900, 2200, 5000]; // hamlet < village < town < city < great city
const TIER_NAMES = ["Hamlet", "Village", "Town", "City", "Great city"];
const MIN_TIER_ZOOMED_OUT = 3;
const SHOW_ALL_AT = 1.6; // px per tile
const SHOW_SMALL_AT = 3; // px per tile: hamlets and villages appear
const NAMES_AT = 3.2; // px per tile

export function settlementTier(pop: number): number {
  let t = 0;
  while (t < TIER_POP.length && pop >= TIER_POP[t]!) t++;
  return t;
}
export const tierName = (t: number) => TIER_NAMES[t] ?? "Hamlet";

function rand(seed: number): () => number {
  let s = seed * 2654435761 >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
  readonly feedback = new Graphics();
  private signature = "";
  private pulseUntil = 0;

  constructor(private state: GameState) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
    this.settlements.addChild(this.art, this.names);
  }

  private house(g: Graphics, x: number, y: number, u: number, roof: number): void {
    g.rect(x - 0.55 * u, y - 0.1 * u, 1.1 * u, 0.85 * u).fill(WALL).stroke({ width: 0.18 * u, color: INK });
    g.poly([x - 0.75 * u, y - 0.05 * u, x, y - 0.75 * u, x + 0.75 * u, y - 0.05 * u]).fill(roof).stroke({ width: 0.18 * u, color: INK });
  }

  private tower(g: Graphics, x: number, y: number, u: number, h: number): void {
    g.rect(x - 0.45 * u, y - h * u, 0.9 * u, (h + 0.7) * u).fill(STONE).stroke({ width: 0.18 * u, color: INK });
    for (const m of [-0.45, -0.05, 0.3]) g.rect(x + m * u, y - (h + 0.3) * u, 0.18 * u, 0.32 * u).fill(STONE).stroke({ width: 0.12 * u, color: INK });
  }

  private drawSettlement(g: Graphics, c: number, x: number, y: number, u: number, tier: number, capital: boolean): void {
    const { state } = this;
    const county = state.counties[c]!;
    const realm = state.realms[state.countyOwner[c]!]!;
    const r = rand(c + 1);
    // Walls first (behind): a ring that grows with the settlement.
    if (county.buildings.includes("walls") || tier >= 3) {
      const rad = (1.3 + tier * 0.45) * u;
      g.circle(x, y + 0.2 * u, rad).fill({ color: WALL, alpha: 0.28 }).stroke({ width: 0.34 * u, color: STONE });
      // Wall towers around the ring.
      const towers = 3 + tier;
      for (let k = 0; k < towers; k++) {
        const a = (k / towers) * Math.PI * 2 + 0.4;
        g.circle(x + Math.cos(a) * rad, y + 0.2 * u + Math.sin(a) * rad, 0.3 * u).fill(STONE).stroke({ width: 0.12 * u, color: INK });
      }
    }
    // Houses scattered around the centre, more for bigger places.
    const houses = [1, 2, 4, 6, 9][tier]!;
    const spread = 0.7 + tier * 0.38;
    for (let k = 0; k < houses; k++) {
      const a = r() * Math.PI * 2;
      const d = (0.55 + r() * 0.6) * spread;
      this.house(g, x + Math.cos(a) * d * u, y + Math.sin(a) * d * 0.7 * u + 0.25 * u, u * (0.75 + r() * 0.2), r() < 0.25 ? 0x6b5a3e : ROOF);
    }
    // Centrepiece by holding kind.
    if (county.kind === "castle") {
      this.tower(g, x, y, u * (0.9 + tier * 0.12), 1.2 + tier * 0.25);
      if (tier >= 3) this.tower(g, x + 1.1 * u, y + 0.2 * u, u * 0.8, 1);
    } else if (county.kind === "temple") {
      g.rect(x - 0.6 * u, y - 0.4 * u, 1.2 * u, 1.1 * u).fill(WALL).stroke({ width: 0.18 * u, color: INK });
      g.poly([x - 0.32 * u, y - 0.4 * u, x, y - (1.6 + tier * 0.2) * u, x + 0.32 * u, y - 0.4 * u]).fill(STONE).stroke({ width: 0.18 * u, color: INK });
    } else {
      g.rect(x - 0.85 * u, y - 0.3 * u, 1.7 * u, 0.95 * u).fill(WALL).stroke({ width: 0.18 * u, color: INK });
      g.poly([x - 1 * u, y - 0.25 * u, x, y - (0.95 + tier * 0.12) * u, x + 1 * u, y - 0.25 * u]).fill(ROOF).stroke({ width: 0.18 * u, color: INK });
    }
    // Capital banner in the realm's colour.
    if (capital) {
      const fx = x + 0.15 * u;
      const top = y - (2.6 + tier * 0.25) * u;
      g.moveTo(fx, y - 0.4 * u).lineTo(fx, top).stroke({ width: 0.2 * u, color: INK });
      g.poly([fx, top, fx + 1.1 * u, top + 0.3 * u, fx, top + 0.65 * u]).fill(realm.color).stroke({ width: 0.14 * u, color: INK });
    }
  }

  redrawSettlements(pxPerTile: number): void {
    const { state } = this;
    const zoomKey = Math.round(Math.log2(pxPerTile) * 4);
    const pops: number[] = [];
    const tiers: number[] = [];
    for (let c = 0; c < state.countyOwner.length; c++) {
      if (!state.countyOwner[c]) {
        pops.push(0);
        tiers.push(-1);
        continue;
      }
      const pop = countyPopulation(state, state.counties[c]!);
      pops.push(pop);
      tiers.push(settlementTier(pop));
    }
    const sig = `${zoomKey}|${state.countyOwner.join(",")}|${tiers.join("")}|${state.counties.map((c) => c.kind.charAt(0) + c.buildings.length).join("")}`;
    if (sig === this.signature) return;
    this.signature = sig;
    const g = this.art;
    g.clear();
    const u = unitPx(pxPerTile) / pxPerTile;
    // Minimum tier drawn at this zoom (capitals always shown).
    const minTier = pxPerTile < SHOW_ALL_AT ? MIN_TIER_ZOOMED_OUT : pxPerTile < SHOW_SMALL_AT ? 2 : 0;
    const zoomedOut = pxPerTile < SHOW_ALL_AT;
    const showNames = pxPerTile >= NAMES_AT;
    const live = new Set<number>();
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      if (!owner) continue;
      const realm = state.realms[owner]!;
      const capital = realm.capital === c;
      const tier = tiers[c]!;
      if (!capital && tier < minTier) continue;
      const seat = state.geo.counties[c]!.seat;
      const x = state.world.cx[seat]!;
      const y = state.world.cy[seat]!;
      this.drawSettlement(g, c, x, y, u * (0.65 + tier * 0.18) * (zoomedOut ? 0.8 : 1), tier, capital);
      if (showNames && (tier >= 1 || capital)) {
        live.add(c);
        let t = this.nameTexts.get(c);
        if (!t) {
          t = new Text({ text: "", style: nameStyle, resolution: 2 });
          t.anchor.set(0.5, 0);
          this.names.addChild(t);
          this.nameTexts.set(c, t);
        }
        const label = tier >= 3 ? `${state.geo.counties[c]!.name} · ${formatCount(pops[c]!)}` : state.geo.counties[c]!.name;
        if (t.text !== label) t.text = label;
        t.scale.set((11 + tier) / 26 / pxPerTile);
        t.position.set(x, y + (1.2 + tier * 0.4) * u);
        t.visible = true;
      }
    }
    for (const [c, t] of this.nameTexts) if (!live.has(c)) t.visible = false;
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
