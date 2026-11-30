// Realm ownership as one RGBA canvas at tile resolution (D-12, Phase 01.36):
// translucent realm fill over the terrain with a stronger coloured band just
// inside realm borders (lines themselves are vector, see borders.ts), and a hatched
// tint on counties being settled. Only counties whose owner changed (and
// their neighbours) are repainted.
import type { GameState } from "../sim/game/types";
import { topLiege } from "../sim/game/territory";
import type { WorldTiles } from "../sim/world/world";

const KINGDOM_FILL_ALPHA = 118;
const PLAYER_FILL_ALPHA = 145;
const MINOR_FILL_ALPHA = 135;
const BAND = 3; // tiles of stronger colour inside realm borders
const BAND_ALPHA = 90;
const HOVER_BOOST = 45;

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
    if (changed.length) {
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
    const { state } = this;
    const W = state.world.width;
    const H = state.world.height;
    const data = this.img.data;
    const owner = state.countyOwner[county]!;
    const realm = owner ? state.realms[owner]! : null;
    const claim = !realm ? state.claims.find((c) => c.county === county) : undefined;
    const claimRealm = claim ? state.realms[claim.realm]! : null;
    // Vassal land wears the liege's colour; the vassal's own colour marks its inner band.
    const top = owner ? state.realms[topLiege(state, owner)]! : null;
    const [r, g, b] = rgb(top?.color ?? claimRealm?.color ?? 0x3a2c1c);
    const [vr, vg, vb] = rgb(realm?.color ?? 0);
    const isVassal = !!top && top !== realm;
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
}
