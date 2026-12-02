// Realm ownership as one RGBA canvas at tile resolution (D-12, Phase 01.36):
// translucent realm fill over the terrain with a stronger coloured band just
// inside realm borders (lines themselves are vector, see borders.ts), and a hatched
// tint on counties being settled. Only counties whose owner changed (and
// their neighbours) are repainted.
import { fieldsOf } from "../sim/game/fields";
import type { GameState } from "../sim/game/types";
import { topLiege } from "../sim/game/territory";
import { countyTax } from "../sim/game/economy";
import { GROUP_COLORS, casillaOutput, resourceKnown, resourceOf } from "../sim/game/resources";
import type { WorldTiles } from "../sim/world/world";

const KINGDOM_FILL_ALPHA = 118;
const PLAYER_FILL_ALPHA = 145;
const MINOR_FILL_ALPHA = 135;
const BAND = 3; // tiles of stronger colour inside realm borders
const BAND_ALPHA = 90;
const HOVER_BOOST = 45;

/** Map modes (v0.3): what the overlay colours counties by. */
export const MAP_MODES = ["political", "terrain", "land", "resources", "markets", "food", "soil", "sites", "population", "wealth", "development", "control"] as const;
export type MapMode = (typeof MAP_MODES)[number];
export const MAP_MODE_LABEL: Record<MapMode, string> = {
  political: "Political",
  terrain: "Terrain",
  land: "Land use",
  resources: "Resources",
  markets: "Markets",
  food: "Food",
  soil: "Soil",
  sites: "Good sites",
  population: "Population",
  wealth: "Wealth",
  development: "Development",
  control: "Control",
};
/** Data modes: value per county and how it reads in the legend. */
const DATA: Partial<Record<MapMode, { value: (s: GameState, c: number) => number; max: (vals: Float64Array) => number; unit: string }>> = {
  population: { value: (s, c) => s.counties[c]!.population, max: (v) => quantile(v, 0.97), unit: "people" },
  wealth: { value: (s, c) => countyTax(s, s.counties[c]!), max: (v) => quantile(v, 0.97), unit: "gold/month" },
  development: { value: (s, c) => s.counties[c]!.development, max: (v) => Math.max(10, quantile(v, 0.97)), unit: "" },
  control: { value: (s, c) => s.counties[c]!.control, max: () => 100, unit: "%" },
  // v0.5: how rich the soil is (fertility of the casilla), owned or not.
  soil: { value: (s, c) => s.geo.counties[c]!.fertility, max: (v) => quantile(v, 0.95), unit: "fertility" },
};
/** Modes that colour every casilla, not only those with a lord. */
const WORLD_MODES = new Set<MapMode>(["population", "soil"]);
/** Sequential ramp, pale straw → deep oxblood (readable over the terrain). */
const RAMP: [number, number, number][] = [[247, 236, 196], [240, 190, 110], [214, 120, 60], [160, 50, 40], [80, 16, 28]];
const DATA_ALPHA = 200;
const REPAINT_DAYS = 7;

function quantile(v: Float64Array, q: number): number {
  const sorted = Array.from(v).filter((x) => x > 0).sort((a, b) => a - b);
  return sorted.length ? Math.max(1, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!) : 1;
}

