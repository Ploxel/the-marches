// Seasons and weather on the map (v0.3), read from the same climate model as
// the sim (src/sim/world/weather.ts), so what you see is what your armies feel.
//   - season layer, under the rivers: snow where it is freezing (snowlines
//     follow mountains and winter), autumn colours on broadleaf forests, dry
//     gold on grasslands in high summer, fresh green in spring;
//   - cloud layer, over the towns: fronts drifting east, darker where it
//     storms, white where it snows. It thins as you zoom in.
// Both are small canvases (one sample per 4 × 4 tiles) stretched smoothly.
import { Sprite, Texture } from "pixi.js";
import type { World, WorldTiles } from "../sim/world/world";
import { cloudAt, droughtAt, precipitationAt, temperatureAt } from "../sim/world/weather";

const STEP = 4;
/** Share of storm samples that flash on a repaint (about eight a second). */
const FLASH_CHANCE = 0.004;
const bell = (doy: number, at: number, width: number) => {
  const d = Math.min(Math.abs(doy - at), 365 - Math.abs(doy - at));
  return Math.max(0, 1 - (d / width) ** 2);
};
const hash = (i: number) => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** A rectangle of layer pixels, x1/y1 exclusive. */
interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

class Layer {
  readonly canvas = document.createElement("canvas");
  readonly ctx: CanvasRenderingContext2D;
  readonly img: ImageData;
  readonly tex: Texture;
  readonly sprite: Sprite;
  constructor(w: number, h: number, W: number, H: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(w, h);
    this.tex = Texture.from(this.canvas);
    this.tex.source.scaleMode = "linear";
    this.sprite = new Sprite(this.tex);
    this.sprite.width = W;
    this.sprite.height = H;
    this.sprite.eventMode = "none";
  }
  flush(r?: Rect): void {
    if (r) this.ctx.putImageData(this.img, 0, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    else this.ctx.putImageData(this.img, 0, 0);
    this.tex.source.update();
  }
}

export class WeatherLayer {
  private season: Layer;
  private clouds: Layer;
  private w: number;
  private h: number;
  /** Per sample: land cell (-1 water), biome and height. */
  private cell: Int32Array;
  private biome: Uint8Array;
  private height: Uint8Array;
  private seasonDay = -1;
  private seasonAt = 0;
  private cloudKey = "";
  private cloudAt = 0;

  constructor(world: World, tiles: WorldTiles) {
    const W = world.width, H = world.height;
    this.w = Math.ceil(W / STEP);
    this.h = Math.ceil(H / STEP);
    this.season = new Layer(this.w, this.h, W, H);
    this.clouds = new Layer(this.w, this.h, W, H);
    const n = this.w * this.h;
    this.cell = new Int32Array(n);
    this.biome = new Uint8Array(n);
    this.height = new Uint8Array(n);
    for (let sy = 0; sy < this.h; sy++) for (let sx = 0; sx < this.w; sx++) {
      const x = Math.min(W - 1, sx * STEP + 2), y = Math.min(H - 1, sy * STEP + 2);
      const t = y * W + x;
      const c = tiles.cell[t]!;
      const k = sy * this.w + sx;
      this.cell[k] = world.water[c] ? -1 : c;
      this.biome[k] = world.water[c] ? 0 : world.biome[c]!;
      this.height[k] = Math.round(tiles.height[t]! / 2.5);
    }
  }

  get under(): Sprite {
    return this.season.sprite;
  }
  get over(): Sprite {
    return this.clouds.sprite;
  }

  /** `day`: fractional game day; `now`: ms; `pxPerTile`: zoom; `view`: visible tiles (clouds are repainted only there). */
  update(day: number, now: number, pxPerTile: number, view?: { x0: number; y0: number; x1: number; y1: number }): void {
    // Seasons change slowly: once a game day, at most twice a second.
    const d = Math.floor(day);
    if (d !== this.seasonDay && now - this.seasonAt > 500) {
      this.seasonDay = d;
      this.seasonAt = now;
      this.paintSeason(d + 0.5);
    }
    // Clouds drift continuously: repaint about eight times a second when the day has moved on.
    const key = (day * 48).toFixed(0);
    if (key !== this.cloudKey && now - this.cloudAt > 120) {
      this.cloudKey = key;
      this.cloudAt = now;
      this.paintClouds(day, view && this.rectOf(view));
    }
    this.clouds.sprite.alpha = pxPerTile <= 6 ? 1 : Math.max(0.2, 1 - (pxPerTile - 6) / 20);
  }

