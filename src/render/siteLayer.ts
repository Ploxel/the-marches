// v0.5 settlement sites on the map: a small gold diamond on every casilla where
// a town could still be founded (zoomed in), so the player sees where land is worth settling.
import { Container, Graphics } from "pixi.js";
import { SITE } from "../sim/game/sites";
import type { GameState } from "../sim/game/types";

const SITES_FROM = 1.6; // px per tile

export class SiteLayer {
  readonly container = new Container();
  private g = new Graphics();
  private key = "";

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.container.addChild(this.g);
  }

  update(pxPerTile: number, frame: number): void {
    this.container.visible = pxPerTile >= SITES_FROM && this.state.phase === "play";
    if (!this.container.visible || frame % 30 !== 0) return;
    const { state } = this;
    let settled = 0;
    for (const c of state.counties) settled += c.holdings.length * (c.id + 1);
    const key = `${Math.round(Math.log2(pxPerTile) * 3)}|${settled}`;
    if (key === this.key) return;
    this.key = key;
    this.g.clear();
    const r = Math.max(0.6, 4.5 / pxPerTile);
    for (let c = 0; c < state.geo.count; c++) {
      if (!(state.sites[c]! & SITE) || state.counties[c]!.holdings.length) continue;
      const g = state.geo.counties[c]!;
      this.g.poly([g.x, g.y - r, g.x + r * 0.7, g.y, g.x, g.y + r, g.x - r * 0.7, g.y]);
    }
    this.g.fill({ color: 0xe2b04a, alpha: 0.35 }).stroke({ width: 1.2 / pxPerTile, color: 0x6b4a22, alpha: 0.9 });
  }
}
