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
/** Night light under a new moon and a full moon. */
const NIGHT_DARK: [number, number, number] = [78, 90, 132];
const NIGHT_MOON: [number, number, number] = [138, 150, 188];
/** Synodic month in days. */
export const MOON_DAYS = 29.53;

/** Moonlight 0 (new moon) .. 1 (full moon) on a fractional game day; day 0 is a new moon. */
export function moonlight(day: number): number {
  return (1 - Math.cos(((day % MOON_DAYS) / MOON_DAYS) * Math.PI * 2)) / 2;
}

export function moonPhaseName(day: number): string {
  const p = ((day % MOON_DAYS) + MOON_DAYS) % MOON_DAYS / MOON_DAYS;
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  return names[Math.round(p * 8) % 8]!;
}

/** How dark it is (0 day .. 1 deep night) at a local solar hour. */
export function darkness(hour: number): number {
  const e = Math.cos(((hour - 12) / 24) * Math.PI * 2);
  return smooth(0.22, -0.28, e);
}
const WARM: [number, number, number] = [255, 196, 140];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Light colour (multiply) for a local solar hour, at full strength; `moon` 0..1 brightens the night. */
export function lightAt(hour: number, moon = 0.5): [number, number, number] {
  const e = Math.cos(((hour - 12) / 24) * Math.PI * 2); // 1 at noon, -1 at midnight
  const night = smooth(0.22, -0.28, e);
  const NIGHT = [0, 1, 2].map((k) => NIGHT_DARK[k]! + (NIGHT_MOON[k]! - NIGHT_DARK[k]!) * moon);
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
  /** 0 when day and night are off (fast speeds), 1 when shown. */
  strength = 1;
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
  update(hour: number, on: boolean, dt: number, moon = 0.5): void {
    // Ease in and out over ~half a second instead of popping.
    this.strength += ((on ? 1 : 0) - this.strength) * Math.min(1, dt * 3);
    if (this.strength < 0.01 && !on) this.strength = 0;
    const key = `${Math.round(hour * 60)}|${this.strength.toFixed(2)}|${moon.toFixed(2)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.sprite.visible = this.strength > 0;
    if (!this.sprite.visible) return;
    const px = this.img.data;
    for (let i = 0; i < SAMPLES; i++) {
      // Sample i covers map x from -W to 2W; local time follows longitude, clamped past the edges.
      const u = Math.max(0, Math.min(1, (i / (SAMPLES - 1)) * 3 - 1));
      const local = (((hour + (u - 0.5) * SPAN_HOURS) % 24) + 24) % 24;
      const c = lightAt(local, moon);
      for (let k = 0; k < 3; k++) px[i * 4 + k] = 255 + (c[k]! - 255) * this.strength;
      px[i * 4 + 3] = 255;
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.source.update();
  }
}