  private paintSeason(day: number): void {
    const px = this.season.img.data;
    const doy = ((day % 365) + 365) % 365;
    const autumn = bell(doy, 290, 40), dry = bell(doy, 210, 35), spring = bell(doy, 125, 30);
    for (let sy = 0; sy < this.h; sy++) for (let sx = 0; sx < this.w; sx++) {
      const k = sy * this.w + sx;
      const p = k * 4;
      if (this.cell[k]! < 0) {
        px[p + 3] = 0;
        continue;
      }
      const b = this.biome[k]!;
      const x = sx * STEP + 2, y = sy * STEP + 2;
      let r = 0, g = 0, bl = 0, a = 0;
      const tint = (c: [number, number, number], alpha: number) => {
        if (alpha <= a) return;
        [r, g, bl, a] = [c[0], c[1], c[2], alpha];
      };
      const n = hash(k);
      if (b === 6 || b === 8) tint(n < 0.5 ? [205, 105, 35] : n < 0.8 ? [215, 160, 45] : [170, 60, 30], autumn * (b === 6 ? 0.42 : 0.2));
      if (b === 4 || b === 3 || b === 2) tint([212, 182, 105], dry * 0.32);
      if (b === 4 || b === 6 || b === 8 || b === 12) tint([120, 196, 82], spring * 0.14);
      // v0.5.0: a drought parches the land ochre-brown.
      const drought = droughtAt(x, y, b, day);
      if (drought > 0.05) tint([176, 128, 62], Math.min(0.5, drought * 0.55));
      const temp = temperatureAt(x, y, b, this.height[k]!, day);
      // Lasting snow cover needs a hard freeze; light frost doesn't whiten the land.
      const snow = Math.max(0, Math.min(0.78, (-1.5 - temp) / 7));
      if (snow > 0) {
        // Snow over any tint.
        const s = snow / Math.max(a + snow, 0.0001);
        r = r * (1 - s) + 244 * s;
        g = g * (1 - s) + 246 * s;
        bl = bl * (1 - s) + 250 * s;
        a = Math.max(a, snow);
      }
      px[p] = r;
      px[p + 1] = g;
      px[p + 2] = bl;
      px[p + 3] = a * 255;
    }
    this.season.flush();
  }

  private flashSeed = 0;
  /** Up close only the view (and a margin) is repainted; the rest of the layer is off screen. */
  private rectOf(view: { x0: number; y0: number; x1: number; y1: number }): Rect | undefined {
    const M = 6;
    const r = {
      x0: Math.max(0, Math.floor(view.x0 / STEP) - M),
      y0: Math.max(0, Math.floor(view.y0 / STEP) - M),
      x1: Math.min(this.w, Math.ceil(view.x1 / STEP) + M),
      y1: Math.min(this.h, Math.ceil(view.y1 / STEP) + M),
    };
    if (r.x1 <= r.x0 || r.y1 <= r.y0) return undefined;
    return (r.x1 - r.x0) * (r.y1 - r.y0) > this.w * this.h * 0.6 ? undefined : r;
  }

  private paintClouds(day: number, r?: Rect): void {
    const px = this.clouds.img.data;
    this.flashSeed = (this.flashSeed + 7919) | 0; // a new set of flashes each repaint
    const x0 = r?.x0 ?? 0, y0 = r?.y0 ?? 0, x1 = r?.x1 ?? this.w, y1 = r?.y1 ?? this.h;
    for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
      const k = sy * this.w + sx;
      const p = k * 4;
      const x = sx * STEP + 2, y = sy * STEP + 2;
      const b = this.biome[k]!;
      const cover = cloudAt(x, y, b, day);
      if (cover <= 0) {
        px[p + 3] = 0;
        continue;
      }
      const rain = precipitationAt(x, y, b, day);
      const dark = Math.min(1, rain * 1.4); // storm clouds are darker
      // v0.5.0: lightning — now and then a storm cell flashes white for a moment.
      if (rain > 0.6 && hash(k * 7 + this.flashSeed) < FLASH_CHANCE * (rain - 0.6) * 2.5 && temperatureAt(x, y, b, this.height[k]!, day) > 2) {
        px[p] = 250; px[p + 1] = 248; px[p + 2] = 255; px[p + 3] = 0.85 * 255;
        continue;
      }
      px[p] = 238 - 120 * dark;
      px[p + 1] = 240 - 116 * dark;
      px[p + 2] = 246 - 104 * dark;
      px[p + 3] = Math.min(0.6, cover * 0.3 + dark * 0.24) * 255;
    }
    this.clouds.flush(r);
  }
}
