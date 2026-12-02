// v0.5.0: weather events on the map, zoomed in — a closed-pass sign on mountains shut by snow, a flood
// sign where a river crossing is in flood, a drought sign on settled land gone dry. Pooled sprites,
// rebuilt when the view moves a fair way, the zoom changes or a day passes.
import { Assets, Container, Sprite, type Texture } from "pixi.js";
import { DROUGHT_WARN, countyDrought, inFlood, passShut } from "../sim/game/climate";
import type { GameState } from "../sim/game/types";
import { Terrain } from "../sim/world/terrain";

export const WEATHER_ICONS_FROM = 3;
const ICON_PX = 22;
const KINDS = ["pass_closed", "flood", "drought"] as const;

export class WeatherIcons {
  readonly container = new Container();
  private textures = new Map<string, Texture>();
  private loading = false;
  private pool: Sprite[] = [];
  private key = "";
  private cellSize: Float32Array;
  private river: Uint8Array;

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.container.visible = false;
    this.cellSize = Float32Array.from(state.geo.counties, (g) => Math.sqrt(g.area));
    // Cells with a river crossing to a neighbour (where a flood can stop an army).
    this.river = Uint8Array.from(state.geo.counties, (_g, c) => (state.links[c]!.some((l) => !l.sea && l.river >= 1) ? 1 : 0));
  }

  private load(): void {
    this.loading = true;
    const base = `${import.meta.env.BASE_URL}icons/weather/`;
    Promise.all(KINDS.map((k) => Assets.load<Texture>(base + k + ".png").then((t) => this.textures.set(k, t)).catch(() => undefined))).then(() => (this.key = ""));
  }

  update(scale: number, view: { x0: number; y0: number; x1: number; y1: number }): void {
    const show = scale >= WEATHER_ICONS_FROM;
    this.container.visible = show;
    if (!show) return;
    if (!this.loading) this.load();
    if (!this.textures.size) return;
    const qw = Math.max(1, (view.x1 - view.x0) / 4), qh = Math.max(1, (view.y1 - view.y0) / 4);
    const key = `${Math.round(Math.log2(scale) * 4)}:${Math.floor(view.x0 / qw)}:${Math.floor(view.y0 / qh)}:${this.state.tick}:${this.textures.size}`;
    if (key === this.key) return;
    this.key = key;
    const s = this.state, { geo } = s;
    let n = 0;
    // One sign per patch of screen (~70 px): a storm floods dozens of crossings at once.
    const taken = new Set<number>();
    const cellPx = 70 / scale;
    for (let c = 0; c < geo.count && n < 300; c++) {
      const g = geo.counties[c]!;
      if (g.x < view.x0 - qw || g.x > view.x1 + qw || g.y < view.y0 - qh || g.y > view.y1 + qh) continue;
      let kind: (typeof KINDS)[number] | null = null;
      if (s.world.terrain[g.seat] === Terrain.Mountains && passShut(s, c)) kind = "pass_closed";
      else if (this.river[c] && inFlood(s, c)) kind = "flood";
      else if (s.counties[c]!.holdings.some((h) => h.daysLeft <= 0) && countyDrought(s, c) >= DROUGHT_WARN) kind = "drought"; // towns only: a drought covers whole regions
      if (!kind) continue;
      const bucket = Math.floor(g.x / cellPx) * 100003 + Math.floor(g.y / cellPx) * 7 + KINDS.indexOf(kind);
      if (taken.has(bucket)) continue;
      taken.add(bucket);
      const tex = this.textures.get(kind);
      if (!tex) continue;
      let sp = this.pool[n];
      if (!sp) {
        sp = new Sprite();
        sp.anchor.set(0.5);
        this.pool.push(sp);
        this.container.addChild(sp);
      }
      n++;
      sp.texture = tex;
      const size = ICON_PX / scale; // a steady size on screen: cells are only a few px wide
      sp.width = size;
      sp.height = size;
      sp.position.set(g.x, g.y - this.cellSize[c]! * 0.15);
      sp.alpha = 0.9;
      sp.visible = true;
    }
    for (let k = n; k < this.pool.length; k++) this.pool[k]!.visible = false;
  }
}
