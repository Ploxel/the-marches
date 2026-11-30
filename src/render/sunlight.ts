// Day and night (v0.3): a multiply layer over the land, towns and roads (not
// over labels and armies, which must stay readable). Light follows the sun's
// height at each point's local solar time: the map spans about 7,600 km east
// to west, so dawn reaches the east some four hours before the west. Warm
// light at dawn and dusk, a cool dark blue at night. Faded out at the fast
// speeds, where a day lasts a fraction of a second and would only flicker.
import { Sprite, Texture } from "pixi.js";

const SAMPLES = 512;
/** Hours of local time between the map's west and east edges. */
const SPAN_HOURS = 4;
const NIGHT: [number, number, number] = [104, 118, 160];
const WARM: [number, number, number] = [255, 196, 140];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Light colour (multiply) for a local solar hour, at full strength. */
export function lightAt(hour: number): [number, number, number] {
  const e = Math.cos(((hour - 12) / 24) * Math.PI * 2); // 1 at noon, -1 at midnight
  const night = smooth(0.22, -0.28, e);
  const warm = Math.max(0, 1 - Math.abs(e - 0.02) / 0.26) * 0.75;
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const base = 255 + (NIGHT[k]! - 255) * night;
    out[k] = base + (WARM[k]! - base) * warm * (1 - night * 0.6);
  }
  return out;
}

export class Sunlight {
  readonly sprite: Sprite;
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private tex: Texture;
  private strength = 1;
  private lastKey = "";

  constructor(mapWidth: number, mapHeight: number) {
    this.canvas.width = SAMPLES;
    this.canvas.height = 1;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(SAMPLES, 1);
    this.tex = Texture.from(this.canvas);
    this.tex.source.scaleMode = "linear";
    this.sprite = new Sprite(this.tex);
    // Reaches well past the map so the sea around it darkens too.
    this.sprite.position.set(-mapWidth, -mapHeight);
    this.sprite.width = mapWidth * 3;
    this.sprite.height = mapHeight * 3;
    this.sprite.blendMode = "multiply";
    this.sprite.eventMode = "none";
  }

  /** `hour`: game time 0..24 at the map's centre; `on`: whether day and night show at this speed. */
  update(hour: number, on: boolean, dt: number): void {
    // Ease in and out over ~half a second instead of popping.
    this.strength += ((on ? 1 : 0) - this.strength) * Math.min(1, dt * 3);
    if (this.strength < 0.01 && !on) this.strength = 0;
    const key = `${Math.round(hour * 60)}|${this.strength.toFixed(2)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.sprite.visible = this.strength > 0;
    if (!this.sprite.visible) return;
    const px = this.img.data;
    for (let i = 0; i < SAMPLES; i++) {
      // Sample i covers map x from -W to 2W; local time follows longitude, clamped past the edges.
      const u = Math.max(0, Math.min(1, (i / (SAMPLES - 1)) * 3 - 1));
      const local = (((hour + (u - 0.5) * SPAN_HOURS) % 24) + 24) % 24;
      const c = lightAt(local);
      for (let k = 0; k < 3; k++) px[i * 4 + k] = 255 + (c[k]! - 255) * this.strength;
      px[i * 4 + 3] = 255;
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.source.update();
  }
}
