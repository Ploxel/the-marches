// v0.5 (user 2026-12-02): in the Resources map mode, each visible cell shows its resource's
// icon once zoomed in; far out the colours alone tell the story. Icons are pooled sprites,
// rebuilt only when the view moves a fair way, the zoom changes or a week passes.
import { Assets, Container, Sprite, type Texture } from "pixi.js";
import { RESOURCES, casillaOutput, resourceKnown, resourceOf } from "../sim/game/resources";
import type { GameState } from "../sim/game/types";

/** Zoom (px per tile) from which icons appear. */
export const RESOURCE_ICONS_FROM = 3;
/** On-screen size of an icon, in px (smaller if the cell is smaller). */
const ICON_PX = 26;

export class ResourceIcons {
  readonly container = new Container();
  private textures = new Map<string, Texture>();
  private loading = false;
  private pool: Sprite[] = [];
  private key = "";
  private cellSize: Float32Array;

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.container.visible = false;
    this.cellSize = Float32Array.from(state.geo.counties, (g) => Math.sqrt(g.area));
  }

  private load(): void {
    this.loading = true;
    const base = `${import.meta.env.BASE_URL}icons/resources/`;
    Promise.all(RESOURCES.map((r) => Assets.load<Texture>(base + r.id + ".png").then((t) => this.textures.set(r.id, t)).catch(() => undefined)))
      .then(() => (this.key = ""));
  }

  update(active: boolean, scale: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    const show = active && scale >= RESOURCE_ICONS_FROM;
    this.container.visible = show;
    if (!show) return;
    if (!this.loading) this.load();
    if (!this.textures.size) return;
    // Rebuild when the view has moved a quarter screen, the zoom has changed or a week has passed.
    const qw = Math.max(1, (view.x1 - view.x0) / 4);
    const qh = Math.max(1, (view.y1 - view.y0) / 4);
    const key = `${Math.round(Math.log2(scale) * 4)}:${Math.floor(view.x0 / qw)}:${Math.floor(view.y0 / qh)}:${this.state.tick >> 3}:${this.textures.size}`;
    if (key === this.key) return;
    this.key = key;
    const pad = qw;
    const { geo } = this.state;
    let n = 0;
    for (let c = 0; c < geo.count; c++) {
      const g = geo.counties[c]!;
      if (g.x < view.x0 - pad || g.x > view.x1 + pad || g.y < view.y0 - pad || g.y > view.y1 + pad) continue;
      const r = resourceOf(this.state, c);
      if (!r || !resourceKnown(this.state, c)) continue;
      const tex = this.textures.get(r.id);
      if (!tex) continue;
      let s = this.pool[n];
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5);
        this.pool.push(s);
        this.container.addChild(s);
      }
      n++;
      s.texture = tex;
      const size = Math.min(ICON_PX / scale, this.cellSize[c]! * 0.75);
      s.width = size;
      s.height = size;
      s.position.set(g.x, g.y);
      const owned = this.state.countyOwner[c] !== 0;
      s.alpha = casillaOutput(this.state, c) > 0 ? 1 : owned ? 0.7 : 0.5;
      s.visible = true;
      if (n >= 2500) break;
    }
    for (let k = n; k < this.pool.length; k++) this.pool[k]!.visible = false;
  }
}
