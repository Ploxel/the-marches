// Rivers as tiles (v0.2). From afar a river is a run of blue map tiles; up
// close each river tile shows the water strip inside it, at subcell
// resolution (sim/world/subcells.ts), so nothing on the map is ever cut in
// half by a river line: what is drawn is exactly what is water.
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { SUB, type SubGrid } from "../sim/world/subcells";
import type { World, WorldTiles } from "../sim/world/world";

/** Depth colour code by river size class: 1 shallow (wadeable), 2 medium, 3 deep. */
// v0.8: the lakes' own blues (terrainTexture LAKE bands), so a river runs into a lake in the same water.
const RIVER = [0, 0x7096aa, 0x6488a0, 0x587a94];
const BANK = 0x3d5f7c;
/** From this zoom (px per tile) the subcell strips replace the tile pixels. */
export const RIVER_NEAR = 24;

export class RiverLayer {
  readonly container = new Container();
  private far: Sprite;
  private near = new Graphics();
  private viewKey = "";

  constructor(private world: World, private tiles: WorldTiles, private grid: SubGrid) {
    const W = world.width, H = world.height;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      if (!tiles.river[i] || world.water[tiles.cell[i]!]) continue;
      const p = i * 4;
      const col = RIVER[Math.min(3, tiles.river[i]!)]!;
      img.data[p] = (col >> 16) & 255;
      img.data[p + 1] = (col >> 8) & 255;
      img.data[p + 2] = col & 255;
      img.data[p + 3] = 235;
    }
    ctx.putImageData(img, 0, 0);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = "nearest";
    this.far = new Sprite(tex);
    this.container.addChild(this.far, this.near);
    this.container.eventMode = "none";
  }

  /** Per frame: tile pixels from afar, subcell strips for the river tiles on screen up close. */
  update(pxPerTile: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    const close = pxPerTile >= RIVER_NEAR;
    this.far.visible = !close;
    this.near.visible = close;
    if (!close) return;
    const x0 = Math.max(0, Math.floor(view.x0) - 1), y0 = Math.max(0, Math.floor(view.y0) - 1);
    const x1 = Math.min(this.world.width - 1, Math.ceil(view.x1) + 1), y1 = Math.min(this.world.height - 1, Math.ceil(view.y1) + 1);
    const key = `${x0},${y0},${x1},${y1},${pxPerTile / SUB >= 2}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    const g = this.near;
    g.clear();
    const s = 1 / SUB;
    for (let cls = 1; cls <= 3; cls++) {
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (Math.min(3, this.tiles.river[ty * this.world.width + tx]!) !== cls) continue;
          const mask = this.grid.riverMask(tx, ty);
          if (!mask) continue;
          // One rectangle per run of water subcells in each row.
          for (let sy = 0; sy < SUB; sy++) {
            let run = -1;
            for (let sx = 0; sx <= SUB; sx++) {
              const wet = sx < SUB && mask[sy * SUB + sx] === 1;
              if (wet && run < 0) run = sx;
              if (!wet && run >= 0) {
                g.rect(tx + run * s, ty + sy * s, (sx - run) * s, s);
                run = -1;
              }
            }
          }
        }
      }
      g.fill(RIVER[cls]!);
    }
    // A darker bank line where water meets land, once a subcell is a couple of pixels across.
    if (pxPerTile / SUB < 2) return;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const mask = this.grid.riverMask(tx, ty);
        if (!mask) continue;
        for (let sy = 0; sy < SUB; sy++) {
          for (let sx = 0; sx < SUB; sx++) {
            if (!mask[sy * SUB + sx]) continue;
            const gx = tx * SUB + sx, gy = ty * SUB + sy;
            const x = tx + sx * s, y = ty + sy * s;
            if (!this.grid.isWaterSub(gx - 1, gy)) g.moveTo(x, y).lineTo(x, y + s);
            if (!this.grid.isWaterSub(gx + 1, gy)) g.moveTo(x + s, y).lineTo(x + s, y + s);
            if (!this.grid.isWaterSub(gx, gy - 1)) g.moveTo(x, y).lineTo(x + s, y);
            if (!this.grid.isWaterSub(gx, gy + 1)) g.moveTo(x, y + s).lineTo(x + s, y + s);
          }
        }
      }
    }
    g.stroke({ width: Math.max(s * 0.4, 1.2 / pxPerTile), color: BANK, alpha: 0.7 });
  }
}
