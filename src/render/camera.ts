// Map camera (D-12): wheel zoom toward the cursor, drag/WASD pan, clamped
// so the map can't be lost off-screen.
import type { Container } from "pixi.js";

const ZOOM_STEP = 1.15;
const MAX_SCALE = 48;
const PAN_SPEED = 900; // px per second

export class Camera {
  scale = 1;
  x = 0;
  y = 0;
  private minScale = 1;
  private keys = new Set<string>();

  constructor(
    private world: Container,
    private mapW: number,
    private mapH: number,
  ) {
    window.addEventListener("keydown", (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
  }

  fit(): void {
    const s = Math.min(window.innerWidth / this.mapW, window.innerHeight / this.mapH);
    this.minScale = s * 0.85;
    this.scale = s * 1.02;
    this.x = (window.innerWidth - this.mapW * this.scale) / 2;
    this.y = (window.innerHeight - this.mapH * this.scale) / 2;
    this.apply();
  }

  onResize(): void {
    this.minScale = Math.min(window.innerWidth / this.mapW, window.innerHeight / this.mapH) * 0.85;
    this.scale = Math.max(this.scale, this.minScale);
    this.apply();
  }

  zoomAt(screenX: number, screenY: number, factor: number): void {
    const next = Math.min(MAX_SCALE, Math.max(this.minScale, this.scale * factor));
    const wx = (screenX - this.x) / this.scale;
    const wy = (screenY - this.y) / this.scale;
    this.scale = next;
    this.x = screenX - wx * next;
    this.y = screenY - wy * next;
    this.apply();
  }

  wheel(e: WheelEvent): void {
    this.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
  }

  panBy(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
    this.apply();
  }

  centerOn(tileX: number, tileY: number, scale?: number): void {
    if (scale) this.scale = Math.min(MAX_SCALE, Math.max(this.minScale, scale));
    this.x = window.innerWidth / 2 - tileX * this.scale;
    this.y = window.innerHeight / 2 - tileY * this.scale;
    this.apply();
  }

  update(dtSeconds: number): void {
    let dx = 0;
    let dy = 0;
    if (this.keys.has("w") || this.keys.has("arrowup")) dy += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) dy -= 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) dx += 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) dx -= 1;
    if (this.keys.has("q")) this.zoomAt(window.innerWidth / 2, window.innerHeight / 2, 1 - dtSeconds * 1.5);
    if (this.keys.has("e")) this.zoomAt(window.innerWidth / 2, window.innerHeight / 2, 1 + dtSeconds * 1.5);
    if (dx || dy) this.panBy(dx * PAN_SPEED * dtSeconds, dy * PAN_SPEED * dtSeconds);
  }

  screenToTile(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.x) / this.scale, y: (sy - this.y) / this.scale };
  }

  private apply(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mw = this.mapW * this.scale;
    const mh = this.mapH * this.scale;
    const margin = 120;
    this.x = mw + 2 * margin < vw ? (vw - mw) / 2 : Math.min(margin, Math.max(vw - mw - margin, this.x));
    this.y = mh + 2 * margin < vh ? (vh - mh) / 2 : Math.min(margin, Math.max(vh - mh - margin, this.y));
    this.world.scale.set(this.scale);
    this.world.position.set(this.x, this.y);
  }
}
