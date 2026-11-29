// Realm ownership as one RGBA canvas (D-12): translucent fill over the
// terrain plus a thin darker border wherever the neighbour has another
// owner. Each tile is SUB×SUB texels so borders stay thin when zoomed.
// Only tiles that changed (and their neighbours) are repainted.
import type { GameState } from "../sim/game/types";

export const SUB = 4;
const KINGDOM_FILL_ALPHA = 120;
const MINOR_FILL_ALPHA = 140;
const PLAYER_FILL_ALPHA = 150;
const BORDER_ALPHA = 235;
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

  constructor(private state: GameState) {
    const { width, height } = state.map;
    this.canvas = document.createElement("canvas");
    this.canvas.width = width * SUB;
    this.canvas.height = height * SUB;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    this.repaintAll();
  }

  setHovered(realmId: number): void {
    if (realmId === this.hovered) return;
    const prev = this.hovered;
    this.hovered = realmId;
    const { owner } = this.state;
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] === prev || owner[i] === realmId) this.paintTile(i);
    }
    this.dirty = true;
  }

  repaintAll(): void {
    for (let i = 0; i < this.state.owner.length; i++) this.paintTile(i);
    this.dirty = true;
  }

  /** Drain state.changed; returns true if the canvas needs uploading. */
  update(): boolean {
    const changed = this.state.changed.splice(0);
    if (changed.length) {
      const w = this.state.map.width;
      const n = this.state.owner.length;
      for (const i of changed) {
        this.paintTile(i);
        if (i % w > 0) this.paintTile(i - 1);
        if (i % w < w - 1) this.paintTile(i + 1);
        if (i - w >= 0) this.paintTile(i - w);
        if (i + w < n) this.paintTile(i + w);
      }
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.ctx.putImageData(this.img, 0, 0);
    this.dirty = false;
    return true;
  }

  private paintTile(i: number): void {
    const { owner } = this.state;
    const w = this.state.map.width;
    const h = this.state.map.height;
    const o = owner[i]!;
    const x = i % w;
    const y = (i / w) | 0;
    const data = this.img.data;
    const stride = w * SUB;

    if (o === 0) {
      for (let sy = 0; sy < SUB; sy++) {
        const row = ((y * SUB + sy) * stride + x * SUB) * 4;
        for (let sx = 0; sx < SUB; sx++) data[row + sx * 4 + 3] = 0;
      }
      return;
    }

    const realm = this.state.realms[o]!;
    const minor = realm.kind === "minor";
    const [r, g, b] = rgb(realm.color);
    const base = minor ? MINOR_FILL_ALPHA : realm.kind === "player" ? PLAYER_FILL_ALPHA : KINGDOM_FILL_ALPHA;
    const fillAlpha = base + (o === this.hovered ? HOVER_BOOST : 0);
    const dark = minor ? 0.45 : 0.6;
    const left = x === 0 || owner[i - 1] !== o;
    const right = x === w - 1 || owner[i + 1] !== o;
    const top = y === 0 || owner[i - w] !== o;
    const bottom = y === h - 1 || owner[i + w] !== o;

    for (let sy = 0; sy < SUB; sy++) {
      const row = ((y * SUB + sy) * stride + x * SUB) * 4;
      for (let sx = 0; sx < SUB; sx++) {
        const p = row + sx * 4;
        const edge =
          (left && sx === 0) || (right && sx === SUB - 1) || (top && sy === 0) || (bottom && sy === SUB - 1);
        if (edge) {
          data[p] = r * dark;
          data[p + 1] = g * dark;
          data[p + 2] = b * dark;
          data[p + 3] = BORDER_ALPHA;
        } else {
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = fillAlpha;
        }
      }
    }
  }
}