export function rampColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const k = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - k;
  const a = RAMP[k]!, b = RAMP[k + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function hsl(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

function rgb(color: number): [number, number, number] {
  return [(color >> 16) & 255, (color >> 8) & 255, color & 255];
}

export class TerritoryOverlay {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private dirty = true;
  private hovered = 0;
  /** Tile → county (-1 water). */
  readonly tileCounty: Int32Array;
  /** Tiles of each county, packed: countyTiles[offset[c] .. offset[c+1]). */
  private offset: Int32Array;
  private countyTiles: Int32Array;
  private claimSig = "";
  private occupied = new Int32Array(0);
  /** Top liege painted per county (D-68): repaint when fealty changes. */
  private top = new Int32Array(0);
  private mode: MapMode = "political";
  private values = new Float64Array(0);
  /** Top of the current data scale (legend). */
  scaleMax = 1;
  private paintedTick = -1;

  constructor(private state: GameState, tiles: WorldTiles) {
    const { width: W, height: H } = state.world;
    this.canvas = document.createElement("canvas");
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(W, H);
    const n = W * H;
    this.tileCounty = new Int32Array(n);
    const count = state.geo.count;
    const sizes = new Int32Array(count + 1);
    for (let i = 0; i < n; i++) {
      const c = state.geo.cellCounty[tiles.cell[i]!]!;
      this.tileCounty[i] = c;
      if (c >= 0) sizes[c + 1]!++;
    }
    this.offset = new Int32Array(count + 1);
    for (let c = 0; c < count; c++) this.offset[c + 1] = this.offset[c]! + sizes[c + 1]!;
    this.countyTiles = new Int32Array(this.offset[count]!);
    const fill = this.offset.slice();
    for (let i = 0; i < n; i++) {
      const c = this.tileCounty[i]!;
      if (c >= 0) this.countyTiles[fill[c]!++] = i;
    }
    for (let c = 0; c < count; c++) this.paintCounty(c);
  }

  get mapMode(): MapMode {
    return this.mode;
  }

  /** Legend for the current data mode, or null (political / terrain). */
  get legend(): { unit: string; max: number } | null {
    const d = DATA[this.mode];
    return d ? { unit: d.unit, max: this.scaleMax } : null;
  }

  /**
   * v0.5 (CK3 style): how deep into the feudal tree the political map colours.
   * 0 = top lieges only; 1 = their direct vassals; higher = every holder in its own colour.
   */
  private depth = 0;
  setDepth(depth: number): void {
    if (depth === this.depth) return;
    this.depth = depth;
    if (this.mode === "political") this.repaintAll();
  }

  /** The realm whose colour `owner`'s land wears at the current depth. */
  private shownRealm(owner: number): number {
    const chain = [owner];
    for (let guard = 0; guard < 8; guard++) {
      const l = this.state.realms[chain[chain.length - 1]!]?.liege ?? 0;
      if (!l || !this.state.realms[l]?.alive) break;
      chain.push(l);
    }
    return chain[Math.max(0, chain.length - 1 - this.depth)]!;
  }

  setMode(mode: MapMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.repaintAll();
  }

  /** Food mode: the town each cell feeds (−1 none), rebuilt on each repaint. */
  private foodTown = new Int32Array(0);
  private realmGranaries = new Map<number, number>();

  private repaintAll(): void {
    if (this.mode === "food") {
      const n = this.state.geo.count;
      this.foodTown = new Int32Array(n).fill(-1);
      this.realmGranaries.clear();
      for (let c = 0; c < n; c++) {
        const k = this.state.counties[c]!;
        if (!k.foodAcc) continue;
        const o = this.state.countyOwner[c]!;
        this.realmGranaries.set(o, (this.realmGranaries.get(o) ?? 0) + (k.food ?? 0));
        this.foodTown[c] = c;
        for (const f of fieldsOf(this.state, c)) this.foodTown[f] = c;
      }
    }
    const d = DATA[this.mode];
    const n = this.state.geo.count;
    if (d) {
      this.values = new Float64Array(n);
      for (let c = 0; c < n; c++) this.values[c] = this.state.countyOwner[c] || WORLD_MODES.has(this.mode) ? d.value(this.state, c) : 0;
      this.scaleMax = d.max(this.values);
    }
    for (let c = 0; c < n; c++) this.paintCounty(c);
    this.paintedTick = this.state.tick;
    this.dirty = true;
  }

  setHovered(realmId: number): void {
    if (realmId === this.hovered) return;
    const prev = this.hovered;
    this.hovered = realmId;
    const o = this.state.countyOwner;
    for (let c = 0; c < o.length; c++) {
      const t = o[c] ? topLiege(this.state, o[c]!) : 0;
      if ((prev && t === prev) || (realmId && t === realmId)) this.paintCounty(c);
    }
    this.dirty = true;
  }

  /** Drain state.changed and claim changes; returns true if the canvas needs uploading. */
  update(): boolean {
    const changed = this.state.changed.splice(0);
    const sig = this.state.claims.map((c) => `${c.county}:${c.realm}`).join(",");
    if (sig !== this.claimSig) {
      for (const part of [this.claimSig, sig]) for (const k of part.split(",")) if (k) changed.push(+k.split(":")[0]!);
      this.claimSig = sig;
    }
    // Occupations (D-57) change without ownership changes: diff them.
    if (this.occupied.length !== this.state.counties.length) this.occupied = new Int32Array(this.state.counties.length);
    for (const c of this.state.counties) {
      if (this.occupied[c.id] !== c.occupier) {
        this.occupied[c.id] = c.occupier;
        changed.push(c.id);
      }
    }
    if (this.top.length !== this.state.counties.length) this.top = new Int32Array(this.state.counties.length);
    const o = this.state.countyOwner;
    for (let c = 0; c < o.length; c++) {
      const t = o[c] ? topLiege(this.state, o[c]!) : 0;
      if (this.top[c] !== t) {
        this.top[c] = t;
        changed.push(c);
      }
    }
    if (this.mode !== "political") {
      // Data modes: repaint everything once a week of game time (cheap, ~1 pass over the tiles).
      if (this.state.tick - this.paintedTick >= REPAINT_DAYS || (changed.length && (this.mode === "terrain" || this.mode === "land"))) this.repaintAll();
    } else if (changed.length) {
      const todo = new Set<number>();
      for (const c of changed) {
        todo.add(c);
        for (const nb of this.state.geo.counties[c]!.neighbors) todo.add(nb);
      }
      for (const c of todo) this.paintCounty(c);
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.ctx.putImageData(this.img, 0, 0);
    this.dirty = false;
    return true;
  }

  private paintCounty(county: number): void {
    if (this.mode !== "political") return this.paintData(county);
    const { state } = this;
    const W = state.world.width;
    const H = state.world.height;
    const data = this.img.data;
    const owner = state.countyOwner[county]!;
    const realm = owner ? state.realms[owner]! : null;
    const claim = !realm ? state.claims.find((c) => c.county === county) : undefined;
    const claimRealm = claim ? state.realms[claim.realm]! : null;
    // Vassal land wears its liege's colour (at the zoom's depth); the vassal's own colour marks its inner band.
    const top = owner ? state.realms[this.shownRealm(owner)]! : null;
    const [r, g, b] = rgb(top?.color ?? claimRealm?.color ?? 0x3a2c1c);
    const [vr, vg, vb] = rgb(realm?.color ?? 0);
    // Far out (depth 0) vassal land is all liege colour, CK3 style; closer in, vassals show their own.
    const isVassal = !!top && top !== realm && this.depth > 0;
    const base = top
      ? top.kind === "minor" ? MINOR_FILL_ALPHA : top.kind === "player" ? PLAYER_FILL_ALPHA : KINGDOM_FILL_ALPHA
      : 0;
    const fillAlpha = base + (top && top.id === this.hovered ? HOVER_BOOST : 0);
    const occ = state.counties[county]!.occupier;
    const occRgb = occ && realm ? rgb(state.realms[occ]!.color) : null;
    const tc = this.tileCounty;
    const co = state.countyOwner;
    // Distance (in tiles, up to BAND) to the nearest tile of another owner:
    // land borders get a stronger inner band, coasts a lighter one.
    const otherOwner = (j: number) => {
      const cj = tc[j]!;
      return cj >= 0 && co[cj] !== owner;
    };
    for (let k = this.offset[county]!; k < this.offset[county + 1]!; k++) {
      const i = this.countyTiles[k]!;
      const x = i % W;
      const y = (i / W) | 0;
      let band = 0;
      if (realm) {
        for (let d = 1; d <= BAND && !band; d++) {
          if ((x >= d && otherOwner(i - d)) || (x < W - d && otherOwner(i + d)) ||
              (y >= d && otherOwner(i - d * W)) || (y < H - d && otherOwner(i + d * W))) band = BAND + 1 - d;
        }
      }
      const p = i * 4;
      if (occRgb && (x - y + 9999) % 7 < 3) {
        // Occupied: bold stripes in the occupier's colour over the owner's fill.
        data[p] = occRgb[0];
        data[p + 1] = occRgb[1];
        data[p + 2] = occRgb[2];
        data[p + 3] = band ? 210 : 150;
      } else if (realm && band && isVassal) {
        const t = band / BAND;
        data[p] = vr;
        data[p + 1] = vg;
        data[p + 2] = vb;
        data[p + 3] = Math.min(255, fillAlpha + (BAND_ALPHA - 15) * t);
      } else if (realm && band) {
        const t = band / BAND; // 1 at the border, fading inward
        data[p] = r * (1 - 0.18 * t);
        data[p + 1] = g * (1 - 0.18 * t);
        data[p + 2] = b * (1 - 0.18 * t);
        data[p + 3] = Math.min(255, fillAlpha + BAND_ALPHA * t);
      } else if (claimRealm) {
        // Being settled: diagonal hatching in the settler's colour.
        const on = (x + y) % 6 < 2;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = on ? 120 : 25;
      } else if (isVassal && (x - y + 9999) % 5 === 0) {
        // Vassal land (v0.2): fine hatching in the vassal's own colour over the liege's fill.
        data[p] = vr;
        data[p + 1] = vg;
        data[p + 2] = vb;
        data[p + 3] = Math.min(255, fillAlpha + 45);
      } else {
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = fillAlpha;
      }
    }
  }

  /** Data modes: one colour per county from the ramp; terrain mode clears the overlay. */
  private paintData(county: number): void {
    const data = this.img.data;
    let r = 0, g = 0, b = 0, a = 0;
    if (this.mode === "resources") {
      // v0.5: each casilla's resource by group; hidden ones unknown until settled; brighter where worked.
      const res = resourceOf(this.state, county);
      if (!res) [r, g, b, a] = [40, 34, 28, 110];
      else if (!resourceKnown(this.state, county)) [r, g, b, a] = [70, 62, 54, 140];
      else {
        [r, g, b] = GROUP_COLORS[res.group];
        a = casillaOutput(this.state, county) > 0 ? 235 : 170;
      }
    } else if (this.mode === "markets") {
      // v0.5: each market region in its own colour; the market towns stand out.
      const m = this.state.cellMarket?.[county] ?? -1;
      if (m < 0) [r, g, b, a] = [40, 34, 28, 90];
      else if (this.state.markets![m]!.centre === county) [r, g, b, a] = [255, 214, 90, 255];
      else {
        [r, g, b] = hsl((m * 137.5) % 360, 0.55, 0.5);
        a = this.state.countyOwner[county] ? 175 : 110;
      }
    } else if (this.mode === "food") {
      // v0.5: months of food in each town's granary (its fields share its colour); famine in red.
      const t = this.foodTown[county] ?? -1;
      const k = t >= 0 ? this.state.counties[t]! : null;
      const owner = this.state.realms[this.state.countyOwner[county]!];
      if (!k?.foodAcc && owner?.foodAcc?.eaten) {
        // Land no town feeds from: the realm's stores, dimmer.
        const months = ((owner.food ?? 0) + (this.realmGranaries.get(owner.id) ?? 0)) / owner.foodAcc.eaten;
        const f = Math.min(1, months / 4);
        [r, g, b, a] = owner.foodAcc.missing > 0 ? [200, 40, 30, 150] : [Math.round(220 - 150 * f), Math.round(150 + 40 * f), Math.round(60 - 10 * f), 130];
      } else if (!k?.foodAcc) [r, g, b, a] = [40, 34, 28, this.state.countyOwner[county] ? 110 : 70];
      else if ((k.hunger ?? 0) > 0.01) [r, g, b, a] = [200, 40, 30, 230];
      else {
        const months = (k.food ?? 0) / Math.max(1, k.foodAcc.eaten);
        const f = Math.min(1, months / 4);
        [r, g, b, a] = [Math.round(220 - 150 * f), Math.round(150 + 40 * f), Math.round(60 - 10 * f), t === county ? 240 : 190];
      }
    } else if (this.mode === "sites") {
      // v0.5 good sites by what they offer: harbour blue, river teal, ore grey, rich soil green; plain land dim.
      const f = this.state.sites?.[county] ?? 0;
      if (!(f & 1)) [r, g, b, a] = [40, 34, 28, 110];
      else if (f & 4) [r, g, b, a] = [60, 110, 190, 210];
      else if (f & 2) [r, g, b, a] = [60, 160, 150, 210];
      else if (f & 32) [r, g, b, a] = [130, 130, 140, 210];
      else [r, g, b, a] = [110, 170, 70, 210];
    } else if (this.mode === "land") {
      // v0.5 land use: towns, castles, worked fields, fields being cleared, unworked land (owned), unclaimed.
      const c = this.state.counties[county]!;
      const standing = c.holdings.filter((h) => h.daysLeft <= 0);
      if (standing.some((h) => h.kind !== "castle")) [r, g, b, a] = [176, 52, 40, 220];
      else if (standing.length) [r, g, b, a] = [90, 90, 110, 220];
      else if (c.worked) [r, g, b, a] = [214, 178, 60, 200];
      else if (c.fieldWorks || c.holdings.length) [r, g, b, a] = [150, 190, 120, 180];
      else if (this.state.countyOwner[county]) [r, g, b, a] = [92, 110, 70, 120];
      else [r, g, b, a] = [40, 34, 28, 90];
    } else if (this.mode !== "terrain") {
      const v = this.values[county] ?? 0;
      if (v > 0) {
        [r, g, b] = rampColor(v / this.scaleMax);
        a = DATA_ALPHA;
      } else {
        [r, g, b, a] = [40, 34, 28, 120]; // nobody's land / nothing to show
      }
    }
    for (let k = this.offset[county]!; k < this.offset[county + 1]!; k++) {
      const p = this.countyTiles[k]! * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }
  }
}
